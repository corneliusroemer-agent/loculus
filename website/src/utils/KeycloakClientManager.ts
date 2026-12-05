import { type BaseClient, Issuer } from 'openid-client';

import { getClientMetadata } from './clientMetadata.ts';
import { realmPath } from './realmPath.ts';
import { getRuntimeConfig } from '../config.ts';
import { getInstanceLogger } from '../logger.ts';

let _keycloakClient: BaseClient | undefined;
const logger = getInstanceLogger('KeycloakClientManager');

export const KeycloakClientManager = {
    getClient: async (): Promise<BaseClient | undefined> => {
        if (_keycloakClient !== undefined) {
            return _keycloakClient;
        }

        const originForClient = getRuntimeConfig().serverSide.keycloakUrl;
        const issuerUrl = `${originForClient}${realmPath}`;

        logger.info(`Getting keycloak client for issuer url: ${issuerUrl}`);

        try {
            const keycloakIssuer = await Issuer.discover(issuerUrl);
            logger.info(`Keycloak issuer discovered: ${issuerUrl}`);
            _keycloakClient = new keycloakIssuer.Client(getClientMetadata());
        } catch (error) {
            // Any discovery failure (connection refused, timeout, DNS, 5xx, TLS, ...) is handled
            // the same way: log it and return no client, so the auth middleware treats the request
            // as logged out instead of failing even public pages while Keycloak is unhealthy.
            logger.warn(`Could not discover the keycloak issuer at url: ${issuerUrl}: ${error}`);
        }

        return _keycloakClient;
    },
};
