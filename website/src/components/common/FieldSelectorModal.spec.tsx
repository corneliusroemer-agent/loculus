import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type FieldItem, FieldSelectorModal, fieldMatchesQuery } from './FieldSelectorModal.tsx';

const fields: FieldItem[] = [
    { name: 'hostNameScientific', displayName: 'Host species', header: 'Host', isChecked: false },
    { name: 'hostAge', displayName: 'Host age', header: 'Host', isChecked: false },
    { name: 'geoLocCountry', displayName: 'Collection country', header: 'Sample details', isChecked: true },
    { name: 'sampleCollectionDate', displayName: 'Collection date', header: 'Sample details', isChecked: false },
    { name: 'authors', displayName: 'Authors', header: 'Authors', isChecked: true },
];

function renderModal(setFieldSelected = vi.fn()) {
    render(
        <FieldSelectorModal
            isOpen={true}
            onClose={vi.fn()}
            title='Customize columns'
            fields={fields}
            setFieldSelected={setFieldSelected}
        />,
    );
    return setFieldSelected;
}

describe('fieldMatchesQuery', () => {
    it.each([
        ['', true],
        ['country', true],
        ['COUNTRY', true],
        ['geo_loc', true],
        ['geoloc', true],
        ['sample details', true],
        ['host', false],
    ])('matches %j: %s', (query, expected) => {
        expect(fieldMatchesQuery(fields[2], query)).toBe(expected);
    });
});

describe('FieldSelectorModal filter', () => {
    it('shows only matching fields and counts them', async () => {
        renderModal();
        await userEvent.type(screen.getByLabelText('Filter fields'), 'collection');

        expect(screen.getByLabelText('Collection country')).toBeInTheDocument();
        expect(screen.getByLabelText('Collection date')).toBeInTheDocument();
        expect(screen.queryByLabelText('Host species')).not.toBeInTheDocument();
        expect(screen.getByTestId('field-selector-filter-count')).toHaveTextContent('2 of 5 fields');
    });

    it('matches a section header', async () => {
        renderModal();
        await userEvent.type(screen.getByLabelText('Filter fields'), 'host');

        expect(screen.getByLabelText('Host species')).toBeInTheDocument();
        expect(screen.getByLabelText('Host age')).toBeInTheDocument();
        expect(screen.queryByLabelText('Authors')).not.toBeInTheDocument();
    });

    it('selects only the shown fields', async () => {
        const setFieldSelected = renderModal();
        await userEvent.type(screen.getByLabelText('Filter fields'), 'host');
        await userEvent.click(screen.getByRole('button', { name: 'Select all shown' }));

        expect(setFieldSelected.mock.calls).toEqual([
            ['hostNameScientific', true],
            ['hostAge', true],
        ]);
    });

    it('says when nothing matches', async () => {
        renderModal();
        await userEvent.type(screen.getByLabelText('Filter fields'), 'xyz');

        expect(screen.getByText(/No field matches/)).toBeInTheDocument();
    });
});
