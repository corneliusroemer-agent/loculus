import { expect } from '@playwright/test';
import { test } from '../../fixtures/group.fixture';
import { ReviewPage } from '../../pages/review.page';
import { BulkSubmissionPage, SingleSequenceSubmissionPage } from '../../pages/submission.page';
import {
    createTestMetadata,
    createTestSequenceData,
    EBOLA_SUDAN_SHORT_SEQUENCE,
} from '../../test-helpers/test-data';

/** Three entries in a fresh group, so the review page's counts are exact. */
const threeEntries = () =>
    [0, 1, 2].map((i) => ({
        ...createTestMetadata({ submissionId: `review-${Date.now()}-${i}` }),
        sequence: EBOLA_SUDAN_SHORT_SEQUENCE,
    }));

test.describe('Review page functionality', () => {
    test('can navigate to review page via UI', async ({ page, groupId }) => {
        void groupId;
        const reviewPage = new ReviewPage(page);
        await reviewPage.navigateToReviewPage();
        await expect(
            page.getByRole('heading', { name: 'Review pending submissions' }),
        ).toBeVisible();
    });

    test('should show total sequences and increase when new submission occurs', async ({
        page,
        groupId,
    }) => {
        const reviewPage = new ReviewPage(page);
        await reviewPage.goto(groupId);

        const initialOverview = await reviewPage.getReviewPageOverview();
        const initialTotal = initialOverview.total;

        const submissionPage = new SingleSequenceSubmissionPage(page);
        await submissionPage.completeSubmission(createTestMetadata(), createTestSequenceData());

        await reviewPage.goto(groupId);
        await reviewPage.waitForTotalSequenceCountCorrect(initialTotal + 1);

        const newOverview = await reviewPage.getReviewPageOverview();
        expect(newOverview.total).toBe(initialTotal + 1);
    });

    test('should allow bulk approval of sequences', async ({ page, groupId }) => {
        test.setTimeout(120_000);
        const reviewPage = await new BulkSubmissionPage(page).submitEntries(
            groupId,
            threeEntries(),
        );
        await reviewPage.waitForZeroProcessing();

        const beforeApproval = await reviewPage.getReviewPageOverview();
        expect(beforeApproval).toEqual({ processed: 3, total: 3 });

        await reviewPage.approveAll();

        // After approval, sequences are released and should no longer be in review
        await reviewPage.waitForTotalSequenceCountCorrect(0);
    });

    test('should allow bulk discarding of sequences', async ({ page, groupId }) => {
        test.setTimeout(120_000);
        const reviewPage = await new BulkSubmissionPage(page).submitEntries(
            groupId,
            threeEntries(),
        );
        await reviewPage.waitForZeroProcessing();

        const beforeDiscarding = await reviewPage.getReviewPageOverview();
        expect(beforeDiscarding).toEqual({ processed: 3, total: 3 });

        await reviewPage.discardAll();

        // After deletion, total should return to 0
        await reviewPage.waitForTotalSequenceCountCorrect(0);
    });
});
