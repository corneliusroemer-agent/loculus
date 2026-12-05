import { describe, expect, test } from 'vitest';

import { findOrganismOfAccession } from './findOrganismOfAccession.ts';

describe('findOrganismOfAccession', () => {
    test('returns the organism that has the accession', async () => {
        const probe = (organism: string) => Promise.resolve(organism === 'ebola');
        expect(await findOrganismOfAccession('PP_1', ['mpox', 'ebola', 'zika'], probe)).toBe('ebola');
    });

    test('ignores organisms whose LAPIS fails', async () => {
        const probe = (organism: string) =>
            organism === 'mpox' ? Promise.reject(new Error('down')) : Promise.resolve(organism === 'zika');
        expect(await findOrganismOfAccession('PP_1', ['mpox', 'ebola', 'zika'], probe)).toBe('zika');
    });

    test('returns undefined when no organism has the accession', async () => {
        const probe = () => Promise.resolve(false);
        expect(await findOrganismOfAccession('PP_1', ['mpox', 'ebola'], probe)).toBeUndefined();
    });
});
