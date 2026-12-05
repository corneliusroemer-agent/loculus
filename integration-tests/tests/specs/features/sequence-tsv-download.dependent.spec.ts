import { expect } from '@playwright/test';
import { test } from '../../fixtures/console-warnings.fixture';
import { SearchPage } from '../../pages/search.page';
import { parseTsv, readDownloadText } from '../../utils/download-helpers';

test('Download metadata TSV for a single sequence', async ({ page }) => {
    const searchPage = new SearchPage(page);
    await searchPage.ebolaSudan();

    // The readonly setup's French entry, whose metadata is known.
    await searchPage.select('Collection country', 'France');
    await searchPage.enableSearchFields('Author affiliations');
    await searchPage.fill('Author affiliations', 'Patho Institute, Paris');
    const { accessionVersion } = (await searchPage.waitForSequencesInSearch(1))[0];

    await page.goto(`/seq/${accessionVersion}`);
    await expect(page.getByRole('heading', { name: accessionVersion })).toBeVisible();

    await page.getByTestId('metadata-download-dropdown').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download metadata TSV' }).click();
    const download = await downloadPromise;

    const rows = parseTsv(await readDownloadText(download));
    expect(rows).toEqual([
        expect.objectContaining({
            accessionVersion,
            geoLocCountry: 'France',
            sampleCollectionDate: '2021-05-12',
            authorAffiliations: 'Patho Institute, Paris',
        }),
    ]);
});
