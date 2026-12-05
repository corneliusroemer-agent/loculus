import Papa from 'papaparse';
import { describe, expect, test } from 'vitest';

import { seqSetToTsv } from './seqSetToTsv';
import { SeqSetRecordType, type SeqSet } from '../../types/seqSetCitation';

const seqSet: SeqSet = {
    seqSetId: 'id-1',
    seqSetVersion: 1,
    name: 'My set',
    createdAt: '2026-01-01T00:00:00Z',
    createdBy: 'user',
    description: 'pasted from a spreadsheet:\tcolumn two, "quoted"',
    seqSetDOI: null,
};

const records = [
    { accession: 'LOC_1', type: SeqSetRecordType.loculus, isFocal: true },
    { accession: 'LOC_2', type: SeqSetRecordType.loculus, isFocal: false },
];

describe('seqSetToTsv', () => {
    test('keeps a description with a tab and quotes in one cell', () => {
        const tsv = seqSetToTsv(seqSet, records);
        const parsed = Papa.parse<Record<string, string>>(tsv, { delimiter: '\t', header: true });

        expect(parsed.errors).toEqual([]);
        expect(parsed.data).toEqual([
            {
                seqSetId: 'id-1',
                seqSetVersion: '1',
                name: 'My set',
                createdAt: '2026-01-01T00:00:00Z',
                createdBy: 'user',
                description: 'pasted from a spreadsheet:\tcolumn two, "quoted"',
                seqSetDOI: '',
                focalAccessions: 'LOC_1',
                backgroundAccessions: 'LOC_2',
            },
        ]);
    });

    test('leaves plain values unquoted', () => {
        const tsv = seqSetToTsv({ ...seqSet, description: 'plain' }, records);
        expect(tsv.split('\r\n')[1]).toBe('id-1\t1\tMy set\t2026-01-01T00:00:00Z\tuser\tplain\t\tLOC_1\tLOC_2');
    });
});
