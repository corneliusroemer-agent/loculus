import { expect, type Page } from '@playwright/test';
import { test } from '../../fixtures/group.fixture';
import { allowConsoleError } from '../../fixtures/console-warnings.fixture';
import { BulkSubmissionPage } from '../../pages/submission.page';
import { ReviewPage } from '../../pages/review.page';
import { RevisionPage } from '../../pages/revision.page';
import { clickThroughConfirmationWizard } from '../../utils/confirmation-wizard-helpers';
import { waitForUrlReportingAlerts } from '../../utils/navigation-helpers';
import {
    MALFORMED_UPLOADS,
    NASTY_EBOLA_BATCH,
    nastyBatchFiles,
} from '../../test-helpers/nasty-data';
import { EBOLA_SUDAN_SHORT_SEQUENCE } from '../../test-helpers/test-data';

const ORGANISM = 'ebola-sudan';

function lapisUrl(organism: string): string {
    const base = new URL(process.env.PLAYWRIGHT_TEST_BASE_URL ?? 'http://localhost:3000');
    if (base.hostname === 'localhost' || base.hostname === '127.0.0.1') {
        return `http://localhost:8080/${organism}`;
    }
    return `${base.protocol}//lapis-${base.hostname}/${organism}`;
}

async function setFiles(page: Page, metadata: string | Buffer, sequences: string | Buffer) {
    await page.getByTestId('metadata_file').setInputFiles({
        name: 'metadata.tsv',
        mimeType: 'text/plain',
        buffer: Buffer.from(metadata),
    });
    await page.getByTestId('sequence_file').setInputFiles({
        name: 'sequences.fasta',
        mimeType: 'text/plain',
        buffer: Buffer.from(sequences),
    });
}

/** Rejections must name the problem: never a 5xx, never the catch-all message. */
async function expectRejection(page: Page, error: RegExp) {
    const alert = page.getByRole('alert').filter({ hasText: error });
    await expect(alert.first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Received unexpected message from backend/)).toHaveCount(0);
    await expect(page.getByText(/Internal Server Error|status code 5\d\d/i)).toHaveCount(0);
    expect(page.url()).not.toMatch(/\/review$/);
}

test.describe('Nasty metadata', () => {
    test('edge-case batch is processed, released and round-trips to LAPIS', async ({
        page,
        groupId,
    }) => {
        test.setTimeout(240_000);
        const prefix = `nasty-${Date.now()}`;
        const { metadata, sequences } = nastyBatchFiles(prefix);

        await page.goto(`/${ORGANISM}/submission/${groupId}/submit`);
        await setFiles(page, metadata, sequences);
        await page.getByTestId('discard_metadata_file').waitFor();
        await page.getByTestId('discard_sequence_file').waitFor();
        const submissionPage = new BulkSubmissionPage(page);
        await submissionPage.acceptTerms();
        const reviewPage = await submissionPage.submitSequence();
        await reviewPage.waitForZeroProcessing(120_000);

        for (const entry of NASTY_EBOLA_BATCH) {
            const card = page.getByTestId(`review-card-${prefix}-${entry.id}`);
            await expect(card, entry.id).toBeVisible();
            const errors = (await card.getByTestId('processing-error').allTextContents()).map(
                (text) => text.replace(/\s+/g, ' ').trim().normalize('NFC'),
            );
            const description = `${entry.id}: ${JSON.stringify(errors)}`;
            if ('processingErrors' in entry.expected) {
                if (entry.knownIssue !== undefined) {
                    test.info().annotations.push({
                        type: 'known-issue',
                        description: `${entry.id}: ${entry.knownIssue}`,
                    });
                }
                // A bad value gets exactly its own errors, e.g. not also "is required".
                expect
                    .soft(errors, description)
                    .toHaveLength(entry.expected.processingErrors.length);
                for (const pattern of entry.expected.processingErrors) {
                    expect
                        .soft(
                            errors.some((error) => pattern.test(error)),
                            `${description} ~ ${pattern}`,
                        )
                        .toBe(true);
                }
            } else {
                expect.soft(errors, description).toEqual([]);
            }
        }

        const valid = NASTY_EBOLA_BATCH.filter((entry) => 'valid' in entry.expected);
        await reviewPage.releaseValidSequences();

        let released: Record<string, unknown>[] = [];
        await expect
            .poll(
                async () => {
                    const response = await page.request.get(
                        `${lapisUrl(ORGANISM)}/sample/details`,
                        { params: { 'submissionId.regex': `^${prefix}-` } },
                    );
                    released = ((await response.json()) as { data: Record<string, unknown>[] })
                        .data;
                    return released.length;
                },
                { timeout: 90_000, message: 'released nasty entries in LAPIS' },
            )
            .toBe(valid.length);

        for (const entry of valid) {
            if (!('valid' in entry.expected)) continue;
            const record = released.find((r) => r.submissionId === `${prefix}-${entry.id}`);
            expect(record, entry.id).toBeDefined();
            for (const [field, value] of Object.entries(entry.expected.released)) {
                expect.soft(record?.[field], `${entry.id}.${field}`).toEqual(value);
            }
        }

        await test.step('revision file listing one accession twice is rejected', async () => {
            allowConsoleError(test, 'responded with a status of 422');
            allowConsoleError(test, 'Received error from backend');
            const accession = released[0].accession as string;
            const revisionPage = new RevisionPage(page);
            await revisionPage.goto(ORGANISM, groupId);
            await revisionPage.uploadMetadataFile(
                'revision.tsv',
                [
                    'accession\tsubmissionId\tgeoLocCountry\tsampleCollectionDate\tauthorAffiliations',
                    `${accession}\t${prefix}-rev-1\tFrance\t2021-05-12\tNasty Data Institute`,
                    `${accession}\t${prefix}-rev-2\tFrance\t2021-05-12\tNasty Data Institute`,
                ].join('\n'),
            );
            await revisionPage.uploadSequenceFile(
                'revision.fasta',
                `>${prefix}-rev-1\n${EBOLA_SUDAN_SHORT_SEQUENCE}\n>${prefix}-rev-2\n${EBOLA_SUDAN_SHORT_SEQUENCE}\n`,
            );
            await revisionPage.acceptTerms();
            await revisionPage.clickSubmit();
            if (await page.getByRole('dialog', { name: 'Confirm submission' }).isVisible()) {
                await clickThroughConfirmationWizard(page);
            }
            await expectRejection(
                page,
                new RegExp(
                    `${accession}.*(duplicate|twice|more than once)|(duplicate|twice|more than once).*${accession}`,
                    'i',
                ),
            );
        });
    });

    for (const upload of MALFORMED_UPLOADS) {
        test(`rejects ${upload.name}`, async ({ page, groupId }) => {
            allowConsoleError(test, 'responded with a status of 4');
            allowConsoleError(test, 'Received error from backend');
            const prefix = `bad-${Date.now()}`;
            const { metadata, sequences } = upload.files(prefix);
            await page.goto(`/${upload.organism}/submission/${groupId}/submit`);
            await setFiles(page, metadata, sequences);
            const submissionPage = new BulkSubmissionPage(page);
            await submissionPage.acceptTerms();
            await submissionPage.clickSubmit();
            const wizard = page.getByRole('dialog', { name: 'Confirm submission' });
            await expect(wizard.or(page.getByRole('alert')).first()).toBeVisible();
            if (await wizard.isVisible()) {
                await clickThroughConfirmationWizard(page);
            }
            await expectRejection(page, upload.error);
        });
    }

    test('single-entry form accepts a CRLF FASTA file', async ({ page, groupId }) => {
        void groupId;
        test.setTimeout(120_000);
        await page.goto(`/${ORGANISM}/submission/${groupId}/submit`);
        await page
            .getByRole('link', { name: 'Submit individual sequence entry using a form' })
            .click();
        const id = `crlf-${Date.now()}`;
        await page.getByLabel('ID', { exact: true }).fill(id);
        await page.getByLabel('Collection country').fill('France');
        await page.getByLabel('Collection country').blur();
        await page.getByLabel('Collection date').fill('2021-05-12');
        await page.getByLabel('Author affiliations').fill('Nasty Data Institute');
        await page.getByLabel(/Add a segment/i).setInputFiles({
            name: 'crlf.fasta',
            mimeType: 'text/plain',
            buffer: Buffer.from(`>${id}\r\n${EBOLA_SUDAN_SHORT_SEQUENCE}\r\n`),
        });
        const submissionPage = new BulkSubmissionPage(page);
        await submissionPage.acceptTerms();
        await submissionPage.clickSubmit();
        await clickThroughConfirmationWizard(page);
        await waitForUrlReportingAlerts(page, '**/review', { timeout: 15_000 });
        const reviewPage = new ReviewPage(page);
        await reviewPage.waitForZeroProcessing();
        await expect(
            page.getByTestId(`review-card-${id}`).getByTestId('processing-error'),
        ).toHaveCount(0);
    });
});
