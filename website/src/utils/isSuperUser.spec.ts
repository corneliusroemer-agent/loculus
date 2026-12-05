import jsonwebtoken from 'jsonwebtoken';
import { describe, expect, test } from 'vitest';
/* eslint-disable @typescript-eslint/naming-convention -- Keycloak claim names */

import { isSuperUser } from './isSuperUser.ts';

const tokenWith = (payload: object) => jsonwebtoken.sign(payload, 'test-secret');

describe('isSuperUser', () => {
    test('true with the super_user realm role', () => {
        expect(isSuperUser(tokenWith({ realm_access: { roles: ['offline_access', 'super_user'] } }))).toBe(true);
    });

    test.each([
        ['other roles', tokenWith({ realm_access: { roles: ['offline_access'] } })],
        ['no realm_access', tokenWith({ sub: 'x' })],
        ['malformed realm_access', tokenWith({ realm_access: 'super_user' })],
        ['not a JWT', 'garbage'],
        ['no token', undefined],
    ])('false with %s', (_, token) => {
        expect(isSuperUser(token)).toBe(false);
    });
});
