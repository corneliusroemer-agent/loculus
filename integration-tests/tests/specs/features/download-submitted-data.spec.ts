import { Download, Page, expect } from '@playwright/test';
import { test } from '../../fixtures/group.fixture';
import { SearchPage } from '../../pages/search.page';
import { ReviewPage } from '../../pages/review.page';
import { RevisionPage } from '../../pages/revision.page';
import {
    BulkEntry,
    BulkSubmissionPage,
    SingleSequenceSubmissionPage,
} from '../../pages/submission.page';
import {
    createFastaContent,
    createRevisionMetadataTsv,
    createTestMetadata,
    createTestSequenceData,
    EBOLA_SUDAN_SHORT_SEQUENCE,
} from '../../test-helpers/test-data';
import { waitForUrlReportingAlerts } from '../../utils/navigation-helpers';
import fs from 'fs';
import { execSync } from 'child_process';
import path from 'path';
import os from 'os';

const TEST_ORGANISM = 'ebola-sudan';
const SEARCH_INDEXING_TIMEOUT = 60000;

type SubmittedDataZip = {
    metadata: Record<string, string>[];
    sequences: Record<string, string>;
};

async function readSubmittedDataZip(download: Download): Promise<SubmittedDataZip> {
    const downloadPath = await download.path();
    const fileBuffer = fs.readFileSync(downloadPath);
    // ZIP magic number (PK = 0x50 0x4B)
    expect([fileBuffer[0], fileBuffer[1]]).toEqual([0x50, 0x4b]);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'download-test-'));
    try {
        execSync(`unzip -o "${downloadPath}" -d "${tmpDir}"`);
        const [header, ...rows] = fs
            .readFileSync(path.join(tmpDir, 'metadata.tsv'), 'utf8')
            .split('\n')
            .filter((line) => line.trim().length > 0)
            .map((line) => line.split('\t'));
        const metadata = rows.map((row) =>
            Object.fromEntries(header.map((column, i) => [column, row[i]])),
        );

        const sequences: Record<string, string> = {};
        let currentId: string | undefined;
        const fastaLines = fs
            .readFileSync(path.join(tmpDir, 'sequences.fasta'), 'utf8')
            .split('\n');
        for (const line of fastaLines) {
            if (line.startsWith('>')) {
                currentId = line.slice(1).trim();
                sequences[currentId] = '';
            } else if (currentId !== undefined) {
                sequences[currentId] += line.trim();
            }
        }
        return { metadata, sequences };
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

async function downloadSubmittedData(page: Page) {
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Download originally submitted data/ }).click();
    return readSubmittedDataZip(await downloadPromise);
}

/** The metadata rows and sequences the submitter uploaded, as the download should show them. */
function expectedDownload(entries: BulkEntry[], accessionById: Record<string, string>) {
    return {
        metadata: entries.map((entry) =>
            expect.objectContaining({
                id: entry.submissionId,
                accession: accessionById[entry.submissionId],
                geoLocCountry: entry.collectionCountry,
                sampleCollectionDate: entry.collectionDate,
                authorAffiliations: entry.authorAffiliations,
            }),
        ),
        sequences: Object.fromEntries(entries.map((entry) => [entry.submissionId, entry.sequence])),
    };
}

test.describe('Download Submitted Data', () => {
    test('can download submitted data for all sequences and for a selection', async ({
        page,
        groupId,
    }) => {
        test.setTimeout(200_000);

        const timestamp = Date.now();
        // Distinct values per entry, so a download that mixes up rows or sequences fails.
        // The affiliations carry non-ASCII text and a comma, which must survive the round trip.
        const entries: BulkEntry[] = [
            {
                submissionId: `download-test-${timestamp}-0`,
                collectionCountry: 'Switzerland',
                collectionDate: '2021-01-15',
                authorAffiliations: 'Université de Genève, Genève',
                sequence: EBOLA_SUDAN_SHORT_SEQUENCE,
            },
            {
                submissionId: `download-test-${timestamp}-1`,
                collectionCountry: 'Uganda',
                collectionDate: '2021-02-16',
                authorAffiliations: 'Uganda Virus Research Institute, Entebbe',
                sequence: EBOLA_SUDAN_SHORT_SEQUENCE + 'GGG',
            },
            {
                submissionId: `download-test-${timestamp}-2`,
                collectionCountry: 'Germany',
                collectionDate: '2021-03-17',
                authorAffiliations: 'Bernhard-Nocht-Institut für Tropenmedizin, Hamburg',
                sequence: EBOLA_SUDAN_SHORT_SEQUENCE + 'AAAAAA',
            },
        ];

        const reviewPage = await new BulkSubmissionPage(page).submitEntries(groupId, entries);
        await reviewPage.waitForZeroProcessing();
        await reviewPage.releaseValidSequences();

        const searchPage = new SearchPage(page);
        await searchPage.goToReleasedSequences(TEST_ORGANISM, groupId);
        const accessionVersions = await searchPage.waitForSequencesInSearch(
            entries.length,
            SEARCH_INDEXING_TIMEOUT,
        );

        const all = await downloadSubmittedData(page);
        const accessionById = Object.fromEntries(
            all.metadata.map((row) => [row.id, row.accession]),
        );
        expect(all).toEqual(expectedDownload(entries, accessionById));
        // The released page lists the same accessions as the download.
        expect(accessionVersions.map((av) => av.accession).sort()).toEqual(
            Object.values(accessionById).sort(),
        );

        // Select two rows: the download must contain exactly those two entries.
        const rows = searchPage.getSequenceRows();
        for (let i = 0; i < 2; i++) {
            await rows.nth(i).locator('td').first().click();
        }
        await expect(
            page.getByRole('button', { name: /Download originally submitted data \(2 selected\)/ }),
        ).toBeVisible();

        const selectedAccessions = accessionVersions.slice(0, 2).map((av) => av.accession);
        const selectedEntries = entries.filter((entry) =>
            selectedAccessions.includes(accessionById[entry.submissionId]),
        );
        expect(selectedEntries).toHaveLength(2);

        const selected = await downloadSubmittedData(page);
        expect(selected).toEqual(expectedDownload(selectedEntries, accessionById));
    });

    test('downloads the selected released version even if an unreleased revision exists', async ({
        page,
        groupId,
    }) => {
        test.setTimeout(200_000);

        const submissionPage = new SingleSequenceSubmissionPage(page);
        const submissionId = `released-version-download-${Date.now()}`;
        await submissionPage.completeSubmission(
            createTestMetadata({ submissionId }),
            createTestSequenceData(),
        );

        const reviewPage = new ReviewPage(page);
        await reviewPage.goto(groupId);
        await reviewPage.waitForZeroProcessing();
        await reviewPage.releaseValidSequences();

        const searchPage = new SearchPage(page);
        await searchPage.goToReleasedSequences(TEST_ORGANISM, groupId);
        const [released] = await searchPage.waitForSequencesInSearch(1, SEARCH_INDEXING_TIMEOUT);
        expect(released.version).toBe(1);

        // Revise the sequence so that version 2 exists, but do not release it.
        const revisionSubmissionId = `unreleased-revision-${Date.now()}`;
        const revisionPage = new RevisionPage(page);
        await revisionPage.goto(TEST_ORGANISM, groupId);
        await revisionPage.uploadMetadataFile(
            'revision_metadata.tsv',
            createRevisionMetadataTsv([released], revisionSubmissionId),
        );
        await revisionPage.uploadSequenceFile(
            'revised_sequences.fasta',
            createFastaContent([
                {
                    id: `${revisionSubmissionId}-0`,
                    sequence: EBOLA_SUDAN_SHORT_SEQUENCE + 'GGGGGG',
                },
            ]),
        );
        await revisionPage.acceptTerms();
        await revisionPage.clickSubmit();
        await waitForUrlReportingAlerts(page, '**/review', { timeout: 15_000 });
        await reviewPage.waitForZeroProcessing();

        // Version 1 is still the latest released version and is shown on the released page.
        await searchPage.goToReleasedSequences(TEST_ORGANISM, groupId);
        await searchPage.waitForAccessionVersionInSearch(released.accession, 1);

        await searchPage.getSequenceRows().first().locator('td').first().click();
        await expect(
            page.getByRole('button', { name: /Download originally submitted data \(1 selected\)/ }),
        ).toBeVisible();

        // Version 1's metadata and sequence, not the unreleased revision's.
        expect(await downloadSubmittedData(page)).toEqual({
            metadata: [
                expect.objectContaining({
                    id: submissionId,
                    accession: released.accession,
                    geoLocCountry: 'Switzerland',
                    authorAffiliations: 'Test Institute',
                }),
            ],
            sequences: { [submissionId]: EBOLA_SUDAN_SHORT_SEQUENCE },
        });
    });
});
