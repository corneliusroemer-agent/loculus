export const USAGE_EVENTS_META_NAME = 'loculus-usage-events';
/** Same-origin endpoint that receives Grafana Faro payloads (`src/pages/api/usage.ts`). */
export const USAGE_COLLECTOR_PATH = '/api/usage';
export const MAX_USAGE_PAYLOAD_BYTES = 1024 * 1024;

const accessionLike = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+(\.\d+)?(\.[a-z]+)?$/;
const numeric = /^\d+$/;
const MAX_PAGE_LENGTH = 200;

/**
 * Turns a URL into a low-cardinality page name for aggregation: accessions, numeric ids and odd segments
 * become placeholders, so `/seq/PP_0012AB3.2` and `/group/17/` count as `/seq/:accession` and `/group/:id`.
 */
export function normalizePagePath(urlOrPath: string): string {
    let pathname = urlOrPath;
    try {
        pathname = new URL(urlOrPath, 'http://placeholder').pathname;
    } catch {
        pathname = urlOrPath.split('?')[0];
    }
    const segments = pathname
        .split('/')
        .filter((segment) => segment !== '')
        .map((segment) => {
            let decoded: string;
            try {
                decoded = decodeURIComponent(segment);
            } catch {
                return ':x';
            }
            if (numeric.test(decoded)) return ':id';
            if (accessionLike.test(decoded)) return ':accession';
            if (decoded.length > 40 || !/^[A-Za-z0-9_.-]+$/.test(decoded)) return ':x';
            return decoded;
        });
    return ('/' + segments.join('/')).slice(0, MAX_PAGE_LENGTH);
}

type JsonObject = Record<string, unknown>;
export type UsageLogLine = { message: string; fields: JsonObject };

const isObject = (value: unknown): value is JsonObject =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const asString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const asScalarString = (value: unknown): string =>
    typeof value === 'string' || typeof value === 'number' ? String(value) : '';

/** OTLP attribute lists (`[{key, value: {stringValue}}]`) as a plain object. */
function otlpAttributes(attributes: unknown): JsonObject {
    const result: JsonObject = {};
    for (const attribute of asArray(attributes)) {
        if (!isObject(attribute) || typeof attribute.key !== 'string' || !isObject(attribute.value)) continue;
        const value = attribute.value;
        result[attribute.key] =
            value.stringValue ?? value.intValue ?? value.doubleValue ?? value.boolValue ?? JSON.stringify(value);
    }
    return result;
}

function spanDurationMs(span: JsonObject): number | undefined {
    const start = asScalarString(span.startTimeUnixNano);
    const end = asScalarString(span.endTimeUnixNano);
    if (!/^\d+$/.test(start) || !/^\d+$/.test(end)) return undefined;
    return Number((BigInt(end) - BigInt(start)) / 1000n) / 1000;
}

/**
 * Flattens one Grafana Faro transport body (`{meta, events, logs, exceptions, measurements, traces}`)
 * into one log line per item, each carrying the session, page, browser and app from `meta`.
 * `user` comes from the server-side session, not from the browser.
 */
export function flattenFaroPayload(
    body: unknown,
    user: { username?: string; client: string; loculusClient?: string },
): UsageLogLine[] {
    if (!isObject(body)) return [];
    const meta = isObject(body.meta) ? body.meta : {};
    const session = isObject(meta.session) ? meta.session : {};
    const page = isObject(meta.page) ? meta.page : {};
    const browser = isObject(meta.browser) ? meta.browser : {};
    const view = isObject(meta.view) ? meta.view : {};
    const pageUrl = asString(page.url);
    const common: JsonObject = {
        type: 'usage',
        sessionId: asString(session.id),
        pageUrl,
        page: pageUrl === undefined ? undefined : normalizePagePath(pageUrl),
        view: asString(view.name),
        browser: asString(browser.name),
        browserVersion: asString(browser.version),
        os: asString(browser.os),
        mobile: browser.mobile,
        viewport:
            browser.viewportWidth !== undefined
                ? `${asScalarString(browser.viewportWidth)}x${asScalarString(browser.viewportHeight)}`
                : undefined,
        username: user.username,
        loggedIn: user.username !== undefined,
        client: user.client,
        loculusClient: user.loculusClient,
    };

    const lines: UsageLogLine[] = [];
    for (const event of asArray(body.events)) {
        if (!isObject(event)) continue;
        const name = asString(event.name) ?? 'unknown';
        lines.push({
            message: `usage event ${name}`,
            fields: { ...common, kind: 'event', event: name, domain: event.domain, attributes: event.attributes },
        });
    }
    for (const log of asArray(body.logs)) {
        if (!isObject(log)) continue;
        lines.push({
            message: `usage console ${String(log.level)}`,
            fields: { ...common, kind: 'console', level: log.level, consoleMessage: log.message, context: log.context },
        });
    }
    for (const exception of asArray(body.exceptions)) {
        if (!isObject(exception)) continue;
        lines.push({
            message: `usage exception ${String(exception.type)}: ${String(exception.value)}`.slice(0, 500),
            fields: {
                ...common,
                kind: 'exception',
                exceptionType: exception.type,
                exceptionValue: exception.value,
                stacktrace: exception.stacktrace,
                context: exception.context,
            },
        });
    }
    for (const measurement of asArray(body.measurements)) {
        if (!isObject(measurement)) continue;
        lines.push({
            message: `usage measurement ${String(measurement.type)}`,
            fields: {
                ...common,
                kind: 'measurement',
                measurement: measurement.type,
                values: measurement.values,
                context: measurement.context,
            },
        });
    }
    const traces = isObject(body.traces) ? body.traces : {};
    for (const resourceSpans of asArray(traces.resourceSpans)) {
        if (!isObject(resourceSpans)) continue;
        for (const scopeSpans of asArray(resourceSpans.scopeSpans)) {
            if (!isObject(scopeSpans)) continue;
            const scope = isObject(scopeSpans.scope) ? asString(scopeSpans.scope.name) : undefined;
            for (const span of asArray(scopeSpans.spans)) {
                if (!isObject(span)) continue;
                const name = asString(span.name) ?? 'span';
                lines.push({
                    message: `usage span ${name}`,
                    fields: {
                        ...common,
                        kind: 'span',
                        span: name,
                        scope,
                        traceId: span.traceId,
                        spanId: span.spanId,
                        durationMs: spanDurationMs(span),
                        status: span.status,
                        spanAttributes: otlpAttributes(span.attributes),
                    },
                });
            }
        }
    }
    return lines;
}
