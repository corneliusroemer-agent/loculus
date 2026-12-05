import { z } from 'zod';

/**
 * Usage events sent by the browser to `/api/usage-event` when `enableUsageEvents` is on.
 * All events share one envelope, so adding an event needs no server change:
 * the server checks shape and size, adds what it knows (user, client class) and writes one log line per event.
 */

export const MAX_EVENTS_PER_BATCH = 50;
/** Size cap for one beacon body. */
export const MAX_USAGE_BATCH_BYTES = 64 * 1024;
const MAX_STRING = 2000;

const propertyValue = z.union([
    z.string().max(MAX_STRING),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(z.string().max(MAX_STRING)).max(100),
]);
export type UsagePropertyValue = z.infer<typeof propertyValue>;
export type UsageProperties = Record<string, UsagePropertyValue>;

export const usageEvent = z.object({
    event: z.string().regex(/^[a-z][a-z0-9_]{0,49}$/),
    /** Random id per browser tab (sessionStorage); groups the events of one visit. */
    sessionId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
    /** Milliseconds since the page started loading. */
    t: z.number().min(0),
    /** Path and query of the page the event happened on. */
    url: z.string().max(MAX_STRING),
    referrer: z.string().max(MAX_STRING).optional(),
    props: z.record(z.string().max(80), propertyValue).optional(),
});
export type UsageEvent = z.infer<typeof usageEvent>;

export const usageEventBatch = z.object({
    events: z.array(usageEvent).min(1).max(MAX_EVENTS_PER_BATCH),
});
export type UsageEventBatch = z.infer<typeof usageEventBatch>;

const accessionLike = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+(\.\d+)?(\.[a-z]+)?$/;
const numeric = /^\d+$/;
const MAX_PAGE_LENGTH = 200;

/**
 * Turns a URL path into a low-cardinality page name for aggregation: accessions, numeric ids and odd segments
 * become placeholders, so `/seq/PP_0012AB3.2` and `/group/17/` count as `/seq/:accession` and `/group/:id`.
 */
export function normalizePagePath(pathname: string): string {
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
