import { MAX_EVENTS_PER_BATCH, type UsageEvent, type UsageProperties } from './usageEvents.ts';

export const USAGE_EVENTS_META_NAME = 'loculus-usage-events';
export const USAGE_EVENTS_ENDPOINT = '/api/usage-event';
const SESSION_STORAGE_KEY = 'loculusUsageSessionId';
const FLUSH_DELAY_MS = 5000;

let queue: UsageEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let cachedSessionId: string | undefined;

/** Usage events are sent only when the instance enabled them; the layout then renders this meta tag. */
export function usageEventsEnabled(): boolean {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    return document.querySelector(`meta[name="${USAGE_EVENTS_META_NAME}"]`) !== null;
}

/** One random id per browser tab, kept in sessionStorage so it survives page loads within the visit. */
export function getSessionId(): string {
    if (cachedSessionId !== undefined) return cachedSessionId;
    try {
        const stored = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (stored !== null && /^[A-Za-z0-9-]{8,64}$/.test(stored)) {
            cachedSessionId = stored;
            return stored;
        }
        cachedSessionId = crypto.randomUUID();
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, cachedSessionId);
    } catch {
        cachedSessionId ??= Math.random().toString(36).slice(2, 14).padEnd(8, '0');
    }
    return cachedSessionId;
}

function send(events: UsageEvent[]) {
    const body = JSON.stringify({ events });
    try {
        const blob = new Blob([body], { type: 'application/json' });
        if (typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(USAGE_EVENTS_ENDPOINT, blob)) return;
        void fetch(USAGE_EVENTS_ENDPOINT, { method: 'POST', body, keepalive: true }).catch(() => {});
    } catch {
        // Usage events must never break the page.
    }
}

/** Sends all queued events now. Called on a timer, when the queue is full and when the page is hidden. */
export function flushUsageEvents(): void {
    if (flushTimer !== undefined) {
        clearTimeout(flushTimer);
        flushTimer = undefined;
    }
    while (queue.length > 0) {
        send(queue.splice(0, MAX_EVENTS_PER_BATCH));
    }
}

/**
 * Queues one usage event, if the instance enabled usage events. Never throws.
 * `props` should hold short, bounded values; they end up as fields of a JSON log line.
 */
export function trackUsage(event: string, props?: UsageProperties): void {
    try {
        if (!usageEventsEnabled()) return;
        queue.push({
            event,
            sessionId: getSessionId(),
            t: Math.round(performance.now()),
            url: window.location.pathname + window.location.search,
            referrer: document.referrer === '' ? undefined : document.referrer,
            props,
        });
        if (queue.length >= MAX_EVENTS_PER_BATCH) {
            flushUsageEvents();
        } else {
            flushTimer ??= setTimeout(flushUsageEvents, FLUSH_DELAY_MS);
        }
    } catch {
        // Usage events must never break the page.
    }
}

/** Test helper. */
export function resetUsageQueueForTests(): void {
    queue = [];
    cachedSessionId = undefined;
    if (flushTimer !== undefined) clearTimeout(flushTimer);
    flushTimer = undefined;
}
