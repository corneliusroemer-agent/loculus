import { ok } from 'neverthrow';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getVersionsData } from './getVersionsData.ts';
import { LapisClient } from '../../../services/lapisClient.ts';
import { findOrganismOfAccession } from '../../../utils/findOrganismOfAccession.ts';

vi.mock('../../../utils/findOrganismOfAccession.ts', () => ({ findOrganismOfAccession: vi.fn() }));

const getHistory = vi.fn();
let createForOrganism: ReturnType<typeof vi.spyOn>;

describe('getVersionsData', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        getHistory.mockReset();
        createForOrganism = vi.spyOn(LapisClient, 'createForOrganism').mockReturnValue({
            getAllSequenceEntryHistoryForAccession: getHistory,
        } as unknown as LapisClient);
    });

    test('loads the history from the organism that has the accession only', async () => {
        vi.mocked(findOrganismOfAccession).mockResolvedValue('ebola');
        getHistory.mockResolvedValue(ok([{ accession: 'PP_1', version: 1 }]));

        const { organism, versionListResult } = await getVersionsData('PP_1');

        expect(organism).toBe('ebola');
        expect(versionListResult.isOk()).toBe(true);
        expect(createForOrganism).toHaveBeenCalledTimes(1);
        expect(createForOrganism).toHaveBeenCalledWith('ebola');
    });

    test('returns not found without querying history when no organism has the accession', async () => {
        vi.mocked(findOrganismOfAccession).mockResolvedValue(undefined);

        const { organism, versionListResult } = await getVersionsData('PP_1');

        expect(organism).toBeUndefined();
        expect(versionListResult._unsafeUnwrapErr()).toBe('Sequence not found');
        expect(getHistory).not.toHaveBeenCalled();
    });
});
