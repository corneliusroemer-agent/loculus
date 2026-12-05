import { describe, expect, it } from 'vitest';

import { insdcLookups, parseInsdcAccession } from './insdcAccession.ts';
import type { Metadata } from '../types/config.ts';

const field = (name: string): Metadata => ({ name, type: 'string' });

const metadata = [
    field('accession'),
    field('insdcAccessionBase'),
    field('insdcAccessionFull'),
    field('insdcAccessionBase_L'),
    field('insdcAccessionFull_L'),
    field('insdcRawReadsAccession'),
];

describe('parseInsdcAccession', () => {
    it.each([
        ['AB185914.2', { base: 'AB185914', full: 'AB185914.2' }],
        ['ab185914', { base: 'AB185914', full: undefined }],
        ['NC_006432.1', { base: 'NC_006432', full: 'NC_006432.1' }],
        ['OZ123456', { base: 'OZ123456', full: undefined }],
        [' MN908947.3 ', { base: 'MN908947', full: 'MN908947.3' }],
        ['JAHXYZ010000001.1', { base: 'JAHXYZ010000001', full: 'JAHXYZ010000001.1' }],
    ])('parses %s', (input, expected) => {
        expect(parseInsdcAccession(input)).toEqual(expected);
    });

    it.each(['', 'LOC_0000MXJ', 'AB12', 'hello world', 'AB185914.x'])('rejects %j', (input) => {
        expect(parseInsdcAccession(input)).toBeUndefined();
    });
});

describe('insdcLookups', () => {
    it('uses the versioned fields for a versioned accession', () => {
        expect(insdcLookups('AB185914.2', metadata)).toEqual([
            { field: 'insdcAccessionFull', value: 'AB185914.2' },
            { field: 'insdcAccessionFull_L', value: 'AB185914.2' },
        ]);
    });

    it('uses the base fields for an unversioned accession', () => {
        expect(insdcLookups('AB185914', metadata)).toEqual([
            { field: 'insdcAccessionBase', value: 'AB185914' },
            { field: 'insdcAccessionBase_L', value: 'AB185914' },
        ]);
    });

    it('falls back to the base fields when asked', () => {
        expect(insdcLookups('AB185914.1', metadata, true)).toEqual([
            { field: 'insdcAccessionBase', value: 'AB185914' },
            { field: 'insdcAccessionBase_L', value: 'AB185914' },
        ]);
    });

    it('returns nothing for organisms without INSDC fields or for non-INSDC input', () => {
        expect(insdcLookups('AB185914', [field('accession')])).toEqual([]);
        expect(insdcLookups('not an accession', metadata)).toEqual([]);
    });
});
