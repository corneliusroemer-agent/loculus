import type { APIRoute } from 'astro';

import { safeGetWebsiteConfig } from '../../config.ts';
import { getInstanceLogger } from '../../logger.ts';
import { classifyUserAgent } from '../../middleware/requestLoggingMiddleware.ts';
import { flattenFaroPayload, MAX_USAGE_PAYLOAD_BYTES } from '../../usage/usageEvents.ts';
import { getLoculusClient } from '../../utils/loculusClient.ts';

const logger = getInstanceLogger('usage');

/**
 * Collector for the Grafana Faro SDK started by `startUsageCapture`: writes each event, console log, exception,
 * measurement and span as one JSON log line (`"type":"usage"`), which promtail ships to Loki.
 * Plays the role of Grafana Alloy's `faro.receiver`, without running Alloy.
 */
export const POST: APIRoute = async ({ request, locals }) => {
    if (safeGetWebsiteConfig()?.enableUsageEvents !== true) {
        return new Response(null, { status: 404 });
    }

    const body = await request.text();
    if (body.length > MAX_USAGE_PAYLOAD_BYTES) {
        return new Response(null, { status: 413 });
    }

    let json: unknown;
    try {
        json = JSON.parse(body);
    } catch {
        return new Response(null, { status: 400 });
    }

    const lines = flattenFaroPayload(json, {
        username: locals.session?.user?.username,
        client: classifyUserAgent(request.headers.get('user-agent')),
        loculusClient: getLoculusClient(request.headers),
    });
    for (const { message, fields } of lines) {
        logger.info(message, fields);
    }
    return new Response(null, { status: 202 });
};
