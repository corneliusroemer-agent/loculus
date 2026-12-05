import { describe, expect, it } from 'vitest';

import { getInsdcDepositionInfo } from './InsdcDepositionModal';

describe('getInsdcDepositionInfo', () => {
    it('is notDeposited when no accession fields are set', () => {
        expect(getInsdcDepositionInfo({ insdcAccessionFull: null, biosampleAccession: '' }).status).toBe(
            'notDeposited',
        );
    });

    it('is inProgress when only project or sample accessions exist', () => {
        const info = getInsdcDepositionInfo({ bioprojectAccession: 'PRJEB1', biosampleAccession: 'SAMEA1' });
        expect(info.status).toBe('inProgress');
        expect(info.biosampleAccession).toBe('SAMEA1');
    });

    it('collects per-segment sequence accessions and marks deposited', () => {
        const info = getInsdcDepositionInfo({
            'insdcAccessionFull_L': 'OZ000001.1', // eslint-disable-line @typescript-eslint/naming-convention
            'insdcAccessionFull_S': 'OZ000002.1', // eslint-disable-line @typescript-eslint/naming-convention
            insdcRawReadsAccession: 'ERR1, ERR2',
        });
        expect(info.status).toBe('deposited');
        expect(info.insdcAccessions).toEqual(['OZ000001.1', 'OZ000002.1']);
        expect(info.rawReadsAccessions).toEqual(['ERR1', 'ERR2']);
    });
});
