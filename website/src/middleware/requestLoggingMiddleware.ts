import { defineMiddleware } from 'astro/middleware';

import { getInstanceLogger, type LogFields } from '../logger.ts';

const logger = getInstanceLogger('RequestLog');

/** Requests slower than this are logged at warn level with `"slow":true`. */
export const SLOW_REQUEST_MS = Number(import.meta.env.SLOW_REQUEST_LOG_MS ?? 3000);

const REQUEST_ID_HEADER = 'x-request-id';
const validRequestId = /^[A-Za-z0-9._-]{8,64}$/;
const botUserAgent = /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|curl|wget|python|go-http|java\/|okhttp|axios|node-fetch|headless/i;
const MAX_QUERY_KEYS = 30;

export type UserAgentClass = 'bot' | 'browser' | 'other';

/** Coarse client class only: the user agent string itself is not logged. */
export function classifyUserAgent(userAgent: string | null): UserAgentClass {
    if (userAgent === null || userAgent === '') return 'other';
    if (botUserAgent.test(userAgent)) return 'bot';
    if (userAgent.startsWith('Mozilla/')) return 'browser';
    return 'other';
}

/** Names of the query parameters, never their values (they can hold OIDC codes or usernames). */
export function queryParameterNames(url: URL): string[] {
    return [...new Set(url.searchParams.keys())].sort().slice(0, MAX_QUERY_KEYS);
}

export function getOrCreateRequestId(headers: Headers): string {
    const incoming = headers.get(REQUEST_ID_HEADER);
    if (incoming !== null && validRequestId.test(incoming)) return incoming;
    return crypto.randomUUID();
}

type RequestLogContext = Parameters<Parameters<typeof defineMiddleware>[0]>[0];

function logRequest(
    context: RequestLogContext,
    requestId: string,
    start: number,
    status: number,
    extra: { unhandledError?: boolean; aborted?: boolean; headersMs?: number },
) {
    const durationMs = Math.round(performance.now() - start);
    const queryKeys = queryParameterNames(context.url);
    const fields: LogFields = {
        type: 'request',
        requestId,
        method: context.request.method,
        route: context.routePattern,
        path: context.url.pathname,
        status,
        durationMs,
        client: classifyUserAgent(context.request.headers.get('user-agent')),
        loggedIn: context.locals.session?.isLoggedIn === true,
    };
    if (extra.headersMs !== undefined) fields.headersMs = extra.headersMs;
    if (typeof context.params.organism === 'string') fields.organism = context.params.organism;
    if (queryKeys.length > 0) fields.queryKeys = queryKeys;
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
 * route pattern, status, total duration (`durationMs`, including the streamed body) and time to headers
 * (`headersMs`), request id, organism and coarse client class.
 * Not logged: IP address, user agent string, cookies, query parameter values, user identity.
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
