/**
 * Seeds a deployment (normally a PR preview) with data in every state a reviewer might want to look at,
 * all owned by `testuser` in the group `Preview seed group`:
 *   - Ebola Sudan: released v1, revised (v2), revoked, restricted-use, one awaiting approval, one with errors
 *   - CCHF: a released three-segment entry from the bulk-upload test files
 *   - a seqset of released accessions
 *
 * Each step first asks the backend whether its data already exists and skips if so, so re-running
 * (workflow re-run, persistent preview) adds nothing twice. Run with `playwright.seed.config.ts`.
 */
import { expect, test, type Page } from '@playwright/test';
import { join } from 'path';
import { AuthPage } from '../pages/auth.page';
import { GroupPage } from '../pages/group.page';
import { ReviewPage } from '../pages/review.page';
import { SearchPage } from '../pages/search.page';
import { SeqSetPage } from '../pages/seqset.page';
import { SequenceDetailPage } from '../pages/sequence-detail.page';
import { SingleSequenceSubmissionPage } from '../pages/submission.page';
import { clickThroughConfirmationWizard } from '../utils/confirmation-wizard-helpers';
import { EBOLA_SUDAN_SHORT_SEQUENCE } from '../test-helpers/test-data';
import { SEED_GROUP, SEED_SEQSET_NAME, SEED_USER, SeedState } from './seed-state';

const EBOLA = 'ebola-sudan';
const CCHF = 'cchf';

const RELEASED = [
    { submissionId: 'seed-released-1', collectionCountry: 'France', collectionDate: '2021-05-12' },
    { submissionId: 'seed-released-2', collectionCountry: 'Brazil', collectionDate: '2021-06-15' },
    { submissionId: 'seed-released-3', collectionCountry: 'Uganda', collectionDate: '2022-09-20' },
];
const TO_REVISE = 'seed-released-1';
const TO_REVOKE = 'seed-released-2';
const RESTRICTED = 'seed-restricted-1';
const AWAITING_APPROVAL = 'seed-awaiting-approval';
const WITH_ERRORS = 'seed-with-errors';
const CCHF_BULK = 'test_NIHPAK-19';
const AFFILIATIONS = 'Preview Seed Institute';

test.describe.configure({ mode: 'serial' });

let groupId: number;
let state: SeedState;

async function login(page: Page) {
    const loggedIn = await new AuthPage(page).login(SEED_USER.username, SEED_USER.password);
    if (!loggedIn) {
        throw new Error(`Cannot log in as ${SEED_USER.username}: is createTestAccounts enabled?`);
    }
}

async function submitEbola(
    page: Page,
    submissionId: string,
    country: string,
    date: string,
    isRestricted = false,
): Promise<ReviewPage> {
    const reviewPage = await new SingleSequenceSubmissionPage(page).completeSubmission(
        {
            submissionId,
            collectionCountry: country,
            collectionDate: date,
            authorAffiliations: AFFILIATIONS,
            groupId: groupId.toString(),
            isRestricted,
        },
        { main: EBOLA_SUDAN_SHORT_SEQUENCE },
    );
    await reviewPage.waitForZeroProcessing(180_000);
    return reviewPage;
}

async function accessionOf(organism: string, submissionId: string) {
    const entry = await state.latest(organism, groupId, submissionId);
    if (entry === undefined) {
        throw new Error(`${submissionId} was not submitted; an earlier seed step failed`);
    }
    return entry;
}

test.beforeEach(async ({ page }) => {
    await login(page);
});

test('group', async ({ page, request, baseURL }) => {
    groupId = await new GroupPage(page).getOrCreateGroup(SEED_GROUP);
    state = await SeedState.create(request, baseURL!);
});

test('released ebola sequences', async ({ page }) => {
    test.setTimeout(600_000);
    const missing = [];
    for (const seq of RELEASED) {
        if (!(await state.hasSubmissionId(EBOLA, groupId, seq.submissionId))) missing.push(seq);
    }
    test.skip(missing.length === 0, 'already seeded');

    let reviewPage: ReviewPage | undefined;
    for (const seq of missing) {
        reviewPage = await submitEbola(
            page,
            seq.submissionId,
            seq.collectionCountry,
            seq.collectionDate,
        );
    }
    await reviewPage!.releaseValidSequences();
});

test('restricted-use sequence', async ({ page }) => {
    test.setTimeout(300_000);
    test.skip(await state.hasSubmissionId(EBOLA, groupId, RESTRICTED), 'already seeded');

    const reviewPage = await submitEbola(page, RESTRICTED, 'Kenya', '2023-03-01', true);
    await reviewPage.releaseValidSequences();
});

test('revised sequence', async ({ page }) => {
    test.setTimeout(300_000);
    const entry = await accessionOf(EBOLA, TO_REVISE);
    test.skip(entry.version > 1, 'already revised');

    await expect
        .poll(async () => (await accessionOf(EBOLA, TO_REVISE)).status, { timeout: 120_000 })
        .toBe('APPROVED_FOR_RELEASE');
    await new SequenceDetailPage(page).goto(`${entry.accession}.1`);
    await new SearchPage(page).reviseSequence();
    await page.getByLabel('Collection date').fill('2021-05-13');
    await page.getByRole('button', { name: /proceed to Approval/ }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('Review pending submissions')).toBeVisible();

    const reviewPage = new ReviewPage(page);
    await reviewPage.waitForZeroProcessing(180_000);
    await reviewPage.releaseValidSequences();
});

test('revoked sequence', async ({ page }) => {
    test.setTimeout(300_000);
    const entry = await accessionOf(EBOLA, TO_REVOKE);
    test.skip(entry.isRevocation, 'already revoked');

    await expect
        .poll(async () => (await accessionOf(EBOLA, TO_REVOKE)).status, { timeout: 120_000 })
        .toBe('APPROVED_FOR_RELEASE');
    await new SequenceDetailPage(page).goto(`${entry.accession}.${entry.version}`);
    // Revocations are approved on confirmation.
    await new SearchPage(page).revokeSequence('Seeded revocation for manual checks on previews');
});

test('multi-segment CCHF entry via bulk upload', async ({ page }) => {
    test.setTimeout(300_000);
    test.skip(await state.hasSubmissionId(CCHF, groupId, CCHF_BULK), 'already seeded');

    const testData = join(__dirname, '../test-data');
    await page.goto(`/${CCHF}/submission/${groupId}/submit`);
    await page.getByRole('link', { name: 'Submit Upload new sequences.' }).click();
    await page
        .getByTestId('sequence_file')
        .setInputFiles(join(testData, 'cchfv_test_sequences.fasta'));
    await page
        .getByTestId('metadata_file')
        .setInputFiles(join(testData, 'cchfv_test_metadata.tsv'));
    await page.getByLabel('I confirm that I have the legal right').check();
    await page.getByLabel('I confirm I have not and will').check();
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await clickThroughConfirmationWizard(page);

    const reviewPage = new ReviewPage(page);
    await reviewPage.waitForZeroProcessing(180_000);
    await reviewPage.releaseValidSequences();
});

test('seqset of released sequences', async ({ page }) => {
    test.setTimeout(180_000);
    const seqSetPage = new SeqSetPage(page);
    await seqSetPage.gotoList();
    await expect(seqSetPage.getCreateButton()).toBeVisible();
    const exists = await page.getByRole('cell', { name: SEED_SEQSET_NAME }).count();
    test.skip(exists > 0, 'already seeded');

    const focal = await accessionOf(EBOLA, 'seed-released-3');
    const background = await accessionOf(CCHF, CCHF_BULK);
    await seqSetPage.createSeqSet({
        name: SEED_SEQSET_NAME,
        description: 'Seeded on preview deployment for manual checks',
        focalAccessions: [focal.accession],
        backgroundAccessions: [background.accession],
    });
    await seqSetPage.expectDetailLayout(
        SEED_SEQSET_NAME,
        'Seeded on preview deployment for manual checks',
        '1',
    );
});

// Last, so that "Approve all valid" in the steps above never releases these.
test('sequences left awaiting approval and with errors', async ({ page }) => {
    test.setTimeout(300_000);
    if (!(await state.hasSubmissionId(EBOLA, groupId, AWAITING_APPROVAL))) {
        await submitEbola(page, AWAITING_APPROVAL, 'Germany', '2024-01-10');
    }
    if (!(await state.hasSubmissionId(EBOLA, groupId, WITH_ERRORS))) {
        // Not a valid country option, so preprocessing reports an error.
        await submitEbola(page, WITH_ERRORS, 'Atlantis', '2024-01-11');
    }
});
