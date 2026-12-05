import type { APIRoute } from 'astro';

import { safeGetWebsiteConfig } from '../../config.ts';
import { getInstanceLogger } from '../../logger.ts';
import { MAX_USAGE_EVENT_BYTES, normalizePagePath, usageEvent } from '../../usage/usageEvents.ts';

const logger = getInstanceLogger('usage');

/** Upper bound on events logged per pod per second, so a misbehaving client cannot flood the logs. */
const MAX_EVENTS_PER_SECOND = 50;
let windowStart = 0;
let eventsInWindow = 0;

function withinRateLimit(now: number): boolean {
    if (now - windowStart >= 1000) {
        windowStart = now;
        eventsInWindow = 0;
    }
    eventsInWindow++;
    return eventsInWindow <= MAX_EVENTS_PER_SECOND;
}

const noContent = () => new Response(null, { status: 204 });

/**
 * Receives anonymous usage events from `trackUsage` and writes each as one JSON log line (`"type":"usage"`).
 * Nothing about the sender is recorded: no IP, user agent, cookie, account or session.
 */
export const POST: APIRoute = async ({ request }) => {
    if (safeGetWebsiteConfig()?.enableUsageEvents !== true) {
        return new Response(null, { status: 404 });
    }

    const body = await request.text();
    if (body.length > MAX_USAGE_EVENT_BYTES) {
        return new Response(null, { status: 413 });
    }

    let json: unknown;
    try {
        json = JSON.parse(body);
    } catch {
        return new Response(null, { status: 400 });
    }
    const parsed = usageEvent.safeParse(json);
    if (!parsed.success) {
        return new Response(null, { status: 400 });
    }

    if (!withinRateLimit(Date.now())) {
        return noContent();
    }

    const { event, page, ...properties } = parsed.data;
    logger.info(`usage event ${event}`, {
        type: 'usage',
        event,
        page: normalizePagePath(page),
        ...properties,
    });
    return noContent();
};
