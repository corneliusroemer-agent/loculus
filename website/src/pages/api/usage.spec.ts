import type { APIContext } from 'astro';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    safeGetWebsiteConfig: vi.fn(),
    loggerInfo: vi.fn(),
}));

vi.mock('../../config.ts', () => ({ safeGetWebsiteConfig: mocks.safeGetWebsiteConfig }));
vi.mock('../../logger.ts', () => ({ getInstanceLogger: () => ({ info: mocks.loggerInfo }) }));

const { POST } = await import('./usage.ts');

function call(body: string, username?: string) {
    const request = new Request('http://localhost/api/usage', {
        method: 'POST',
        body,
        headers: [['user-agent', 'Mozilla/5.0 Firefox']],
    });
    const locals = { session: username === undefined ? undefined : { isLoggedIn: true, user: { username } } };
    return POST({ request, locals } as unknown as APIContext);
}

describe('usage collector endpoint', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.safeGetWebsiteConfig.mockReturnValue({ enableUsageEvents: true });
    });

    test('is not found when usage events are disabled', async () => {
        mocks.safeGetWebsiteConfig.mockReturnValue({ enableUsageEvents: false });
        const response = await call(JSON.stringify({ events: [{ name: 'x' }] }));
        expect(response.status).toBe(404);
        expect(mocks.loggerInfo).not.toHaveBeenCalled();
    });

    test('rejects a body that is not JSON', async () => {
        expect((await call('not json')).status).toBe(400);
    });

    test('logs each item with the server-side username', async () => {
        const response = await call(
            JSON.stringify({ meta: { session: { id: 's' } }, events: [{ name: 'a' }, { name: 'b' }] }),
            'alice',
        );

        expect(response.status).toBe(202);
        expect(mocks.loggerInfo).toHaveBeenCalledTimes(2);
        expect(mocks.loggerInfo).toHaveBeenCalledWith(
            'usage event a',
            expect.objectContaining({
                type: 'usage',
                event: 'a',
                sessionId: 's',
                username: 'alice',
                client: 'browser',
            }),
        );
    });
});
