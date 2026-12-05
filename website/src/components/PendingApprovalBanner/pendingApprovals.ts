import z from 'zod';

import {
    errorsProcessingResult,
    getSequencesResponse,
    group as groupSchema,
    inProcessingStatus,
    processedStatus,
    receivedStatus,
    type Group,
} from '../../types/backend.ts';
import { createAuthorizationHeader } from '../../utils/createAuthorizationHeader.ts';

export type PendingCounts = {
    readyToApprove: number;
    withErrors: number;
    processing: number;
};

export type GroupPendingCounts = PendingCounts & {
    groupId: number;
    groupName: string;
};

export const COUNTS_TTL_MS = 60 * 1000;
export const GROUPS_TTL_MS = 10 * 60 * 1000;
/** Users in more groups get counts for the first ones only, to bound the number of requests. */
export const MAX_GROUPS = 5;

export function summarizeCounts(
    statusCounts: Record<string, number>,
    processingResultCounts: Record<string, number>,
): PendingCounts {
    const processed = statusCounts[processedStatus] ?? 0;
    const withErrors = processingResultCounts[errorsProcessingResult] ?? 0;
    return {
        readyToApprove: Math.max(processed - withErrors, 0),
        withErrors,
        processing: (statusCounts[receivedStatus] ?? 0) + (statusCounts[inProcessingStatus] ?? 0),
    };
}

export function needsAttention(counts: PendingCounts) {
    return counts.readyToApprove > 0 || counts.withErrors > 0;
}

const cacheSchema = z.object({
    groups: z.object({ fetchedAt: z.number(), value: z.array(groupSchema) }).optional(),
    counts: z
        .object({
            fetchedAt: z.number(),
            value: z.array(
                z.object({
                    groupId: z.number(),
                    groupName: z.string(),
                    readyToApprove: z.number(),
                    withErrors: z.number(),
                    processing: z.number(),
                }),
            ),
        })
        .optional(),
});
type Cache = z.infer<typeof cacheSchema>;

export function cacheKey(username: string, organism: string) {
    return `pendingApprovals:${username}:${organism}`;
}

/** Forget all cached counts, e.g. on the review page, where entries get approved or deleted. */
export function clearPendingApprovalsCache(storage: Storage) {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
        (key): key is string => key?.startsWith('pendingApprovals:') === true,
    );
    keys.forEach((key) => storage.removeItem(key));
}

function readCache(storage: Storage, key: string): Cache {
    try {
        const raw = storage.getItem(key);
        if (raw === null) {
            return {};
        }
        const parsed = cacheSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : {};
    } catch {
        return {};
    }
}

export type LoadPendingApprovalsParams = {
    backendUrl: string;
    organism: string;
    accessToken: string;
    username: string;
    storage: Storage;
    fetchFn?: typeof fetch;
    now?: number;
};

async function getJson(fetchFn: typeof fetch, url: string, accessToken: string): Promise<unknown> {
    const response = await fetchFn(url, { headers: createAuthorizationHeader(accessToken) });
    if (!response.ok) {
        throw new Error(`${url} returned ${response.status}`);
    }
    return response.json();
}

/**
 * Per-group counts of the current user's unreleased entries for one organism.
 * Uses the same counts as the review page (get-sequences with size 0) and caches
 * them in session storage, so that navigating between pages rarely triggers a request.
 */
export async function loadPendingApprovals({
    backendUrl,
    organism,
    accessToken,
    username,
    storage,
    fetchFn = fetch,
    now = Date.now(),
}: LoadPendingApprovalsParams): Promise<GroupPendingCounts[]> {
    const key = cacheKey(username, organism);
    const cache = readCache(storage, key);

    if (cache.counts !== undefined && now - cache.counts.fetchedAt < COUNTS_TTL_MS) {
        return cache.counts.value;
    }

    let groups: Group[];
    if (cache.groups !== undefined && now - cache.groups.fetchedAt < GROUPS_TTL_MS) {
        groups = cache.groups.value;
    } else {
        groups = z.array(groupSchema).parse(await getJson(fetchFn, `${backendUrl}/user/groups`, accessToken));
        cache.groups = { fetchedAt: now, value: groups };
    }

    const counts = await Promise.all(
        groups.slice(0, MAX_GROUPS).map(async (group): Promise<GroupPendingCounts> => {
            const query = new URLSearchParams({ groupIdsFilter: group.groupId.toString(), page: '0', size: '0' });
            const response = getSequencesResponse.parse(
                await getJson(fetchFn, `${backendUrl}/${organism}/get-sequences?${query.toString()}`, accessToken),
            );
            return {
                groupId: group.groupId,
                groupName: group.groupName,
                ...summarizeCounts(response.statusCounts, response.processingResultCounts),
            };
        }),
    );
    cache.counts = { fetchedAt: now, value: counts };

    try {
        storage.setItem(key, JSON.stringify(cache));
    } catch {
        // Storage full or disabled: the banner still works, just without caching.
    }
    return counts;
}

/** Identifies a set of counts so that a dismissed banner reappears once the counts change. */
export function countsSignature(groups: GroupPendingCounts[]) {
    return groups
        .filter(needsAttention)
        .map((g) => `${g.groupId}:${g.readyToApprove}:${g.withErrors}`)
        .join(',');
}
