import { defineConfig, devices } from '@playwright/test';

/**
 * Seeds a running deployment with example data (see tests/seed/preview.seed.ts). Kept out of
 * playwright.config.ts so that a plain `npx playwright test` never seeds.
 *
 *   PLAYWRIGHT_TEST_BASE_URL=https://<branch>.loculus.org npx playwright test -c playwright.seed.config.ts
 */
export default defineConfig({
    testDir: './tests/seed',
    testMatch: /.*\.seed\.ts$/,
    fullyParallel: false,
    workers: 1,
    retries: 0,
    timeout: 300_000,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    use: {
        ...devices['Desktop Chrome'],
        baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://localhost:3000',
        ignoreHTTPSErrors: process.env.PLAYWRIGHT_TEST_IGNORE_HTTPS_ERRORS === 'true',
        trace: 'retain-on-failure',
    },
});
