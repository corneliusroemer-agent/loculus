import { defineMiddleware, sequence } from 'astro:middleware';
import axios from 'axios';

import { safeGetWebsiteConfig } from './config.ts';
import { authMiddleware } from './middleware/authMiddleware.ts';
import { catchErrorMiddleware } from './middleware/catchErrorMiddleware.ts';
import { organismValidatorMiddleware } from './middleware/organismValidatorMiddleware.ts';
import { requestLoggingMiddleware } from './middleware/requestLoggingMiddleware.ts';
import { submissionPagesDisablingMiddleware } from './middleware/submissionPagesDisablingMiddleware.ts';
import { routes } from './routes/routes.ts';
import {
    LOCULUS_CLIENT_HEADER,
    loculusClientUserAgentSuffix,
    websiteServerClientToken,
} from './utils/loculusClient.ts';

// This module only runs on the server: tag the website's own calls to the backend, LAPIS and Keycloak.
const serverClientToken = websiteServerClientToken();
axios.defaults.headers.common[LOCULUS_CLIENT_HEADER] = serverClientToken;
axios.defaults.headers.common['User-Agent'] = `axios ${loculusClientUserAgentSuffix(serverClientToken)}`;

const websiteConfig = safeGetWebsiteConfig();
const middlewares = [requestLoggingMiddleware, catchErrorMiddleware, organismValidatorMiddleware, authMiddleware];
if (!(websiteConfig?.enableSubmissionPages ?? false) || (websiteConfig?.readOnlyMode ?? false)) {
    middlewares.push(submissionPagesDisablingMiddleware);
}

const middlewareChain = sequence(...middlewares);

// Astro middleware
export const onRequest = defineMiddleware((context, next) =>
    context.routePattern === routes.health() ? next() : middlewareChain(context, next),
);
