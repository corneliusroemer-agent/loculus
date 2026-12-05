export const MAX_PASTED_ACCESSIONS = 10_000;

export type ParsedAccessionList = {
    accessions: string[];
    duplicatesRemoved: number;
    truncatedFrom?: number;
};

/**
 * Turns pasted text into a list of accessions: splits on whitespace, commas and semicolons,
 * drops quotes and versions (`.1`), removes duplicates (keeping first-seen order) and caps the list.
 */
export const parseAccessionList = (text: string, max: number = MAX_PASTED_ACCESSIONS): ParsedAccessionList => {
    const seen = new Set<string>();
    let total = 0;
    for (const token of text.split(/[\s,;]+/)) {
        const accession = token.replace(/^["']+|["']+$/g, '').split('.')[0];
        if (accession === '') continue;
        total++;
        seen.add(accession);
    }
    const unique = [...seen];
    return {
        accessions: unique.slice(0, max),
        duplicatesRemoved: total - unique.length,
        truncatedFrom: unique.length > max ? unique.length : undefined,
    };
};

export type AccessionMatchReport = {
    requested: number;
    found: number;
    notFound: string[];
};

export const buildAccessionMatchReport = (requested: string[], foundAccessions: string[]): AccessionMatchReport => {
    const found = new Set(foundAccessions);
    const notFound = requested.filter((accession) => !found.has(accession));
    return { requested: requested.length, found: requested.length - notFound.length, notFound };
};

export const formatAccessionMatchReport = (report: AccessionMatchReport, maxListed = 10): string => {
    const head = `${report.found.toLocaleString('en-US')} of ${report.requested.toLocaleString('en-US')} accessions found`;
    if (report.notFound.length === 0) return head;
    const listed = report.notFound.slice(0, maxListed).join(', ');
    const more = report.notFound.length > maxListed ? ` and ${report.notFound.length - maxListed} more` : '';
    return `${head}; ${report.notFound.length.toLocaleString('en-US')} not found: ${listed}${more}`;
};
