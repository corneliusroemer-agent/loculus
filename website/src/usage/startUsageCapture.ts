import { getWebInstrumentations, initializeFaro } from '@grafana/faro-web-sdk';
import { TracingInstrumentation } from '@grafana/faro-web-tracing';

import { trackUsage } from './trackUsage.ts';
import { USAGE_COLLECTOR_PATH } from './usageEvents.ts';

const CLICKABLE =
    'a, button, [role="button"], [role="tab"], [role="menuitem"], [role="option"], summary, input, select, label';

/** Names a clicked element by its most stable identifier. */
export function describeClickTarget(element: Element): Record<string, string> {
    const text = element.textContent.replace(/\s+/g, ' ').trim();
    const description: Record<string, string> = { tag: element.tagName.toLowerCase() };
    const label =
        element.getAttribute('data-testid') ??
        (element.id !== '' ? `#${element.id}` : null) ??
        element.getAttribute('aria-label') ??
        element.getAttribute('title') ??
        (text !== '' ? text : null);
    if (label !== null) description.label = label.slice(0, 80);
    const href = element.getAttribute('href');
    if (href !== null) description.href = href.slice(0, 500);
    const region = element.closest('[role="dialog"], dialog, nav, header, footer, main');
    if (region !== null) description.region = region.getAttribute('aria-label') ?? region.tagName.toLowerCase();
    return description;
}

let started = false;

/**
 * Starts Grafana Faro, which captures without per-component code: page views and navigation, sessions,
 * errors (including React render errors, which reach `window.onerror`), console warnings and errors,
 * Core Web Vitals, navigation and resource timing, rage clicks, user actions on `data-testid` elements
 * (click until the resulting requests and DOM updates settle), and OpenTelemetry traces of fetch/XHR calls,
 * including the browser's own LAPIS queries. Everything goes to the website's collector endpoint.
 * Faro tracks only annotated clicks, so a delegated listener adds a `click` event for any interactive element.
 */
export function startUsageCapture(): void {
    if (started) return;
    started = true;
    initializeFaro({
        url: USAGE_COLLECTOR_PATH,
        app: { name: 'loculus-website' },
        instrumentations: [
            ...getWebInstrumentations({ captureConsole: true, enablePerformanceInstrumentation: true }),
            new TracingInstrumentation(),
        ],
        sessionTracking: { enabled: true, persistent: true },
        userActionsInstrumentation: { dataAttributeName: 'data-testid' },
    });

    document.addEventListener(
        'click',
        (event) => {
            if (!(event.target instanceof Element)) return;
            const element = event.target.closest(CLICKABLE);
            if (element !== null) trackUsage('click', describeClickTarget(element));
        },
        { capture: true, passive: true },
    );
}
