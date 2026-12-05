/**
 * Automated clients (tests, load tests, pipelines, the website's own server) identify themselves so that
 * request and usage logs can tell them apart from people:
 * - header `X-Loculus-Client: <name>/<version>`, e.g. `playwright/3f2c1ab`, `website-ssr/1.4.0`;
 * - the same token in the User-Agent as `(loculus-client: <name>/<version>)`, for clients that cannot add
 *   headers everywhere (browsers, because a custom header makes cross-origin requests need a CORS preflight)
 *   and so that proxies, Keycloak and LAPIS logs show it too.
 */
export const LOCULUS_CLIENT_HEADER = 'X-Loculus-Client';

const clientToken = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/[A-Za-z0-9._+-]{1,64}$/;
const userAgentToken = /\(loculus-client: ([^)\s]+)\)/;

export function loculusClientToken(name: string, version: string): string {
    return `${name}/${version}`;
}

export function loculusClientUserAgentSuffix(token: string): string {
    return `(loculus-client: ${token})`;
}

/** The client token from the header, else from the User-Agent; undefined for ordinary browsers and scripts. */
export function getLoculusClient(headers: Headers): string | undefined {
    const header = headers.get(LOCULUS_CLIENT_HEADER);
    if (header !== null && clientToken.test(header)) return header;
    const fromUserAgent = userAgentToken.exec(headers.get('user-agent') ?? '')?.[1];
    return fromUserAgent !== undefined && clientToken.test(fromUserAgent) ? fromUserAgent : undefined;
}

/** How the website's server identifies itself to the backend, LAPIS and Keycloak. */
export function websiteServerClientToken(): string {
    return loculusClientToken('website-ssr', process.env.LOCULUS_VERSION ?? 'dev');
}
