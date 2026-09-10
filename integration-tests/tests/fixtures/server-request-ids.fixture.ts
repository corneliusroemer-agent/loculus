import { test as base, type Response } from '@playwright/test';

/**
 * Collects the `X-Request-ID` that LAPIS and the backend return on every response, and attaches
 * them to the report when a test fails. Those ids are logged by the servers themselves and are
 * forwarded from LAPIS to SILO, so a failure can be traced straight into the `kubernetes-logs-*`
 * artifact instead of correlating by timestamp.
 *
 * This deliberately does not send an id: overwriting `X-Request-ID` on the way in would give every
 * request in a test the same id and lose per-request correlation on the server side.
 */
export const test = base.extend({
    page: async ({ page }, use, testInfo) => {
        const seen: string[] = [];
        const record = (response: Response) => {
            const requestId = response.headers()['x-request-id'];
            if (requestId !== undefined) {
                const request = response.request();
                seen.push(
                    `${requestId} ${response.status()} ${request.method()} ${response.url()}`,
                );
            }
        };
        page.on('response', record);
        await use(page);
        page.off('response', record);
        if (testInfo.status !== testInfo.expectedStatus && seen.length > 0) {
            await testInfo.attach('server-request-ids', {
                body: seen.join('\n'),
                contentType: 'text/plain',
            });
        }
    },
});
