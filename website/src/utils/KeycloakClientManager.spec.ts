import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDiscover = vi.fn();

vi.mock('openid-client', () => ({
    // eslint-disable-next-line @typescript-eslint/naming-convention
    Issuer: {
        discover: mockDiscover,
    },
}));
vi.mock('./clientMetadata.ts', () => ({
    getClientMetadata: () => ({}),
}));
vi.mock('../config.ts', () => ({
    getRuntimeConfig: () => ({ serverSide: { keycloakUrl: 'http://localhost:8083' } }),
}));
vi.mock('../logger.ts', () => ({
    getInstanceLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    }),
}));

function mockSuccessfulDiscovery() {
    const mockClient = vi.fn();
    mockDiscover.mockResolvedValue({
        // eslint-disable-next-line @typescript-eslint/naming-convention
        Client: mockClient,
    });
    return mockClient;
}

describe('KeycloakClientManager', () => {
    beforeEach(() => {
        vi.resetModules();
        mockDiscover.mockReset();
    });

    it('caches and returns the client after successful discovery', async () => {
        const FakeClient = mockSuccessfulDiscovery();
        const { KeycloakClientManager } = await import('./KeycloakClientManager');

        const first = await KeycloakClientManager.getClient();
        expect(first).instanceOf(FakeClient);
        expect(mockDiscover).toHaveBeenCalledTimes(1);

        const second = await KeycloakClientManager.getClient();
        expect(second).toBe(first);
        expect(mockDiscover).toHaveBeenCalledTimes(1);
    });

    it('returns undefined without throwing when discovery fails with ECONNREFUSED', async () => {
        mockDiscover.mockRejectedValue(
            Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8083'), { code: 'ECONNREFUSED' }),
        );
        const { KeycloakClientManager } = await import('./KeycloakClientManager');

        const client = await KeycloakClientManager.getClient();
        expect(client).toBeUndefined();
    });

    it('returns undefined without throwing on any other discovery error, e.g. a timeout', async () => {
        mockDiscover.mockRejectedValue(Object.assign(new Error('timeout of 3500ms exceeded'), { code: 'ETIMEDOUT' }));
        const { KeycloakClientManager } = await import('./KeycloakClientManager');

        const client = await KeycloakClientManager.getClient();
        expect(client).toBeUndefined();

        // The next request retries discovery rather than caching the failure forever.
        const FakeClient = mockSuccessfulDiscovery();
        const retry = await KeycloakClientManager.getClient();
        expect(retry).instanceOf(FakeClient);
    });
});
