type AttributeValue = string | number | boolean | null | undefined | string[];

type FaroGlobal = {
    api?: { pushEvent: (name: string, attributes?: Record<string, string>, domain?: string) => void };
};

/** Faro event attributes must be strings; arrays become comma-separated lists, missing values are dropped. */
export function toEventAttributes(attributes: Record<string, AttributeValue>): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(attributes)) {
        if (value === undefined || value === null) continue;
        result[key] = Array.isArray(value) ? value.join(',') : String(value);
    }
    return result;
}

/**
 * Sends a domain event (search, download, submit) through the same pipeline as the automatic capture.
 * Uses the global `faro` that `startUsageCapture` installs, so components don't bundle the SDK.
 * A no-op unless the instance enabled usage events; never throws.
 */
export function trackUsage(name: string, attributes: Record<string, AttributeValue> = {}): void {
    try {
        if (typeof window === 'undefined') return;
        const faro = (window as unknown as { faro?: FaroGlobal }).faro;
        faro?.api?.pushEvent(name, toEventAttributes(attributes), 'loculus');
    } catch {
        // Usage events must never break the page.
    }
}
