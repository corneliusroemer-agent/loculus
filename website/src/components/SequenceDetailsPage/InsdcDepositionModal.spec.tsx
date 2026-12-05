import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { getInsdcDepositionInfo, InsdcDepositionModal, isInsdcDepositionField } from './InsdcDepositionModal';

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
            insdcAccessionFull_L: 'OZ000001.1', // eslint-disable-line @typescript-eslint/naming-convention
            insdcAccessionFull_S: 'OZ000002.1', // eslint-disable-line @typescript-eslint/naming-convention
            insdcRawReadsAccession: 'ERR1, ERR2',
        });
        expect(info.status).toBe('deposited');
        expect(info.insdcAccessions).toEqual(['OZ000001.1', 'OZ000002.1']);
        expect(info.rawReadsAccessions).toEqual(['ERR1', 'ERR2']);
    });
});

describe('isInsdcDepositionField', () => {
    it('matches the write-back fields including per-segment ones', () => {
        expect(isInsdcDepositionField('insdcAccessionFull_L')).toBe(true);
        expect(isInsdcDepositionField('biosampleAccession')).toBe(true);
        expect(isInsdcDepositionField('insdcAccessionBase')).toBe(false);
    });
});

describe('InsdcDepositionModal', () => {
    it('opens a dialog with the status and ENA links', () => {
        render(<InsdcDepositionModal metadata={{ biosampleAccession: 'SAMEA1', insdcAccessionFull: 'OZ000001.1' }} />);
        fireEvent.click(screen.getByRole('button', { name: '(INSDC status)' }));
        expect(screen.getByText('Available in INSDC')).toBeVisible();
        expect(screen.getByRole('link', { name: 'OZ000001.1' })).toHaveAttribute(
            'href',
            'https://www.ebi.ac.uk/ena/browser/view/OZ000001.1',
        );
    });
});
