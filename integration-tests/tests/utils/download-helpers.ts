import type { Download } from '@playwright/test';
import fs from 'fs';
import { gunzipSync } from 'zlib';

/** Reads a downloaded text file, gunzipping it if its suggested name ends in `.gz`. */
export async function readDownloadText(download: Download): Promise<string> {
    const buffer = fs.readFileSync(await download.path());
    return download.suggestedFilename().endsWith('.gz')
        ? gunzipSync(buffer).toString('utf8')
        : buffer.toString('utf8');
}

/** Parses FASTA into `{ header: sequence }`, joining wrapped sequence lines. */
export function parseFasta(text: string): Record<string, string> {
    const records: Record<string, string> = {};
    let header: string | undefined;
    for (const line of text.split('\n')) {
        if (line.startsWith('>')) {
            header = line.slice(1).trim();
            if (header in records) {
                throw new Error(`Duplicate FASTA header: ${header}`);
            }
            records[header] = '';
        } else if (header !== undefined) {
            records[header] += line.trim();
        }
    }
    return records;
}

/**
 * Parses a TSV with a header row into one object per row. Throws if a row has a different
 * number of cells than the header, which is how an unescaped tab or newline shows up.
 */
export function parseTsv(text: string): Record<string, string>[] {
    const [header, ...rows] = text
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0)
        .map((line) => line.split('\t'));
    return rows.map((row, i) => {
        if (row.length !== header.length) {
            throw new Error(
                `TSV row ${i + 1} has ${row.length} cells, header has ${header.length}`,
            );
        }
        return Object.fromEntries(header.map((column, j) => [column, row[j]]));
    });
}
