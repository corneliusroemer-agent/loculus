import { ConsoleMessage, expect, type Response, type TestInfo } from '@playwright/test';
import { test as base } from './browser-crash.fixture';

/** Permits console errors containing `description` for the rest of the test. */
export const allowConsoleError = (test: { info: () => TestInfo }, description: string) =>
    test.info().annotations.push({ type: 'allow-console-error', description });

/** Permits failed responses whose URL contains `urlPart` for the rest of the test. */
export const allowFailedResponse = (test: { info: () => TestInfo }, urlPart: string) =>
    test.info().annotations.push({ type: 'allow-failed-response', description: urlPart });

const isBackendOrLapis = (url: URL) =>
    ['8079', '8080'].includes(url.port) || /^(backend|lapis)-/.test(url.hostname);

/**
 * A failed request is a test failure when it is a 5xx, or a 4xx from the backend or LAPIS,
 * unless the test annotated it. The console check alone misses these in Firefox, and misses
 * requests whose failure the page swallows. Client-side error-level reports always fail.
 */
function unexpectedResponseFailure(response: Response, testInfo: TestInfo): string | undefined {
    const url = new URL(response.url());
    const status = response.status();
    if (url.pathname.endsWith('/admin/logs.txt') && response.request().method() === 'POST') {
        const log = response.request().postDataJSON() as {
            level?: string;
            message?: string;
        } | null;
        const message = log?.message ?? '';
        // Leaving the group page cuts off its per-organism statistics requests (Firefox: "Request
        // aborted", Chromium: "Network Error"), and the page reports each one as an error.
        const abortedOnNavigation =
            /^Failed to fetch (sequence count|time series data) for /.test(message) &&
            /"message":"(Request aborted|Network Error)"/.test(message);
        const allowed =
            abortedOnNavigation ||
            testInfo.annotations.some(
                ({ type, description = '' }) =>
                    type === 'allow-console-error' && message.includes(description),
            );
        return log?.level === 'error' && !allowed
            ? `client-side error report: ${message}`
            : undefined;
    }
    if (status < 400 || (status < 500 && !isBackendOrLapis(url))) {
        return undefined;
    }
    const consoleLine = `Failed to load resource: the server responded with a status of ${status}`;
    const allowed = testInfo.annotations.some(
        ({ type, description = '' }) =>
            (type === 'allow-failed-response' && response.url().includes(description)) ||
            (type === 'allow-console-error' && consoleLine.includes(description)),
    );
    return allowed ? undefined : `${status} from ${response.request().method()} ${response.url()}`;
}

export const test = base.extend({
    page: async ({ page, browserName }, use, testInfo) => {
        const failedResponses: { url: string; line: string }[] = [];
        const unexpectedFailures: string[] = [];
        const handleResponse = (response: Response) => {
            const failure = unexpectedResponseFailure(response, testInfo);
            if (failure !== undefined) {
                unexpectedFailures.push(failure);
            }
            if (response.status() >= 400) {
                const contentType = response.headers()['content-type'];
                failedResponses.push({
                    url: response.url(),
                    line: `${new Date().toISOString()} ${response.request().method()} ${response.url()} -> ${response.status()} (content-type: ${contentType ?? '-'})`,
                });
            }
        };

        const handleConsole = (msg: ConsoleMessage) => {
            if (msg.type() === 'warning' || msg.type() === 'error') {
                const messageText = msg.text();

                // Filter out known harmless warnings/errors
                const harmlessMessages = [
                    'Form submission canceled because the form is not connected',
                    'ERR_INCOMPLETE_CHUNKED_ENCODING',
                    "Response to preflight request doesn't pass access control check", // LAPIS sometimes hangs up preflight requests for unknown reasons
                    'has been externalized for browser compatibility.',
                    "from origin 'http://localhost:3000' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header",
                ];

                // A test that must provoke a failed request annotates itself: the browser logs
                // "Failed to load resource" for any non-2xx response, which no code here emits.
                const isHarmless =
                    harmlessMessages.some((harmless) => messageText.includes(harmless)) ||
                    testInfo.annotations.some(
                        (annotation) =>
                            annotation.type === 'allow-console-error' &&
                            messageText.includes(annotation.description ?? ''),
                    );

                if (!isHarmless && browserName === 'chromium') {
                    // For "Failed to load resource", the location is the URL of the failed request
                    const source = msg.location().url;
                    const details = [
                        `Unexpected console ${msg.type()}: ${messageText}`,
                        `  source: ${source || '(none)'}`,
                        `  page: ${page.url()}`,
                        ...failedResponses
                            .filter(({ url }) => url === source)
                            .map(({ line }) => `  failed response: ${line}`),
                    ];
                    expect(false, details.join('\n')).toBe(true);
                }
            }
        };
        page.on('response', handleResponse);
        page.on('console', handleConsole);
        await use(page);
        page.off('console', handleConsole);
        page.off('response', handleResponse);
        expect(unexpectedFailures, 'unexpected failed requests').toEqual([]);
    },
});
