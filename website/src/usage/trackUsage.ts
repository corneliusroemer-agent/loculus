import { normalizePagePath, type UsageEvent } from './usageEvents.ts';

export const USAGE_EVENTS_META_NAME = 'loculus-usage-events';
export const USAGE_EVENTS_ENDPOINT = '/api/usage-event';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type UsageEventInput = DistributiveOmit<UsageEvent, 'page'>;

type BrowserSignals = {
    doNotTrack?: string | null;
    globalPrivacyControl?: boolean;
};

/** Do Not Track or Global Privacy Control set in the browser means: send nothing. */
export function browserOptedOut(nav: BrowserSignals): boolean {
    return nav.doNotTrack === '1' || nav.doNotTrack === 'yes' || nav.globalPrivacyControl === true;
}

function usageEventsEnabled(): boolean {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (document.querySelector(`meta[name="${USAGE_EVENTS_META_NAME}"]`) === null) return false;
    return !browserOptedOut(navigator as Navigator & BrowserSignals);
}

/**
 * Sends one anonymous usage event, if the instance enabled usage events and the browser did not opt out.
 * Fire-and-forget: never throws, never retries, sets no cookie and stores nothing in the browser.
 */
export function trackUsage(event: UsageEventInput): void {
    try {
        if (!usageEventsEnabled()) return;
        const body = JSON.stringify({ ...event, page: normalizePagePath(window.location.pathname) });
        const blob = new Blob([body], { type: 'application/json' });
        if (typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(USAGE_EVENTS_ENDPOINT, blob)) return;
        void fetch(USAGE_EVENTS_ENDPOINT, { method: 'POST', body, keepalive: true, credentials: 'omit' }).catch(
            () => {},
        );
    } catch {
        // Usage events must never break the page.
    }
}
