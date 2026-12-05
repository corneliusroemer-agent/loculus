import { defineMiddleware } from 'astro/middleware';

import { getInstanceLogger } from '../logger.ts';

const logger = getInstanceLogger('ErrorMiddleware');

export const catchErrorMiddleware = defineMiddleware(async (context, next) => {
    try {
        return await next();
    } catch (error) {
        context.locals.unhandledError = true;
        logger.error(`Error for path (${context.url.pathname}): ${error}`, {
            requestId: context.locals.requestId,
            path: context.url.pathname,
            stack: error instanceof Error ? error.stack : undefined,
        });
        return context.redirect('/500');
    }
});
