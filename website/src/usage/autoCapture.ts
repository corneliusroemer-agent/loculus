import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from 'web-vitals';

import { flushUsageEvents, trackUsage, usageEventsEnabled } from './trackUsage.ts';
import { normalizePagePath } from './usageEvents.ts';

const CLICKABLE = 'a, button, [role="button"], [role="tab"], [role="menuitem"], summary, input[type="checkbox"], input[type="radio"], select, label';
const MAX_LABEL = 80;

/**
 * Names a clicked element without per-component instrumentation: the most stable identifier wins
 * (explicit `data-usage`, then `data-testid`, `id`, `aria-label`, `title`, visible text).
 */
export function describeElement(element: Element): Record<string, string> {
    const description: Record<string, string> = { tag: element.tagName.toLowerCase() };
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
    const label =
        element.getAttribute('data-usage') ??
        element.getAttribute('data-testid') ??
        (element.id !== '' ? `#${element.id}` : null) ??
        element.getAttribute('aria-label') ??
        element.getAttribute('title') ??
        (text !== '' ? text : null);
    if (label !== null) description.label = label.slice(0, MAX_LABEL);
    if (element instanceof HTMLAnchorElement && element.href !== '') {
        const target = new URL(element.href, window.location.href);
        description.href =
            target.origin === window.location.origin
                ? normalizePagePath(target.pathname)
                : `${target.origin}${target.pathname}`.slice(0, 300);
        description.external = String(target.origin !== window.location.origin);
    }
    const region = element.closest('[data-usage-region], dialog, [role="dialog"], nav, header, footer, main');
    if (region !== null) {
        description.region =
            region.getAttribute('data-usage-region') ??
            region.getAttribute('aria-label') ??
            region.tagName.toLowerCase();
    }
    return description;
}

function onClick(event: MouseEvent) {
    if (!(event.target instanceof Element)) return;
    const element = event.target.closest(CLICKABLE);
    if (element === null) return;
    trackUsage('click', describeElement(element));
}

function onError(event: ErrorEvent) {
    trackUsage('js_error', {
        message: String(event.message).slice(0, 500),
        source: event.filename === '' ? null : event.filename.slice(0, 300),
        line: event.lineno,
    });
}

function onUnhandledRejection(event: PromiseRejectionEvent) {
    const reason: unknown = event.reason;
    trackUsage('js_error', {
        message: (reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason)).slice(0, 500),
        unhandledRejection: true,
    });
}

function reportWebVital(metric: Metric) {
    trackUsage('web_vital', {
        name: metric.name,
        value: Math.round(metric.name === 'CLS' ? metric.value * 1000 : metric.value),
        rating: metric.rating,
        navigationType: metric.navigationType,
    });
}

let started = false;
let visibleSince = 0;
let visibleMs = 0;

/**
 * Generic, instrumentation-free capture: page views, clicks on interactive elements, JavaScript errors,
 * Core Web Vitals and visible time on the page. Domain events (search, download) are sent by the components.
 */
export function startAutoCapture(): void {
    if (started || !usageEventsEnabled()) return;
    started = true;

    trackUsage('pageview', {
        page: normalizePagePath(window.location.pathname),
        title: document.title.slice(0, 200),
        viewport: `${window.innerWidth}x${window.innerHeight}`,
    });

    document.addEventListener('click', onClick, { capture: true, passive: true });
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    onLCP(reportWebVital);
    onINP(reportWebVital);
    onCLS(reportWebVital);
    onFCP(reportWebVital);
    onTTFB(reportWebVital);

    visibleSince = document.visibilityState === 'visible' ? performance.now() : -1;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            if (visibleSince >= 0) visibleMs += performance.now() - visibleSince;
            visibleSince = -1;
            trackUsage('page_hidden', { visibleMs: Math.round(visibleMs) });
            flushUsageEvents();
        } else {
            visibleSince = performance.now();
        }
    });
    window.addEventListener('pagehide', flushUsageEvents);
}
