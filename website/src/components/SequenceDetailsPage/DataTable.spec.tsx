import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import DataTableComponent from './DataTable';
import { getDataTableData } from './getDataTableData';
import { type TableDataEntry } from './types';
import { type ReferenceGenomesInfo } from '../../types/referencesGenomes';

const referenceGenomesInfo: ReferenceGenomesInfo = {
    segmentReferenceGenomes: {},
    segmentDisplayNames: {},
    isMultiSegmented: false,
    useLapisMultiSegmentedEndpoint: false,
};

const authorsEntry = (value: string): TableDataEntry => ({
    label: 'Authors',
    name: 'authors',
    value,
    header: 'Authors',
    type: { kind: 'metadata', metadataType: 'authors' },
    orderOnDetailsPage: 800,
});

const authorAffiliationsEntry = (value: string): TableDataEntry => ({
    label: 'Author affiliations',
    name: 'authorAffiliations',
    value,
    header: 'Authors',
    type: { kind: 'metadata', metadataType: 'string' },
    orderOnDetailsPage: 820,
});

const renderDataTable = (entries: TableDataEntry[]) =>
    render(
        <DataTableComponent
            dataTableData={getDataTableData(entries)}
            dataUseTermsHistory={[]}
            referenceGenomesInfo={referenceGenomesInfo}
        />,
    );

describe('DataTable', () => {
    it('shows author affiliations even when the authors field is empty', () => {
        renderDataTable([authorsEntry(''), authorAffiliationsEntry('Some Institute; Other Institute')]);

        expect(screen.getByText(/Some Institute/)).toBeInTheDocument();
        expect(screen.queryByText('Author affiliations')).not.toBeInTheDocument();
    });

    it('shows authors and affiliations when both are present', () => {
        renderDataTable([authorsEntry('Smith, Anna; Perez, Tom'), authorAffiliationsEntry('Some Institute')]);

        expect(screen.getByText(/Anna Smith/)).toBeInTheDocument();
        expect(screen.getByText(/Some Institute/)).toBeInTheDocument();
    });

    it('shows authors when there are no affiliation fields', () => {
        renderDataTable([authorsEntry('Smith, Anna')]);

        expect(screen.getByText(/Anna Smith/)).toBeInTheDocument();
    });

    it('shows neither authors nor affiliations when both are empty', () => {
        const { container } = renderDataTable([authorsEntry('')]);

        expect(screen.queryByText(/Smith/)).not.toBeInTheDocument();
        expect(container.textContent).toBe('');
    });
});
