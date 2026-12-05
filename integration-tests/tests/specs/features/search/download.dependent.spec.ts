import { expect } from '@playwright/test';
import { test } from '../../../fixtures/console-warnings.fixture';
import { SearchPage } from '../../../pages/search.page';
import { parseTsv, readDownloadText } from '../../../utils/download-helpers';
import { setUrlParamsAndGoTo } from '../../../utils/setUrlParamsAndGoTo';

const NULL_QUERY_VALUE = '_null_';

test('Download metadata and check number of cols', async ({ page }) => {
    const searchPage = new SearchPage(page);
    await searchPage.ebolaSudan();

    await page.getByRole('button', { name: 'Download all entries' }).click();
    await page.getByLabel('I agree to the data use terms.').check();

    await page.getByRole('button', { name: /Choose fields/ }).click();
    const fieldCheckboxes = await page.getByRole('checkbox').all();
    for (const checkbox of fieldCheckboxes) {
        const isChecked = await checkbox.isChecked();
        if (!isChecked) {
            await checkbox.check();
            break;
        }
    }
    await page.getByTestId('field-selector-close-button').click();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('start-download').click();
    const download = await downloadPromise;

    const fileContent = await readDownloadText(download);
    expect(fileContent.split('\n')[0].split('\t')).toHaveLength(11);

    // parseTsv rejects any row whose cell count differs from the header's.
    const rows = parseTsv(fileContent);
    // The readonly setup released three entries.
    expect(rows.length).toBeGreaterThanOrEqual(3);
    const accessionVersions = rows.map((row) => row.accessionVersion);
    for (const accessionVersion of accessionVersions) {
        expect(accessionVersion).toMatch(/^LOC_[A-Z0-9]+\.\d+$/);
    }
    expect(new Set(accessionVersions).size).toBe(rows.length);
});

test('Download with null filter sends isNull param to LAPIS', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Download tests are skipped on WebKit');

    const searchPage = new SearchPage(page);
    await searchPage.ebolaSudan();

    // Navigate with a null filter applied via URL to avoid needing the option in autocomplete
    await setUrlParamsAndGoTo(page, { geoLocCountry: NULL_QUERY_VALUE });
    const countText = await page.getByText(/Search returned \d+ sequence/).textContent();
    const shownCount = Number(/Search returned (\d+)/.exec(countText ?? '')?.[1]);

    await page.getByRole('button', { name: 'Download all entries' }).click();
    await page.getByLabel('I agree to the data use terms.').check();

    const requestPromise = page.waitForRequest((req) => req.url().includes('/sample/details'));
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('start-download').click();

    const request = await requestPromise;
    const download = await downloadPromise;

    const url = new URL(request.url());
    expect(url.searchParams.get('geoLocCountry.isNull')).toBe('true');
    expect(url.searchParams.has('geoLocCountry')).toBe(false);

    // The download honours the filter: as many rows as the page reported (a dropped filter
    // would return every entry), none of them with a collection country.
    const rows = parseTsv(await readDownloadText(download));
    expect(rows).toHaveLength(shownCount);
    for (const row of rows) {
        expect(row.geoLocCountry ?? '').toBe('');
    }
});

test('Download metadata with POST and check number of cols', async ({ page, browserName }) => {
    test.skip(
        browserName === 'firefox',
        'Firefox raises a native warning that blocks the download',
    );
    await page.goto('/');
    const searchPage = new SearchPage(page);
    await searchPage.ebolaSudan();

    const accessionVersions = await searchPage.waitForSequencesInSearch(1);
    const { accession } = accessionVersions[0];

    const query = `${accession}\n${'A'.repeat(2000)}`;
    await searchPage.enterAccessions(query);

    await page.getByRole('button', { name: 'Download all entries' }).click();
    await page.getByLabel('I agree to the data use terms.').check();

    await page.getByRole('button', { name: /Choose fields/ }).click();
    const fieldCheckboxes = await page.getByRole('checkbox').all();
    for (const checkbox of fieldCheckboxes) {
        const isChecked = await checkbox.isChecked();
        if (!isChecked) {
            await checkbox.check();
            break;
        }
    }
    await page.getByTestId('field-selector-close-button').click();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('start-download').click();
    const download = await downloadPromise;

    const fileContent = await readDownloadText(download);
    expect(fileContent.split('\n')[0].split('\t')).toHaveLength(11);

    // Only the one entry matched; the junk accession matched nothing.
    const rows = parseTsv(fileContent);
    expect(rows.map((row) => row.accessionVersion)).toEqual([
        accessionVersions[0].accessionVersion,
    ]);
});
