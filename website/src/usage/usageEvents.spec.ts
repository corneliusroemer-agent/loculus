import { describe, expect, test } from 'vitest';

import { flattenFaroPayload, normalizePagePath } from './usageEvents.ts';

describe('normalizePagePath', () => {
    test.each([
        ['/', '/'],
        ['/ebola-sudan/search', '/ebola-sudan/search'],
        ['/ebola-sudan/search?geoLocCountry=Uganda', '/ebola-sudan/search'],
        ['https://pathoplexus.org/seq/PP_0012AB3.2', '/seq/:accession'],
        ['/seq/PP_0012AB3.2.fa', '/seq/:accession'],
        ['/seqsets/PP_SS_123.1', '/seqsets/:accession'],
        ['/group/17/', '/group/:id'],
        ['/seq/LOC_000001Y/details.json', '/seq/:accession/details.json'],
        ['/x/%E0%A4%A', '/x/:x'],
        [`/${'a'.repeat(50)}`, '/:x'],
    ])('%s -> %s', (input, expected) => {
        expect(normalizePagePath(input)).toBe(expected);
    });
});

const meta = {
    session: { id: 'session-1' },
    page: { url: 'https://example.org/mpox/search?country=Kenya' },
    browser: {
        name: 'Firefox',
        version: '140',
        os: 'Linux',
        mobile: false,
        viewportWidth: '1280',
        viewportHeight: '800',
    },
    view: { name: 'default' },
};

describe('flattenFaroPayload', () => {
    test('writes one line per item with session, page, browser and server-side user', () => {
        const lines = flattenFaroPayload(
            {
                meta,
                events: [{ name: 'search', domain: 'loculus', attributes: { filterCount: '1' } }],
                logs: [{ level: 'warn', message: 'careful' }],
                exceptions: [{ type: 'TypeError', value: 'x is undefined', stacktrace: { frames: [] } }],
                measurements: [{ type: 'web-vitals', values: { lcp: 1234 } }],
                traces: {
                    resourceSpans: [
                        {
                            scopeSpans: [
                                {
                                    scope: { name: '@opentelemetry/instrumentation-fetch' },
                                    spans: [
                                        {
                                            name: 'HTTP POST',
                                            traceId: 't1',
                                            spanId: 's1',
                                            startTimeUnixNano: '1000000000',
                                            endTimeUnixNano: '1250500000',
                                            attributes: [
                                                { key: 'http.url', value: { stringValue: 'https://lapis/x' } },
                                                { key: 'http.status_code', value: { intValue: 200 } },
                                            ],
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            },
            { username: 'alice', client: 'browser' },
        );

        expect(lines.map((line) => line.fields.kind)).toEqual(['event', 'console', 'exception', 'measurement', 'span']);
        for (const { fields } of lines) {
            expect(fields).toMatchObject({
                type: 'usage',
                sessionId: 'session-1',
                page: '/mpox/search',
                pageUrl: 'https://example.org/mpox/search?country=Kenya',
                browser: 'Firefox',
                viewport: '1280x800',
                username: 'alice',
                loggedIn: true,
                client: 'browser',
            });
        }
        expect(lines[0].fields).toMatchObject({ event: 'search', attributes: { filterCount: '1' } });
        expect(lines[4].fields).toMatchObject({
            span: 'HTTP POST',
            durationMs: 250.5,
            // eslint-disable-next-line @typescript-eslint/naming-convention -- OpenTelemetry attribute names
            spanAttributes: { 'http.url': 'https://lapis/x', 'http.status_code': 200 },
        });
    });

    test('ignores malformed input instead of throwing', () => {
        expect(flattenFaroPayload(null, { client: 'other' })).toEqual([]);
        expect(
            flattenFaroPayload({ events: 'nope', traces: { resourceSpans: [1, null] } }, { client: 'other' }),
        ).toEqual([]);
        const [line] = flattenFaroPayload({ events: [{}] }, { client: 'other' });
        expect(line.fields).toMatchObject({ event: 'unknown', loggedIn: false, page: undefined });
    });
});
