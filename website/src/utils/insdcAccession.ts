import type { Metadata } from '../types/config.ts';

const INSDC_FIELD = /^insdcAccession(Base|Full)(_.+)?$/;

export type InsdcLookup = {
    field: string;
    value: string;
};

/**
 * Splits `AB185914.2` into base `AB185914` and version `2`. Returns undefined for input that cannot be
 * an INSDC sequence accession (letters, an optional underscore as in RefSeq `NC_`, then digits).
 */
export function parseInsdcAccession(input: string): { base: string; full: string | undefined } | undefined {
    const match = /^([A-Z]{1,6}_?\d{5,})(?:\.(\d+))?$/.exec(input.trim().toUpperCase());
    if (match === null) {
        return undefined;
    }
    const base = match[1];
    const version = match.at(2);
    return { base, full: version === undefined ? undefined : `${base}.${version}` };
}

/**
 * The LAPIS filters that find an entry by its INSDC accession: the versioned fields when the input
 * has a version, else the base fields. Segmented organisms have one field per segment (`insdcAccessionBase_L`).
 */
export function insdcLookups(input: string, metadata: Metadata[], useBase = false): InsdcLookup[] {
    const parsed = parseInsdcAccession(input);
    if (parsed === undefined) {
        return [];
    }
    const kind = parsed.full !== undefined && !useBase ? 'Full' : 'Base';
    const value = kind === 'Full' ? parsed.full! : parsed.base;
    return metadata
        .filter((field) => INSDC_FIELD.exec(field.name)?.[1] === kind)
        .map((field) => ({ field: field.name, value }));
}
