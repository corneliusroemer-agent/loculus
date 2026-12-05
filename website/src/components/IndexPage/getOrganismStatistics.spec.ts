import { err, ok } from 'neverthrow';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { clearOrganismStatisticsCache, getOrganismStatisticsMap } from './getOrganismStatistics';

const call = vi.fn();

vi.mock('../../services/lapisClient.ts', () => ({
    // eslint-disable-next-line @typescript-eslint/naming-convention
    LapisClient: { createForOrganism: () => ({ call }) },
}));
vi.mock('../../config.ts', () => ({
    getSchema: () => ({ metadata: [] }),
}));

const aggregated = (count: number) => ok({ data: [{ count }], info: { dataVersion: '1700000000' } });

describe('getOrganismStatisticsMap', () => {
    beforeEach(() => {
        clearOrganismStatisticsCache();
        call.mockReset();
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    test('reuses LAPIS results within the cache lifetime and refetches after it', async () => {
        call.mockImplementation((_endpoint: string, params: Record<string, unknown>) =>
            Promise.resolve(aggregated(params.versionStatus === 'REVOKED' ? 2 : 10)),
        );

        const first = await getOrganismStatisticsMap(['dummy'], 30);
        expect(first.get('dummy')).toMatchObject({ totalSequences: 10, recentSequences: 8 });
        expect(call).toHaveBeenCalledTimes(3);

        await getOrganismStatisticsMap(['dummy'], 30);
        expect(call).toHaveBeenCalledTimes(3);

        vi.advanceTimersByTime(61_000);
        await getOrganismStatisticsMap(['dummy'], 30);
        expect(call).toHaveBeenCalledTimes(6);
    });

    test('does not cache failed LAPIS requests', async () => {
        call.mockResolvedValue(err(new Error('LAPIS down')));

        const failed = await getOrganismStatisticsMap(['dummy'], 30);
        expect(failed.get('dummy')).toMatchObject({ totalSequences: 0, recentSequences: 0 });

        call.mockResolvedValue(aggregated(5));
        const recovered = await getOrganismStatisticsMap(['dummy'], 30);
        expect(recovered.get('dummy')).toMatchObject({ totalSequences: 5 });
    });
});
