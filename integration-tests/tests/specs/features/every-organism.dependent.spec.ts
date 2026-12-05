import { expect } from '@playwright/test';
import { test } from '../../fixtures/console-warnings.fixture';

/**
 * Visits each configured organism's search page and first details page. Edge configurations
 * (no consensus sequences, many references, files only) are where details pages broke before;
 * the console fixture fails the test on any error or failed request.
 */
test('every organism has working search and details pages', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/');
    await page.getByRole('button', { name: 'Organisms', exact: true }).click();
    const menuLinks = page.locator('#organism-menu-items').getByRole('menuitem');
    await expect(menuLinks.first()).toBeVisible();
    const hrefs = (
        await menuLinks.evaluateAll((links) => links.map((link) => link.getAttribute('href')))
    ).filter((href): href is string => href !== null);
    const organisms = [...new Set(hrefs.map((href) => href.split('/')[1]).filter(Boolean))];
    expect(organisms.length).toBeGreaterThan(1);

    for (const organism of organisms) {
        await test.step(organism, async () => {
            await page.goto(`/${organism}/search`);
            await expect(page.getByText(/Search returned [\d,]+ sequence/)).toBeVisible({
                timeout: 30_000,
            });
            const firstEntry = page.getByRole('link', { name: /^LOC_\w+\.\d+$/ }).first();
            if ((await firstEntry.count()) === 0) {
                return;
            }
            const accessionVersion = (await firstEntry.innerText()).trim();
            await page.goto(`/seq/${accessionVersion}`);
            await expect(page.getByText(accessionVersion).first()).toBeVisible();
            await expect(page.getByText(/error|not found/i).first()).toBeHidden();
        });
    }
});
