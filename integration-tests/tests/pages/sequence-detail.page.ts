import { Page, expect } from '@playwright/test';
import { VersionsPage } from './versions.page';
import { parseFasta, parseTsv, readDownloadText } from '../utils/download-helpers';

export class SequenceDetailPage {
    constructor(private page: Page) {}

    async goto(accessionVersion: string) {
        await this.page.goto(`/seq/${accessionVersion}`);
        await expect(this.page.getByRole('heading', { name: accessionVersion })).toBeVisible();
    }

    private async downloadFromDropdown(linkName: string) {
        await this.page.getByTestId('metadata-download-dropdown').click();
        const downloadPromise = this.page.waitForEvent('download');
        await this.page.getByRole('link', { name: linkName }).click();
        return readDownloadText(await downloadPromise);
    }

    /** The entry's metadata as the detail page's TSV download reports it. */
    async downloadMetadata(): Promise<Record<string, string>> {
        const rows = parseTsv(await this.downloadFromDropdown('Download metadata TSV'));
        expect(rows).toHaveLength(1);
        return rows[0];
    }

    /** The entry's unaligned sequences as `{ header: sequence }`. */
    async downloadFasta(): Promise<Record<string, string>> {
        return parseFasta(await this.downloadFromDropdown('Download FASTA'));
    }

    private get unalignedTab() {
        return this.page.getByRole('tab', { name: /unaligned/i });
    }

    private get alignedTab() {
        return this.page.getByRole('tab', { name: /^reference-aligned nucleotide/i }).first();
    }

    async waitForSequenceTabs(timeout = 30000) {
        await expect(this.unalignedTab.or(this.alignedTab).first()).toBeVisible({ timeout });
    }

    async selectUnalignedTab() {
        if (await this.unalignedTab.isVisible()) {
            await this.unalignedTab.click();
        }
    }

    async selectAlignedTab() {
        if (await this.alignedTab.isVisible()) {
            await this.alignedTab.click();
        }
    }

    async expectSequenceContentVisible(timeout = 10000) {
        await expect(this.page.getByText(/[ACGTN]{20,}/)).toBeVisible({ timeout });
    }

    private get revocationBanner() {
        return this.page.getByText('This sequence entry has been revoked!');
    }

    async expectRevocationBanner() {
        await expect(this.revocationBanner).toBeVisible();
    }

    async expectNoRevocationBanner() {
        await expect(this.revocationBanner).not.toBeVisible();
    }

    private get notLatestVersionBanner() {
        return this.page.getByText('This is not the latest version of this sequence entry');
    }

    async expectNotLatestVersionBanner() {
        await expect(this.notLatestVersionBanner).toBeVisible();
    }

    async expectNoNotLatestVersionBanner() {
        await expect(this.notLatestVersionBanner).not.toBeVisible();
    }

    async expectRevocationVersionBanner() {
        await expect(this.page.getByText('This is a revocation version.')).toBeVisible();
    }

    async gotoCompareVersions(): Promise<VersionsPage> {
        const versionLink = this.page.getByText(/Version \d+/);
        await expect(versionLink).toBeVisible();
        await versionLink.click();

        const compareVersionsLink = this.page.getByRole('link', { name: 'Compare versions' });
        await expect(compareVersionsLink).toBeVisible();
        await compareVersionsLink.click();

        return new VersionsPage(this.page);
    }
}
