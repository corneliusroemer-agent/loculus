import jsonwebtoken from 'jsonwebtoken';

const SUPER_USER_ROLE = 'super_user';

/** Reads the Keycloak realm roles of an access token that the auth middleware has already verified. */
export function isSuperUser(accessToken: string | undefined): boolean {
    if (accessToken === undefined) {
        return false;
    }
    const payload = jsonwebtoken.decode(accessToken);
    if (payload === null || typeof payload === 'string') {
        return false;
    }
    const realmAccess: unknown = payload.realm_access;
    if (typeof realmAccess !== 'object' || realmAccess === null || !('roles' in realmAccess)) {
        return false;
    }
    const roles: unknown = realmAccess.roles;
    return Array.isArray(roles) && roles.includes(SUPER_USER_ROLE);
}
