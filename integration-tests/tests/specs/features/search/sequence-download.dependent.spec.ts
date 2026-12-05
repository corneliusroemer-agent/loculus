import { expect, Download, Page } from '@playwright/test';
import { test } from '../../../fixtures/console-warnings.fixture';
import { SearchPage } from '../../../pages/search.page';
import { parseFasta, readDownloadText } from '../../../utils/download-helpers';

interface PerformDownloadOptions {
    selectRawNucleotide?: boolean;
}

const ACCESSION_VERSION = /^LOC_[A-Z0-9]+\.\d+$/;
const NUCLEOTIDES = /^[ACGTNRYKMSWBDHV-]+$/i;

async function performSequenceDownload(
    page: Page,
    options: PerformDownloadOptions = {},
): Promise<Download> {
    const { selectRawNucleotide = false } = options;

    await page.getByRole('button', { name: 'Download' }).click();

    if (selectRawNucleotide) {
        await page.getByLabel('Nucleotide sequences', { exact: true }).check();
    } else {
        await page.getByLabel('Reference-aligned nucleotide sequences').check();
    }

    await page.getByLabel(/I agree/).check();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('start-download').click();

    return downloadPromise;
}

/** Every record is headed by an accession version and holds a non-empty nucleotide sequence. */
async function readFastaDownload(download: Download) {
    expect(download.suggestedFilename()).toContain('fasta');
    const records = parseFasta(await readDownloadText(download));
    expect(Object.keys(records).length).toBeGreaterThan(0);
    for (const [header, sequence] of Object.entries(records)) {
        expect(header).toMatch(ACCESSION_VERSION);
        expect(sequence).toMatch(NUCLEOTIDES);
    }
    return records;
}

test.describe('Search sequence download functionality', () => {
    test('should download aligned sequences when agreeing to terms', async ({
        page,
        browserName,
    }) => {
        test.skip(browserName === 'webkit', 'Download tests are skipped on WebKit');

        const searchPage = new SearchPage(page);
        await searchPage.ebolaSudan();

        const records = await readFastaDownload(await performSequenceDownload(page));
        // Aligned to one reference, so every record has the reference's length.
        const lengths = new Set(Object.values(records).map((sequence) => sequence.length));
        expect(lengths.size).toBe(1);
    });

    test('should download raw nucleotide sequences when selected', async ({
        page,
        browserName,
    }) => {
        test.skip(browserName === 'webkit', 'Download tests are skipped on WebKit');

        const searchPage = new SearchPage(page);
        await searchPage.ebolaSudan();

        const records = await readFastaDownload(
            await performSequenceDownload(page, { selectRawNucleotide: true }),
        );
        // Unaligned sequences carry no alignment gaps.
        for (const sequence of Object.values(records)) {
            expect(sequence).not.toContain('-');
        }
    });

    test('should download sequences with custom filters applied', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'Download tests are skipped on WebKit');

        const searchPage = new SearchPage(page);
        await searchPage.ebolaSudan();

        // Narrowed to the readonly setup's French entry, so the result set stays fixed while
        // other tests release sequences.
        await searchPage.select('Collection country', 'France');
        await searchPage.enableSearchFields('Author affiliations');
        await searchPage.fill('Author affiliations', 'Patho Institute, Paris');
        const shown = await searchPage.waitForSequencesInSearch(1);

        // The download holds exactly the filtered rows.
        const records = await readFastaDownload(await performSequenceDownload(page));
        expect(Object.keys(records).sort()).toEqual(shown.map((av) => av.accessionVersion).sort());
    });
});
