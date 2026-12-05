import type { APIContext, MiddlewareNext } from 'astro';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('../logger.ts', () => ({ getInstanceLogger: () => mocks }));

const { classifyUserAgent, getOrCreateRequestId, loggableQuery, requestLoggingMiddleware, traceIdFromTraceparent } =
    await import('./requestLoggingMiddleware.ts');

function context(url: string, headers: [string, string][] = [], routePattern = '/[organism]/search') {
    return {
        request: new Request(url, { headers }),
        url: new URL(url),
        routePattern,
        params: { organism: 'mpox' },
        locals: { session: { isLoggedIn: true, user: { username: 'alice' } } },
    } as unknown as APIContext;
}

describe('request log helpers', () => {
    test('masks OIDC credentials in the query and keeps everything else', () => {
        expect(loggableQuery(new URL('http://x/auth/callback?code=secret&state=s&next=%2Fmpox'))).toBe(
            'code=***&state=***&next=%2Fmpox',
        );
        expect(loggableQuery(new URL('http://x/mpox/search'))).toBeUndefined();
    });

    test('classifies user agents', () => {
        expect(classifyUserAgent('Mozilla/5.0 (X11; Linux) Firefox/140')).toBe('browser');
        expect(classifyUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe('bot');
        expect(classifyUserAgent('python-requests/2.32')).toBe('bot');
        expect(classifyUserAgent(null)).toBe('other');
    });

    test('reuses a well-formed incoming request id and replaces a bad one', () => {
        expect(getOrCreateRequestId(new Headers([['x-request-id', 'abc-123-def']]))).toBe('abc-123-def');
        expect(getOrCreateRequestId(new Headers([['x-request-id', 'bad id with spaces']]))).toMatch(/^[0-9a-f-]{36}$/);
    });

    test('extracts the trace id from a traceparent header', () => {
        expect(traceIdFromTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01')).toBe(
            '4bf92f3577b34da6a3ce929d0e0e4736',
        );
        expect(traceIdFromTraceparent('garbage')).toBeUndefined();
        expect(traceIdFromTraceparent(null)).toBeUndefined();
    });
});

describe('requestLoggingMiddleware', () => {
    beforeEach(() => vi.resetAllMocks());

    test('logs once the streamed body has been read, and returns the request id', async () => {
        const next = (() => Promise.resolve(new Response('<html>page</html>', { status: 200 }))) as MiddlewareNext;
        const response = (await requestLoggingMiddleware(
            context('http://x/mpox/search?country=Kenya', [['x-request-id', 'req-12345678']]),
            next,
        )) as Response;

        expect(response.headers.get('X-Request-Id')).toBe('req-12345678');
        expect(mocks.info).not.toHaveBeenCalled();

        expect(await response.text()).toBe('<html>page</html>');
        expect(mocks.info).toHaveBeenCalledTimes(1);
        expect(mocks.info).toHaveBeenCalledWith(
            expect.stringMatching(/^GET \/mpox\/search 200 \d+ms$/),
            expect.objectContaining({
                type: 'request',
                requestId: 'req-12345678',
                route: '/[organism]/search',
                organism: 'mpox',
                query: 'country=Kenya',
                status: 200,
                username: 'alice',
                loggedIn: true,
            }),
        );
    });

    test('logs 5xx responses as errors', async () => {
        const next = (() => Promise.resolve(new Response(null, { status: 502 }))) as MiddlewareNext;
        await requestLoggingMiddleware(context('http://x/mpox/search'), next);
        expect(mocks.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ status: 502 }));
    });

    test('logs and rethrows when rendering throws', async () => {
        const next = (() => Promise.reject(new Error('render failed'))) as MiddlewareNext;
        await expect(requestLoggingMiddleware(context('http://x/mpox/search'), next)).rejects.toThrow('render failed');
        expect(mocks.error).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ status: 500, unhandledError: true }),
        );
    });

    test('does not log successful usage beacons', async () => {
        const next = (() => Promise.resolve(new Response(null, { status: 202 }))) as MiddlewareNext;
        await requestLoggingMiddleware(context('http://x/api/usage', [], '/api/usage'), next);
        expect(mocks.info).not.toHaveBeenCalled();
    });
});
