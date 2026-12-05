import type { APIRoute } from 'astro';

import { safeGetWebsiteConfig } from '../../config.ts';
import { getInstanceLogger } from '../../logger.ts';
import { classifyUserAgent } from '../../middleware/requestLoggingMiddleware.ts';
import { MAX_USAGE_BATCH_BYTES, normalizePagePath, usageEventBatch } from '../../usage/usageEvents.ts';

const logger = getInstanceLogger('usage');

/** Upper bound on events logged per pod per second, so a misbehaving client cannot flood the logs. */
const MAX_EVENTS_PER_SECOND = 200;
let windowStart = 0;
let eventsInWindow = 0;

export function takeRateLimitBudget(now: number, events: number): boolean {
    if (now - windowStart >= 1000) {
        windowStart = now;
        eventsInWindow = 0;
    }
    eventsInWindow += events;
    return eventsInWindow <= MAX_EVENTS_PER_SECOND;
}

/**
 * Receives batches of usage events from `trackUsage` and writes each event as one JSON log line
 * (`"type":"usage"`), which promtail ships to Loki like every other website log line.
 */
export const POST: APIRoute = async ({ request, locals }) => {
    if (safeGetWebsiteConfig()?.enableUsageEvents !== true) {
        return new Response(null, { status: 404 });
    }

    const body = await request.text();
    if (body.length > MAX_USAGE_BATCH_BYTES) {
        return new Response(null, { status: 413 });
    }

    let json: unknown;
    try {
        json = JSON.parse(body);
    } catch {
        return new Response(null, { status: 400 });
    }
    const parsed = usageEventBatch.safeParse(json);
    if (!parsed.success) {
        return new Response(null, { status: 400 });
    }

    const { events } = parsed.data;
    if (!takeRateLimitBudget(Date.now(), events.length)) {
        return new Response(null, { status: 429 });
    }

    const username = locals.session?.user?.username;
    const client = classifyUserAgent(request.headers.get('user-agent'));
    for (const { event, sessionId, t, url, referrer, props } of events) {
        const path = url.split('?')[0];
        logger.info(`usage ${event} ${path}`, {
            type: 'usage',
            event,
            page: normalizePagePath(path),
            url,
            sessionId,
            t,
            referrer,
            username,
            loggedIn: username !== undefined,
            client,
            props,
        });
    }
    return new Response(null, { status: 204 });
};
