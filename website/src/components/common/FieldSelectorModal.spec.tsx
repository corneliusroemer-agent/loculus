import { fireEvent, render, screen, within } from '@testing-library/react';
import { type FC, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { type FieldItem, FieldSelectorModal, fieldMatchesQuery } from './FieldSelectorModal.tsx';

vi.mock('./BaseDialog.tsx', () => ({
    // eslint-disable-next-line @typescript-eslint/naming-convention
    BaseDialog: vi.fn(({ children, isOpen }) => (isOpen ? <div>{children}</div> : null)),
}));

const initialFields: FieldItem[] = [
    { name: 'country', displayName: 'Country', header: 'Sampling', order: 1, isChecked: true, isDefault: true },
    { name: 'collectionDate', displayName: 'Collection date', header: 'Sampling', order: 2, isChecked: false },
    { name: 'hostName', displayName: 'Host name', header: 'Host', order: 3, isChecked: false, isDefault: true },
    { name: 'hostAge', displayName: 'Host age', header: 'Host', order: 4, isChecked: true, isDefault: false },
    {
        name: 'accessionVersion',
        displayName: 'Accession version',
        header: 'Sampling',
        order: 0,
        isChecked: true,
        displayState: { type: 'alwaysChecked' },
    },
];

const Harness: FC = () => {
    const [fields, setFields] = useState(initialFields);
    return (
        <FieldSelectorModal
            isOpen
            onClose={() => {}}
            title='Fields'
            fields={fields}
            setFieldSelected={(name, selected) =>
                setFields((prev) => prev.map((f) => (f.name === name ? { ...f, isChecked: selected } : f)))
            }
        />
    );
};

const search = () => screen.getByTestId('field-selector-search');
const selectedChips = () => within(screen.getByTestId('field-selector-selected'));

describe('fieldMatchesQuery', () => {
    it('requires every term to match display name, name or header', () => {
        expect(fieldMatchesQuery(initialFields[2], 'host')).toBe(true);
        expect(fieldMatchesQuery(initialFields[2], 'HOST name')).toBe(true);
        expect(fieldMatchesQuery(initialFields[1], 'sampling date')).toBe(true);
        expect(fieldMatchesQuery(initialFields[1], 'host date')).toBe(false);
        expect(fieldMatchesQuery(initialFields[1], '   ')).toBe(true);
    });
});

describe('FieldSelectorModal', () => {
    it('filters fields and hides groups without matches', () => {
        render(<Harness />);
        fireEvent.change(search(), { target: { value: 'age' } });

        expect(screen.getByLabelText('Host age')).toBeInTheDocument();
        expect(screen.queryByLabelText('Host name')).not.toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Sampling' })).not.toBeInTheDocument();

        fireEvent.change(search(), { target: { value: 'nothing like this' } });
        expect(screen.getByText(/No fields match/)).toBeInTheDocument();
    });

    it('lists selected fields on top and removes them from there', () => {
        render(<Harness />);
        expect(selectedChips().getByText('Selected (3)')).toBeInTheDocument();
        expect(selectedChips().queryByLabelText('Remove Accession version')).not.toBeInTheDocument();

        fireEvent.click(selectedChips().getByLabelText('Remove Host age'));

        expect(screen.getByLabelText('Host age')).not.toBeChecked();
        expect(selectedChips().getByText('Selected (2)')).toBeInTheDocument();
    });

    it('selects and clears a whole group, limited to search matches while searching', () => {
        render(<Harness />);
        fireEvent.click(screen.getByLabelText('Select all in Host'));
        expect(screen.getByLabelText('Host name')).toBeChecked();

        fireEvent.click(screen.getByLabelText('Clear in Host'));
        expect(screen.getByLabelText('Host name')).not.toBeChecked();
        expect(screen.getByLabelText('Host age')).not.toBeChecked();

        fireEvent.change(search(), { target: { value: 'name' } });
        fireEvent.click(screen.getByLabelText('Select all matching in Host'));
        fireEvent.change(search(), { target: { value: '' } });
        expect(screen.getByLabelText('Host name')).toBeChecked();
        expect(screen.getByLabelText('Host age')).not.toBeChecked();
    });

    it('resets to defaults without touching always-included fields', () => {
        render(<Harness />);
        fireEvent.click(screen.getByText('Select none'));
        expect(screen.getByLabelText('Country')).not.toBeChecked();
        expect(screen.getByLabelText('Accession version (always included)')).toBeChecked();

        fireEvent.click(screen.getByText('Reset to defaults'));

        expect(screen.getByLabelText('Country')).toBeChecked();
        expect(screen.getByLabelText('Host name')).toBeChecked();
        expect(screen.getByLabelText('Host age')).not.toBeChecked();
        expect(screen.getByLabelText('Collection date')).not.toBeChecked();
    });

    it('supports the keyboard: Enter toggles the first match, arrows move focus, Escape clears', () => {
        render(<Harness />);
        fireEvent.change(search(), { target: { value: 'collection' } });
        fireEvent.keyDown(search(), { key: 'Enter' });
        expect(screen.getByLabelText('Collection date')).toBeChecked();

        fireEvent.keyDown(search(), { key: 'ArrowDown' });
        expect(screen.getByLabelText('Collection date')).toHaveFocus();
        fireEvent.keyDown(screen.getByLabelText('Collection date'), { key: 'ArrowUp' });
        expect(search()).toHaveFocus();

        fireEvent.keyDown(search(), { key: 'Escape' });
        expect(search()).toHaveValue('');
    });

    it('hides "Reset to defaults" when no field carries a default', () => {
        render(
            <FieldSelectorModal
                isOpen
                onClose={() => {}}
                title='Fields'
                fields={[{ name: 'a', isChecked: false }]}
                setFieldSelected={() => {}}
            />,
        );
        expect(screen.queryByText('Reset to defaults')).not.toBeInTheDocument();
    });
});
