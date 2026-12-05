/**
 * Edge-case ("nasty") submission data. Each row is one class of input that broke submission,
 * processing or display before; the bug numbers name the past bugs a row stands for.
 *
 * `NASTY_EBOLA_BATCH` is submitted as a single bulk upload (CRLF line endings throughout) and
 * released, so every value goes through upload, preprocessing, SILO and LAPIS.
 * `MALFORMED_UPLOADS` are uploads that must be rejected with a specific message: each costs one
 * upload, with no processing or release.
 */
import { EBOLA_SUDAN_FULL_SEQUENCE, EBOLA_SUDAN_SHORT_SEQUENCE } from './test-data';

export const NASTY_METADATA_COLUMNS = [
    'submissionId',
    'geoLocCountry',
    'sampleCollectionDate',
    'authorAffiliations',
    'authors',
    'geoLocLatitude',
] as const;

type Column = (typeof NASTY_METADATA_COLUMNS)[number];

export type NastyEntry = {
    /** Suffix of the submissionId; the test prefixes a run-unique id. */
    id: string;
    bugClass: string;
    bugs: string[];
    metadata: Partial<Record<Column, string>>;
    sequence?: string;
    /** Valid entries are released and their LAPIS values compared with `released`. */
    expected:
        | { valid: true; released: Record<string, string | number | null> }
        | {
              /** Each error message the entry gets, in any order. */
              processingErrors: RegExp[];
          };
    /**
     * Set when the expected errors record current behaviour that is a bug: the test then fails
     * once the bug is fixed, and the entry should move to the behaviour described here.
     */
    knownIssue?: string;
};

const BASE: Partial<Record<Column, string>> = {
    geoLocCountry: 'France',
    sampleCollectionDate: '2021-05-12',
    authorAffiliations: 'Nasty Data Institute',
};

export function reverseComplement(sequence: string): string {
    const complement: Record<string, string> = { A: 'T', T: 'A', C: 'G', G: 'C', N: 'N' };
    return [...sequence.toUpperCase()]
        .reverse()
        .map((base) => complement[base] ?? 'N')
        .join('');
}

export const NASTY_EBOLA_BATCH: NastyEntry[] = [
    {
        id: 'float-nan',
        bugClass: 'non-finite float',
        bugs: ['loculus#4345'],
        metadata: { geoLocLatitude: 'NaN' },
        expected: { valid: true, released: { geoLocLatitude: null } },
    },
    {
        id: 'float-infinity',
        bugClass: 'non-finite float',
        bugs: ['loculus#4359'],
        metadata: { geoLocLatitude: 'Infinity' },
        expected: { processingErrors: [/Invalid float value: Infinity for field geoLocLatitude/] },
    },
    {
        id: 'float-overflow',
        bugClass: 'non-finite float',
        bugs: ['loculus#4359'],
        metadata: { geoLocLatitude: '1e400' },
        expected: { processingErrors: [/Invalid float value: 1e400 for field geoLocLatitude/] },
    },
    {
        id: 'float-padded',
        bugClass: 'padded values',
        bugs: ['loculus#7820'],
        metadata: { geoLocLatitude: ' -34.603722 ' },
        expected: { valid: true, released: { geoLocLatitude: -34.603722 } },
    },
    {
        id: 'date-padded',
        bugClass: 'padded values',
        bugs: ['loculus#7820', 'loculus#7823'],
        metadata: { sampleCollectionDate: ' 2021-05-12 ' },
        expected: { valid: true, released: { sampleCollectionDate: '2021-05-12' } },
    },
    {
        id: 'date-year-month',
        bugClass: 'partial date',
        bugs: ['pathoplexus#533', 'pathoplexus#536'],
        metadata: { sampleCollectionDate: '2022-05' },
        expected: {
            valid: true,
            released: {
                sampleCollectionDate: '2022-05',
                sampleCollectionDateRangeLower: '2022-05-01',
                sampleCollectionDateRangeUpper: '2022-05-31',
            },
        },
    },
    {
        id: 'date-year',
        bugClass: 'partial date',
        bugs: ['pathoplexus#533', 'pathoplexus#536', 'loculus#4477'],
        metadata: { sampleCollectionDate: '2022' },
        expected: {
            valid: true,
            released: {
                sampleCollectionDate: '2022',
                sampleCollectionDateRangeLower: '2022-01-01',
                sampleCollectionDateRangeUpper: '2022-12-31',
            },
        },
    },
    {
        id: 'date-invalid',
        bugClass: 'invalid value in a required field',
        bugs: ['loculus#7390'],
        metadata: { sampleCollectionDate: '12/05/2021' },
        expected: {
            processingErrors: [
                /sampleCollectionDate: Date 12\/05\/2021 could not be parsed/,
                /sampleCollectionDateRangeLower: Date 12\/05\/2021 could not be parsed/,
                /sampleCollectionDateRangeUpper: Date 12\/05\/2021 could not be parsed/,
            ],
        },
        knownIssue:
            'One unparseable date is reported three times, once for the field and once for each derived range bound; one error is expected.',
    },
    {
        id: 'authors-latin1',
        bugClass: 'non-ASCII author names',
        bugs: ['loculus#4552', 'loculus#4678', 'loculus#5546'],
        metadata: { authors: "Müller, Zoë; O'Brien, Seán; Dvořák, Antonín; Smith, J. III" },
        expected: {
            valid: true,
            released: { authors: "Müller, Zoë; O'Brien, Seán; Dvořák, Antonín; Smith, J. III" },
        },
    },
    {
        id: 'authors-combining',
        bugClass: 'non-ASCII author names',
        bugs: ['loculus#4552'],
        // The same names as above, decomposed (NFD): "e" + U+0301 etc., as macOS file names produce.
        metadata: { authors: 'Müller, Zoë; García, José' },
        expected: { processingErrors: [/Invalid name\(s\): 'Müller, Zoë'; 'García, José'/] },
        knownIssue:
            'Decomposed (NFD) accents are rejected as invalid names, and the error shows names that look identical to valid ones; NFC normalisation before validation would accept them.',
    },
    {
        id: 'authors-vietnamese',
        bugClass: 'non-ASCII author names',
        bugs: ['loculus#4552'],
        metadata: { authors: 'Nguyễn, Thị Minh' },
        expected: {
            processingErrors: [
                /Unsupported non-Latin character encountered: ị \(U\+1ECB\)/,
                /Unsupported non-Latin character encountered: ễ \(U\+1EC5\)/,
            ],
        },
        knownIssue:
            'Letters from the Latin Extended Additional block (Vietnamese) are rejected as non-Latin.',
    },
    {
        id: 'affiliation-quotes',
        bugClass: 'TSV quoting',
        bugs: ['loculus#5286', 'loculus#5292'],
        metadata: { authorAffiliations: 'Lab "Alpha", Institut für Virologie, Zürich' },
        expected: {
            valid: true,
            released: { authorAffiliations: 'Lab "Alpha", Institut für Virologie, Zürich' },
        },
    },
    {
        id: 'minus-strand',
        bugClass: 'minus-strand sequence',
        bugs: ['loculus#4698'],
        metadata: {},
        sequence: reverseComplement(EBOLA_SUDAN_FULL_SEQUENCE),
        expected: { valid: true, released: {} },
    },
];

export function nastyBatchFiles(prefix: string) {
    const rows = NASTY_EBOLA_BATCH.map((entry) => {
        const values = { ...BASE, ...entry.metadata, submissionId: `${prefix}-${entry.id}` };
        return NASTY_METADATA_COLUMNS.map((column) => values[column] ?? '').join('\t');
    });
    const metadata = [NASTY_METADATA_COLUMNS.join('\t'), ...rows].join('\r\n') + '\r\n';
    const sequences =
        NASTY_EBOLA_BATCH.map(
            (entry) => `>${prefix}-${entry.id}\r\n${entry.sequence ?? EBOLA_SUDAN_SHORT_SEQUENCE}`,
        ).join('\r\n') + '\r\n';
    return { metadata, sequences };
}

export type MalformedUpload = {
    name: string;
    bugClass: string;
    bugs: string[];
    organism: string;
    /** Called with a run-unique id prefix. */
    files: (prefix: string) => { metadata: string | Buffer; sequences: string | Buffer };
    /** Text the submit page must show; it must never be a 5xx or an unexpected-message error. */
    error: RegExp;
};

const tsv = (rows: string[][]) => rows.map((row) => row.join('\t')).join('\n');
const header = ['submissionId', 'geoLocCountry', 'sampleCollectionDate', 'authorAffiliations'];
const row = (id: string) => [id, 'France', '2021-05-12', 'Nasty Data Institute'];

export const MALFORMED_UPLOADS: MalformedUpload[] = [
    {
        name: 'binary bytes as sequence file',
        bugClass: 'binary file',
        bugs: ['loculus#7819'],
        organism: 'ebola-sudan',
        files: (prefix) => ({
            metadata: tsv([header, row(`${prefix}-a`)]),
            // A zip (docx) local file header followed by bytes that are not text.
            sequences: Buffer.from([
                0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00, 0x08, 0x00, 0x00, 0x00, 0x21, 0x00,
                0xff, 0xfe, 0x00, 0x00, 0x9c, 0x8a, 0x01, 0x02,
            ]),
        }),
        error: /fasta|sequence|invalid/i,
    },
    {
        name: 'duplicate submissionId containing comma and brackets',
        bugClass: 'duplicate ids',
        bugs: ['loculus#7309'],
        organism: 'ebola-sudan',
        files: (prefix) => ({
            metadata: tsv([header, row(`${prefix}-a,(b)`), row(`${prefix}-a,(b)`)]),
            sequences: `>${prefix}-a,(b)\n${EBOLA_SUDAN_SHORT_SEQUENCE}\n`,
        }),
        error: /a,\(b\)/,
    },
    {
        name: 'metadata row without a sequence',
        bugClass: 'id mismatch',
        bugs: ['loculus#5653'],
        organism: 'ebola-sudan',
        files: (prefix) => ({
            metadata: tsv([header, row(`${prefix}-with`), row(`${prefix}-without`)]),
            sequences: `>${prefix}-with\n${EBOLA_SUDAN_SHORT_SEQUENCE}\n`,
        }),
        error: /without/,
    },
    {
        name: 'row with fewer columns than the header',
        bugClass: 'malformed TSV',
        bugs: ['loculus#5286', 'loculus#5292'],
        organism: 'ebola-sudan',
        files: (prefix) => ({
            metadata: `${header.join('\t')}\n${prefix}-a France 2021-05-12\tNasty Data Institute\n`,
            sequences: `>${prefix}-a\n${EBOLA_SUDAN_SHORT_SEQUENCE}\n`,
        }),
        error: /line|row|column|record/i,
    },
    {
        name: 'multi-segment entry with an empty segment',
        bugClass: 'multi-segment',
        bugs: ['loculus#4310'],
        organism: 'cchf',
        files: (prefix) => ({
            metadata: tsv([
                [...header, 'fastaIds'],
                [...row(`${prefix}-a`), `${prefix}-a_L ${prefix}-a_M`],
            ]),
            sequences: `>${prefix}-a_L\n\n>${prefix}-a_M\nACGTACGTACGT\n`,
        }),
        error: /empty|-a_L/,
    },
];
