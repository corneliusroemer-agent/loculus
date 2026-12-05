import { z } from 'zod';

/**
 * Anonymous usage events sent by the browser when `enableUsageEvents` is on.
 * Each event carries only bounded, non-personal values: a page path with identifiers replaced,
 * schema field names (never the values typed into them), and download options.
 * No user, session or device identifier exists, so events cannot be joined into a visit.
 */

const MAX_PAGE_LENGTH = 200;
const MAX_FIELDS = 50;
const fieldName = z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/);
const page = z.string().max(MAX_PAGE_LENGTH);

export const usageEvent = z.discriminatedUnion('event', [
    z.object({ event: z.literal('pageview'), page }),
    z.object({ event: z.literal('search_filters'), page, fields: z.array(fieldName).max(MAX_FIELDS) }),
    z.object({ event: z.literal('search_ready'), page, ms: z.number().int().min(0).max(600_000) }),
    z.object({ event: z.literal('search_error'), page, endpoint: z.enum(['aggregated', 'details']) }),
    z.object({
        event: z.literal('download'),
        page,
        dataType: z.enum([
            'metadata',
            'unalignedNucleotideSequences',
            'alignedNucleotideSequences',
            'alignedAminoAcidSequences',
        ]),
        dataFormat: z.string().regex(/^[a-z]{1,12}$/).optional(),
        compression: z.enum(['none', 'gzip', 'zstd']),
        includeRestricted: z.boolean(),
        selection: z.enum(['filter', 'selected']),
        method: z.enum(['GET', 'POST']),
    }),
]);
export type UsageEvent = z.infer<typeof usageEvent>;

/** Size cap for a beacon body; real events are well under 1 KB. */
export const MAX_USAGE_EVENT_BYTES = 4096;

const accessionLike = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+(\.\d+)?(\.[a-z]+)?$/;
const numeric = /^\d+$/;

/**
 * Turns a URL path into a low-cardinality page name: accessions, numeric ids and long segments
 * become placeholders, so `/seq/PP_0012AB3.2` and `/group/17/` count as `/seq/:accession` and `/group/:id`.
 */
export function normalizePagePath(pathname: string): string {
    const segments = pathname
        .split('/')
        .filter((segment) => segment !== '')
        .map((segment) => {
            let decoded = segment;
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
