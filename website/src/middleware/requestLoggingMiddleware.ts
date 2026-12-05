import { defineMiddleware } from 'astro/middleware';

import { getInstanceLogger, type LogFields } from '../logger.ts';
import { getLoculusClient } from '../utils/loculusClient.ts';

const logger = getInstanceLogger('RequestLog');

/** Requests slower than this are logged at warn level with `"slow":true`. */
export const SLOW_REQUEST_MS = Number(import.meta.env.SLOW_REQUEST_LOG_MS ?? 3000);

const USAGE_EVENT_ROUTE = '/api/usage';
const REQUEST_ID_HEADER = 'x-request-id';
const validRequestId = /^[A-Za-z0-9._-]{8,64}$/;
const botUserAgent =
    /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|curl|wget|python|go-http|java\/|okhttp|axios|node-fetch|headless/i;
const MAX_QUERY_LENGTH = 2000;
/** Query parameters that carry credentials (OIDC callback) and are replaced by `***`. */
const SECRET_QUERY_PARAMETERS = new Set([
    'code',
    'state',
    'session_state',
    'token',
    'access_token',
    'refresh_token',
    'id_token',
]);

export type UserAgentClass = 'automation' | 'bot' | 'browser' | 'other';

/** Coarse client class, for filtering crawlers and scripts out of usage numbers. */
export function classifyUserAgent(userAgent: string | null): UserAgentClass {
    if (userAgent === null || userAgent === '') return 'other';
    if (userAgent.includes('(loculus-client: ')) return 'automation';
    if (botUserAgent.test(userAgent)) return 'bot';
    if (userAgent.startsWith('Mozilla/')) return 'browser';
    return 'other';
}

/** The query string with credential-bearing parameters masked, or undefined if there is none. */
export function loggableQuery(url: URL): string | undefined {
    if (url.search === '') return undefined;
    const params = new URLSearchParams(url.search);
    for (const key of [...params.keys()]) {
        if (SECRET_QUERY_PARAMETERS.has(key.toLowerCase())) params.set(key, '***');
    }
    return params.toString().slice(0, MAX_QUERY_LENGTH);
}

export function getOrCreateRequestId(headers: Headers): string {
    const incoming = headers.get(REQUEST_ID_HEADER);
    if (incoming !== null && validRequestId.test(incoming)) return incoming;
    return crypto.randomUUID();
}

/** Trace id of a W3C `traceparent` header, set by the browser's OpenTelemetry fetch instrumentation. */
export function traceIdFromTraceparent(traceparent: string | null): string | undefined {
    const match =
        traceparent === null ? null : /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/.exec(traceparent);
    return match?.[1];
}

type RequestLogContext = Parameters<Parameters<typeof defineMiddleware>[0]>[0];

function logRequest(
    context: RequestLogContext,
    requestId: string,
    start: number,
    status: number,
    extra: { unhandledError?: boolean; aborted?: boolean; headersMs?: number },
) {
    // The usage beacon is logged by its own endpoint; a line per beacon request would only double the volume.
    if (context.routePattern === USAGE_EVENT_ROUTE && status < 400) return;
    const durationMs = Math.round(performance.now() - start);
    const query = loggableQuery(context.url);
    const fields: LogFields = {
        type: 'request',
        requestId,
        method: context.request.method,
        route: context.routePattern,
        path: context.url.pathname,
        status,
        durationMs,
        client:
            getLoculusClient(context.request.headers) !== undefined
                ? 'automation'
                : classifyUserAgent(context.request.headers.get('user-agent')),
        loculusClient: getLoculusClient(context.request.headers),
        loggedIn: context.locals.session?.isLoggedIn === true,
        username: context.locals.session?.user?.username,
        userAgent: context.request.headers.get('user-agent')?.slice(0, 300),
        referrer: context.request.headers.get('referer')?.slice(0, 300),
        traceId: traceIdFromTraceparent(context.request.headers.get('traceparent')),
    };
    if (extra.headersMs !== undefined) fields.headersMs = extra.headersMs;
    if (typeof context.params.organism === 'string') fields.organism = context.params.organism;
    if (query !== undefined) fields.query = query;
    const unhandledError = extra.unhandledError === true || context.locals.unhandledError === true;
    if (unhandledError) fields.unhandledError = true;
    if (extra.aborted === true) fields.aborted = true;
    const slow = durationMs >= SLOW_REQUEST_MS;
    if (slow) fields.slow = true;

    const message = `${context.request.method} ${context.url.pathname} ${status} ${durationMs}ms`;
    if (status >= 500 || unhandledError) {
        logger.error(message, fields);
    } else if (slow) {
        logger.warn(message, fields);
    } else {
        logger.info(message, fields);
    }
}

/**
 * Logs one structured line per server-rendered page or API route, when its response body has been sent:
 * route pattern, path and query, status, total duration (`durationMs`, including the streamed body), time to headers
 * (`headersMs`), request id, organism, user and client.
 * Not logged: cookies, tokens, OIDC callback parameters (masked). Client IPs are not visible here behind the ingress.
 * The request id is returned as `X-Request-Id`, so a user-reported error can be found in the logs.
 */
export const requestLoggingMiddleware = defineMiddleware(async (context, next) => {
    const start = performance.now();
    const requestId = getOrCreateRequestId(context.request.headers);
    context.locals.requestId = requestId;

    let response: Response;
    try {
        response = await next();
    } catch (error) {
        logRequest(context, requestId, start, 500, { unhandledError: true });
        throw error;
    }

    const headersMs = Math.round(performance.now() - start);
    const headers = new Headers(response.headers);
    headers.set('X-Request-Id', requestId);

    if (response.body === null) {
        logRequest(context, requestId, start, response.status, { headersMs });
        return new Response(null, { status: response.status, statusText: response.statusText, headers });
    }

    let logged = false;
    const logOnce = (aborted: boolean) => {
        if (logged) return;
        logged = true;
        logRequest(context, requestId, start, response.status, { headersMs, aborted });
    };
    // Wrapping the body lets the log line wait for the whole streamed page and notice clients that hang up.
    const reader = response.body.getReader();
    const observed = new ReadableStream<Uint8Array>({
        pull: async (controller) => {
            try {
                const { done, value } = await reader.read();
                if (done) {
                    logOnce(false);
                    controller.close();
                } else {
                    controller.enqueue(value);
                }
            } catch (error) {
                logOnce(true);
                controller.error(error);
            }
        },
        cancel: async (reason) => {
            logOnce(true);
            await reader.cancel(reason);
        },
    });
    return new Response(observed, { status: response.status, statusText: response.statusText, headers });
});
