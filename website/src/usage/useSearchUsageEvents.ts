import { useEffect, useRef } from 'react';

import { trackUsage } from './trackUsage.ts';

export const SEARCH_EVENT_DEBOUNCE_MS = 1500;

type QueryState = { isError: boolean; error: unknown };

type SearchUsageInput = {
    organism: string;
    lapisSearchParameters: Record<string, unknown>;
    hiddenFieldNames: string[];
    firstResultsShown: boolean;
    totalSequences: number | undefined;
    aggregated: QueryState;
    details: QueryState;
};

/** URL-style serialisation of LAPIS search parameters, as they would appear in a query string. */
export function serializeSearchParameters(parameters: Record<string, unknown>): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(parameters)) {
        if (value === undefined || value === null || value === '') continue;
        const values = Array.isArray(value) ? value : [value];
        for (const item of values) params.append(key, typeof item === 'string' ? item : JSON.stringify(item));
    }
    return params.toString();
}

function errorStatus(error: unknown): number | undefined {
    const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
    return typeof status === 'number' ? status : undefined;
}

/**
 * Search-page usage events:
 * `search` with the filters in effect, debounced so typing in a field yields one event;
 * `search_ready` once, with the time from navigation start until the first client-side results showed;
 * `search_error` when the count or the table query fails.
 */
export function useSearchUsageEvents({
    organism,
    lapisSearchParameters,
    hiddenFieldNames,
    firstResultsShown,
    totalSequences,
    aggregated,
    details,
}: SearchUsageInput): void {
    const searchCount = useRef(0);
    const totalRef = useRef(totalSequences);
    totalRef.current = totalSequences;

    useEffect(() => {
        const timer = setTimeout(() => {
            const filterKeys = Object.entries(lapisSearchParameters)
                .filter(([key, value]) => !hiddenFieldNames.includes(key) && value !== undefined && value !== '')
                .map(([key]) => key)
                .sort();
            trackUsage('search', {
                organism,
                filters: serializeSearchParameters(lapisSearchParameters),
                filterKeys,
                filterCount: filterKeys.length,
                initial: searchCount.current === 0,
                resultCount: totalRef.current,
            });
            searchCount.current++;
        }, SEARCH_EVENT_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [lapisSearchParameters]);

    const readyReported = useRef(false);
    useEffect(() => {
        if (!firstResultsShown || readyReported.current) return;
        readyReported.current = true;
        trackUsage('search_ready', { organism, msSinceNavigation: Math.round(performance.now()) });
    }, [firstResultsShown]);

    useEffect(() => {
        if (!aggregated.isError) return;
        trackUsage('search_error', {
            organism,
            endpoint: 'aggregated',
            status: errorStatus(aggregated.error),
            message: aggregated.error instanceof Error ? aggregated.error.message : undefined,
        });
    }, [aggregated.isError]);

    useEffect(() => {
        if (!details.isError) return;
        trackUsage('search_error', {
            organism,
            endpoint: 'details',
            status: errorStatus(details.error),
            message: details.error instanceof Error ? details.error.message : undefined,
        });
    }, [details.isError]);
}
