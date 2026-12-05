import { DateTime, FixedOffsetZone } from 'luxon';

import { getSchema } from '../../config.ts';
import { LapisClient } from '../../services/lapisClient.ts';
import {
    EARLIEST_RELEASE_DATE_FIELD,
    RELEASED_AT_FIELD,
    VERSION_STATUS_FIELD,
    IS_REVOCATION_FIELD,
} from '../../settings.ts';
import { versionStatuses } from '../../types/lapis';

export type OrganismStatistics = {
    totalSequences: number;
    recentSequences: number;
    lastUpdatedAt: DateTime | undefined;
};
type OrganismStatisticsMap = Map<string, OrganismStatistics>;

const TIMEOUT_MS = 500;
const CACHE_TTL_MS = 60_000;

type CacheEntry = { expiresAt: number; value: Promise<unknown> };
const cache = new Map<string, CacheEntry>();

/**
 * Shares one LAPIS request per key between concurrent page views and reuses its result for CACHE_TTL_MS.
 * A request that fails (resolves to undefined) is dropped from the cache, so the next view retries.
 * A request that outlives the page's timeout keeps running and fills the cache for later views.
 */
const cached = <T>(key: string, fetch: () => Promise<T | undefined>): Promise<T | undefined> => {
    const now = Date.now();
    const hit = cache.get(key);
    if (hit !== undefined && hit.expiresAt > now) {
        return hit.value as Promise<T | undefined>;
    }
    const value = fetch().catch(() => undefined);
    const entry = { expiresAt: now + CACHE_TTL_MS, value };
    cache.set(key, entry);
    void value.then((result) => {
        if (result === undefined && cache.get(key) === entry) {
            cache.delete(key);
        }
    });
    return value;
};

export const clearOrganismStatisticsCache = () => cache.clear();

export const getOrganismStatisticsMap = async (
    organismNames: string[],
    numberDaysAgo: number,
): Promise<OrganismStatisticsMap> => {
    const statistics = await Promise.all(
        organismNames.map((organism) => getOrganismStatistics(organism, numberDaysAgo)),
    );
    const result = new Map<string, OrganismStatistics>();
    for (let i = 0; i < organismNames.length; i++) {
        result.set(organismNames[i], statistics[i]);
    }
    return result;
};

const getOrganismStatistics = async (organism: string, numberDaysAgo: number): Promise<OrganismStatistics> => {
    const [totalAndLastUpdatedAt, recent] = await Promise.all([
        withTimeout(
            cached(`total:${organism}`, () => getTotalAndLastUpdatedAt(organism)),
            TIMEOUT_MS,
            'timeout' as const,
        ),
        withTimeout(
            cached(`recent:${organism}:${numberDaysAgo}`, () => getRecent(organism, numberDaysAgo)),
            TIMEOUT_MS,
            0,
        ),
    ]);
    const { total, lastUpdatedAt } =
        totalAndLastUpdatedAt === 'timeout'
            ? { total: -1, lastUpdatedAt: undefined }
            : (totalAndLastUpdatedAt ?? { total: 0, lastUpdatedAt: undefined });
    return {
        totalSequences: total,
        recentSequences: recent ?? 0,
        lastUpdatedAt,
    };
};

const withTimeout = <T, D>(promise: Promise<T>, ms: number, defaultValue: D): Promise<T | D> => {
    const timeout = new Promise<D>((resolve) => setTimeout(() => resolve(defaultValue), ms));
    return Promise.race([promise, timeout]);
};

const getTotalAndLastUpdatedAt = async (
    organism: string,
): Promise<{ total: number; lastUpdatedAt: DateTime | undefined } | undefined> => {
    const client = LapisClient.createForOrganism(organism);
    return (
        await client.call('aggregated', {
            [VERSION_STATUS_FIELD]: versionStatuses.latestVersion,
            [IS_REVOCATION_FIELD]: 'false',
        })
    )
        .map((x) => ({
            total: x.data[0].count,
            lastUpdatedAt: DateTime.fromSeconds(Number.parseInt(x.info.dataVersion, 10), {
                zone: FixedOffsetZone.utcInstance,
            }),
        }))
        .unwrapOr(undefined);
};

const hasEarliestReleaseDateField = (organism: string): boolean =>
    getSchema(organism).metadata.some((field) => field.name === EARLIEST_RELEASE_DATE_FIELD);

/**
 * Builds the LAPIS filter that selects sequences released within the recency window.
 *
 * If the organism configures the `earliestReleaseDate` metadata field, that date field is used
 * so that sequences imported from external sources (e.g. INSDC) are counted by their original
 * release date rather than their import date into Loculus. Otherwise the internal
 * `releasedAtTimestamp` is used.
 */
const getRecentFilter = (organism: string, numberDaysAgo: number): Record<string, string | number> => {
    if (hasEarliestReleaseDateField(organism)) {
        const recentDate = DateTime.utc().minus({ days: numberDaysAgo }).toISODate();
        return { [`${EARLIEST_RELEASE_DATE_FIELD}From`]: recentDate };
    }
    const recentTimestamp = Math.floor(Date.now() / 1000 - numberDaysAgo * 24 * 60 * 60);
    return { [`${RELEASED_AT_FIELD}From`]: recentTimestamp };
};

/**
 * Note: This method undercounts in cases where recently released sequences
 * are later revoked and then unrevoked (revised), all within the "recency window".
 * This trade-off allows for a simpler, more efficient query
 * without needing to fetch individual accession lists.
 */
const getRecent = async (organism: string, numberDaysAgo: number): Promise<number | undefined> => {
    const recentFilter = getRecentFilter(organism, numberDaysAgo);
    const client = LapisClient.createForOrganism(organism);
    const [recentlyReleased, recentlyReleasedThenRevoked] = await Promise.all([
        client.call('aggregated', {
            ...recentFilter,
            version: 1,
        }),
        client.call('aggregated', {
            ...recentFilter,
            version: 1,
            [VERSION_STATUS_FIELD]: versionStatuses.revoked,
        }),
    ]);
    if (recentlyReleased.isErr() || recentlyReleasedThenRevoked.isErr()) {
        return undefined;
    }
    return recentlyReleased.value.data[0].count - recentlyReleasedThenRevoked.value.data[0].count;
};
