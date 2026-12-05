import { describe, expect, test } from 'vitest';

import { getLoculusClient, loculusClientUserAgentSuffix } from './loculusClient.ts';

describe('getLoculusClient', () => {
    test('reads the header', () => {
        expect(getLoculusClient(new Headers([['x-loculus-client', 'loadtest/1']]))).toBe('loadtest/1');
    });

    test('falls back to the User-Agent token', () => {
        const userAgent = `Mozilla/5.0 Firefox/140 ${loculusClientUserAgentSuffix('playwright/3f2c1ab')}`;
        expect(getLoculusClient(new Headers([['user-agent', userAgent]]))).toBe('playwright/3f2c1ab');
    });

    test('ignores malformed tokens and ordinary browsers', () => {
        expect(getLoculusClient(new Headers([['x-loculus-client', 'no version']]))).toBeUndefined();
        expect(getLoculusClient(new Headers([['user-agent', 'Mozilla/5.0 Firefox/140']]))).toBeUndefined();
    });
});
