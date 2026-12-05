import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { SEARCH_EVENT_DEBOUNCE_MS, serializeSearchParameters, useSearchUsageEvents } from './useSearchUsageEvents.ts';

const pushEvent = vi.fn();
const idle = { isError: false, error: null };

type Props = Parameters<typeof useSearchUsageEvents>[0];
const baseProps: Props = {
    organism: 'mpox',
    lapisSearchParameters: { versionStatus: 'LATEST_VERSION' },
    hiddenFieldNames: ['versionStatus'],
    firstResultsShown: false,
    totalSequences: 10,
    aggregated: idle,
    details: idle,
};

describe('useSearchUsageEvents', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        pushEvent.mockReset();
        (window as Window & { faro?: unknown }).faro = { api: { pushEvent } };
    });
    afterEach(() => {
        vi.useRealTimers();
        delete (window as Window & { faro?: unknown }).faro;
    });

    test('serializes parameters like a query string', () => {
        expect(serializeSearchParameters({ a: 'x', b: ['y', 'z'], c: undefined, d: 3 })).toBe('a=x&b=y&b=z&d=3');
    });

    test('sends one debounced search event per filter change, excluding hidden fields from filterKeys', () => {
        const { rerender } = renderHook((props: Props) => useSearchUsageEvents(props), { initialProps: baseProps });
        vi.advanceTimersByTime(SEARCH_EVENT_DEBOUNCE_MS);
        expect(pushEvent).toHaveBeenLastCalledWith(
            'search',
            expect.objectContaining({ organism: 'mpox', filterKeys: '', filterCount: '0', initial: 'true' }),
            'loculus',
        );

        rerender({ ...baseProps, lapisSearchParameters: { versionStatus: 'LATEST_VERSION', country: 'K' } });
        rerender({ ...baseProps, lapisSearchParameters: { versionStatus: 'LATEST_VERSION', country: 'Kenya' } });
        vi.advanceTimersByTime(SEARCH_EVENT_DEBOUNCE_MS);

        const searchEvents = pushEvent.mock.calls.filter(([name]) => name === 'search');
        expect(searchEvents).toHaveLength(2);
        expect(searchEvents[1][1]).toMatchObject({
            filters: 'versionStatus=LATEST_VERSION&country=Kenya',
            filterKeys: 'country',
            initial: 'false',
        });
    });

    test('reports time to first results once and reports query errors', () => {
        const { rerender } = renderHook((props: Props) => useSearchUsageEvents(props), { initialProps: baseProps });
        rerender({ ...baseProps, firstResultsShown: true });
        rerender({ ...baseProps, firstResultsShown: true, totalSequences: 11 });
        rerender({
            ...baseProps,
            firstResultsShown: true,
            details: { isError: true, error: Object.assign(new Error('Bad'), { response: { status: 400 } }) },
        });

        const names = pushEvent.mock.calls.map((call) => call[0] as string);
        expect(names.filter((name) => name === 'search_ready')).toHaveLength(1);
        expect(pushEvent).toHaveBeenCalledWith(
            'search_error',
            { organism: 'mpox', endpoint: 'details', status: '400', message: 'Bad' },
            'loculus',
        );
    });
});
