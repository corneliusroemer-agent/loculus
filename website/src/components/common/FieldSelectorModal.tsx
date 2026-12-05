import { type FC, type KeyboardEvent, useId, useMemo, useRef, useState } from 'react';

import { BaseDialog } from './BaseDialog.tsx';
import { Button } from './Button';
import { ACCESSION_VERSION_FIELD } from '../../settings.ts';
import type { Metadata } from '../../types/config.ts';
import type { ReferenceGenomesInfo } from '../../types/referencesGenomes.ts';
import { CustomTooltip } from '../../utils/CustomTooltip.tsx';
import { segmentReferenceSelected, type SegmentReferenceSelections } from '../../utils/sequenceTypeHelpers.ts';
import SearchIcon from '~icons/material-symbols/search';

export type FieldItem = {
    name: string;
    displayName?: string;
    header?: string;
    displayState?: FieldItemDisplayState;
    order?: number;
    isChecked: boolean;
    /** Whether the field is selected by default; enables "Reset to defaults" when set on any field */
    isDefault?: boolean;
};

export const fieldItemDisplayStateType = {
    /** "disable" the checkbox and force-check it */
    alwaysChecked: 'alwaysChecked',
    /** grey out the label but allow checking/unchecking the checkbox */
    greyedOut: 'greyedOut',
    /** disable the checkbox (force-uncheck it) */
    disabled: 'disabled',
} as const;

export type FieldItemDisplayState =
    | {
          type: typeof fieldItemDisplayStateType.alwaysChecked;
      }
    | {
          type: typeof fieldItemDisplayStateType.greyedOut | typeof fieldItemDisplayStateType.disabled;
          /** On hover of the label: explain why the field is greyed out/disabled */
          tooltip: string;
      };

type FieldSelectorModalProps = {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    fields: FieldItem[];
    setFieldSelected: (fieldName: string, selected: boolean) => void;
};

type HeaderGroup = { header: string; rows: FieldItem[]; meanOrder: number };

const textLinkClass = 'text-sm text-primary-600 hover:text-primary-900 font-medium';

export function groupFieldsByHeader(fields: FieldItem[]): HeaderGroup[] {
    const fieldsByHeader = fields.reduce<Record<string, FieldItem[]>>((acc, field) => {
        const header = field.header ?? 'Other';
        acc[header] = acc[header] ?? [];
        acc[header].push(field);
        return acc;
    }, {});

    const headerGroups: HeaderGroup[] = [];
    for (const [header, rows] of Object.entries(fieldsByHeader)) {
        rows.sort((a, b) => (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY));

        const definedOrders = rows.map((r) => r.order).filter((o): o is number => o !== undefined);
        const meanOrder =
            definedOrders.length > 0
                ? definedOrders.reduce((sum, o) => sum + o, 0) / definedOrders.length
                : Number.POSITIVE_INFINITY;
        headerGroups.push({ header, rows, meanOrder });
    }

    headerGroups.sort((a, b) => a.meanOrder - b.meanOrder);
    return headerGroups;
}

/** Every whitespace-separated term of the query must occur in the field's display name, name or header. */
export function fieldMatchesQuery(field: FieldItem, query: string): boolean {
    const terms = query
        .toLowerCase()
        .split(/\s+/)
        .filter((term) => term.length > 0);
    if (terms.length === 0) {
        return true;
    }
    const haystack = `${field.displayName ?? ''} ${field.name} ${field.header ?? ''}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
}

function refreshScrollbars() {
    setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
    }, 0);
}

export const FieldSelectorModal: FC<FieldSelectorModalProps> = ({
    isOpen,
    onClose,
    title,
    fields,
    setFieldSelected,
}) => {
    const [query, setQuery] = useState('');
    const listRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);

    const allGroups = useMemo(() => groupFieldsByHeader(fields), [fields]);
    const visibleGroups = useMemo(
        () =>
            allGroups
                .map((group) => ({ ...group, rows: group.rows.filter((field) => fieldMatchesQuery(field, query)) }))
                .filter((group) => group.rows.length > 0),
        [allGroups, query],
    );
    const selectedFields = allGroups.flatMap((group) => group.rows).filter(isCheckboxChecked);
    const hasDefaults = fields.some((field) => field.isDefault !== undefined);
    const isSearching = query.trim().length > 0;

    const setMany = (targets: FieldItem[], selected: boolean) => {
        targets
            .filter((field) => !shouldDisableCheckbox(field.displayState) && field.isChecked !== selected)
            .forEach((field) => setFieldSelected(field.name, selected));
        refreshScrollbars();
    };

    const handleToggleField = (fieldName: string, newIsSelected: boolean) => {
        setFieldSelected(fieldName, newIsSelected);
        refreshScrollbars();
    };

    const handleResetToDefaults = () => {
        fields
            .filter((field) => !shouldDisableCheckbox(field.displayState))
            .filter((field) => field.isChecked !== (field.isDefault ?? false))
            .forEach((field) => setFieldSelected(field.name, field.isDefault ?? false));
        refreshScrollbars();
    };

    const enabledCheckboxes = () =>
        Array.from(listRef.current?.querySelectorAll<HTMLInputElement>('input[type=checkbox]:not(:disabled)') ?? []);

    const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            enabledCheckboxes()[0]?.focus();
        } else if (event.key === 'Enter') {
            event.preventDefault();
            const firstMatch = visibleGroups
                .flatMap((group) => group.rows)
                .find((field) => !shouldDisableCheckbox(field.displayState));
            if (firstMatch !== undefined) {
                handleToggleField(firstMatch.name, !firstMatch.isChecked);
            }
        } else if (event.key === 'Escape' && query !== '') {
            // Clear the search first; a second Escape closes the dialog
            event.preventDefault();
            event.stopPropagation();
            setQuery('');
        }
    };

    const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
            return;
        }
        const boxes = enabledCheckboxes();
        const index = boxes.findIndex((box) => box === document.activeElement);
        if (index === -1) {
            return;
        }
        event.preventDefault();
        if (event.key === 'ArrowDown') {
            boxes[Math.min(index + 1, boxes.length - 1)].focus();
        } else if (index === 0) {
            searchRef.current?.focus();
        } else {
            boxes[index - 1].focus();
        }
    };

    return (
        <BaseDialog title={title} isOpen={isOpen} onClose={onClose} fullWidth={false}>
            <div className='min-w-[1000px]'></div>
            <div className='mt-2 flex flex-wrap items-center gap-4 px-2'>
                <label className='relative flex-1 min-w-64'>
                    <span className='sr-only'>Search fields</span>
                    <SearchIcon
                        className='pointer-events-none absolute left-2 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400'
                        aria-hidden='true'
                    />
                    <input
                        ref={searchRef}
                        type='search'
                        autoFocus
                        data-autofocus
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={handleSearchKeyDown}
                        placeholder={`Search ${fields.length} fields`}
                        className='w-full rounded-md border border-gray-300 py-1.5 pl-9 pr-2 text-sm focus:border-primary-500 focus:ring-primary-500'
                        data-testid='field-selector-search'
                    />
                </label>
                <div className='flex gap-4'>
                    <Button type='button' className={textLinkClass} onClick={() => setMany(fields, true)}>
                        Select all
                    </Button>
                    <Button type='button' className={textLinkClass} onClick={() => setMany(fields, false)}>
                        Select none
                    </Button>
                    {hasDefaults && (
                        <Button type='button' className={textLinkClass} onClick={handleResetToDefaults}>
                            Reset to defaults
                        </Button>
                    )}
                </div>
            </div>
            <SelectedFieldChips selectedFields={selectedFields} onRemove={(name) => handleToggleField(name, false)} />
            <div className='mt-2 max-h-[55vh] overflow-y-auto p-2' ref={listRef} onKeyDown={handleListKeyDown}>
                {visibleGroups.length === 0 && (
                    <p className='py-8 text-center text-sm text-gray-500'>No fields match “{query}”.</p>
                )}
                {visibleGroups.map((headerGroup) => {
                    const fullGroup = allGroups.find((group) => group.header === headerGroup.header);
                    const selectedInGroup = fullGroup?.rows.filter(isCheckboxChecked).length ?? 0;
                    return (
                        <div key={headerGroup.header} className='mb-6' data-testid='field-selector-group'>
                            <div className='mb-2 flex items-baseline gap-3'>
                                <h3 className='font-medium text-lg text-gray-700'>{headerGroup.header}</h3>
                                <span className='text-xs text-gray-500'>
                                    {selectedInGroup} of {fullGroup?.rows.length ?? 0} selected
                                </span>
                                <Button
                                    type='button'
                                    className='text-xs text-primary-600 hover:text-primary-900'
                                    onClick={() => setMany(headerGroup.rows, true)}
                                    aria-label={`Select all${isSearching ? ' matching' : ''} in ${headerGroup.header}`}
                                >
                                    {isSearching ? 'Select matching' : 'Select all'}
                                </Button>
                                <Button
                                    type='button'
                                    className='text-xs text-primary-600 hover:text-primary-900'
                                    onClick={() => setMany(headerGroup.rows, false)}
                                    aria-label={`Clear${isSearching ? ' matching' : ''} in ${headerGroup.header}`}
                                >
                                    Clear
                                </Button>
                            </div>
                            <div className='grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2'>
                                {headerGroup.rows.map((field) => (
                                    <FieldSelectorModalField
                                        key={field.name}
                                        field={field}
                                        handleToggleField={handleToggleField}
                                    />
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>
            <div className='mt-4 flex items-center justify-between px-2'>
                <p className='text-xs text-gray-500'>
                    Type to search · Enter toggles the first match · ↑/↓ move between fields · Space toggles · Esc
                    clears the search
                </p>
                <Button
                    type='button'
                    variant='primary'
                    className='-py-1'
                    onClick={onClose}
                    data-testid='field-selector-close-button'
                >
                    Close
                </Button>
            </div>
        </BaseDialog>
    );
};

type SelectedFieldChipsProps = {
    selectedFields: FieldItem[];
    onRemove: (fieldName: string) => void;
};

const SelectedFieldChips: FC<SelectedFieldChipsProps> = ({ selectedFields, onRemove }) => (
    <div className='mt-3 px-2' data-testid='field-selector-selected'>
        <div className='mb-1 text-sm font-medium text-gray-700'>Selected ({selectedFields.length})</div>
        <div className='flex max-h-20 flex-wrap gap-1 overflow-y-auto'>
            {selectedFields.length === 0 && <span className='text-xs text-gray-500'>Nothing selected</span>}
            {selectedFields.map((field) => {
                const label = field.displayName ?? field.name;
                const removable = !shouldDisableCheckbox(field.displayState);
                return (
                    <span
                        key={field.name}
                        className='inline-flex items-center gap-1 rounded-full bg-primary-50 px-2 py-0.5 text-xs text-primary-800'
                    >
                        {label}
                        {removable && (
                            <Button
                                type='button'
                                className='text-primary-500 hover:text-primary-900'
                                onClick={() => onRemove(field.name)}
                                aria-label={`Remove ${label}`}
                            >
                                ×
                            </Button>
                        )}
                    </span>
                );
            })}
        </div>
    </div>
);

type FieldSelectorModalFieldProps = {
    field: FieldItem;
    handleToggleField: (fieldName: string, newIsSelected: boolean) => void;
};

const FieldSelectorModalField: FC<FieldSelectorModalFieldProps> = ({ field, handleToggleField }) => {
    const tooltipId = useId();

    const disableCheckbox = shouldDisableCheckbox(field.displayState);
    const greyOutLabel = shouldGreyOutLabel(field.displayState);
    const alwaysChecked = isAlwaysChecked(field.displayState);
    const tooltip = getTooltip(field.displayState);

    return (
        <div className='flex items-center'>
            <input
                type='checkbox'
                id={`field-${field.name}`}
                className={`h-4 w-4 rounded-sm border-gray-300 text-primary-600 focus:ring-primary-600 ${
                    disableCheckbox ? 'opacity-60 cursor-not-allowed' : ''
                }`}
                checked={isCheckboxChecked(field)}
                onChange={() => handleToggleField(field.name, !field.isChecked)}
                disabled={disableCheckbox}
            />
            <label
                htmlFor={`field-${field.name}`}
                className={`ml-2 text-sm ${greyOutLabel ? 'text-gray-400' : 'text-gray-700'}`}
                data-tooltip-id={tooltipId}
            >
                {field.displayName ?? field.name}
                {alwaysChecked ? ' (always included)' : ''}
                {tooltip !== undefined && <CustomTooltip id={tooltipId} content={tooltip} />}
            </label>
        </div>
    );
};

function isCheckboxChecked(field: FieldItem) {
    if (field.displayState?.type === fieldItemDisplayStateType.disabled) {
        return false;
    }

    if (field.displayState?.type === fieldItemDisplayStateType.alwaysChecked) {
        return true;
    }

    return field.isChecked;
}

function shouldDisableCheckbox(displayState: FieldItemDisplayState | undefined) {
    return (
        displayState?.type === fieldItemDisplayStateType.alwaysChecked ||
        displayState?.type === fieldItemDisplayStateType.disabled
    );
}

function shouldGreyOutLabel(displayState: FieldItemDisplayState | undefined) {
    return displayState?.type === fieldItemDisplayStateType.greyedOut || shouldDisableCheckbox(displayState);
}

function isAlwaysChecked(displayState: FieldItemDisplayState | undefined) {
    return displayState?.type === fieldItemDisplayStateType.alwaysChecked;
}

function getTooltip(displayState: FieldItemDisplayState | undefined) {
    return displayState?.type === fieldItemDisplayStateType.greyedOut ||
        displayState?.type === fieldItemDisplayStateType.disabled
        ? displayState.tooltip
        : undefined;
}

export function isActiveForSelectedReferenceName(selectedReferenceNames: SegmentReferenceSelections, field: Metadata) {
    const matchesReference =
        field.onlyForReference === undefined ||
        Object.values(selectedReferenceNames).some((value) => value === field.onlyForReference);

    return matchesReference;
}

export function getDisplayState(
    field: Metadata,
    referenceGenomesInfo: ReferenceGenomesInfo,
    selectedReferenceNames?: SegmentReferenceSelections,
    referenceIdentifierField?: string,
    greyOutIfStillRequiresReferenceSelection = true,
): FieldItemDisplayState | undefined {
    if (field.name === ACCESSION_VERSION_FIELD) {
        return { type: fieldItemDisplayStateType.alwaysChecked };
    }
    if (selectedReferenceNames === undefined) {
        return undefined;
    }

    if (
        field.onlyForReference !== undefined &&
        !segmentReferenceSelected(field.relatesToSegment!, referenceGenomesInfo, selectedReferenceNames)
    ) {
        if (greyOutIfStillRequiresReferenceSelection) {
            return {
                type: fieldItemDisplayStateType.greyedOut,
                tooltip: `This is only visible when the ${referenceIdentifierField ?? 'referenceIdentifierField'} ${field.onlyForReference} is selected.`,
            };
        } else {
            return undefined;
        }
    }

    if (!isActiveForSelectedReferenceName(selectedReferenceNames, field)) {
        return {
            type: fieldItemDisplayStateType.disabled,
            tooltip: `This is only visible when the ${referenceIdentifierField ?? 'referenceIdentifierField'} ${field.onlyForReference} is selected.`,
        };
    }

    return undefined;
}
