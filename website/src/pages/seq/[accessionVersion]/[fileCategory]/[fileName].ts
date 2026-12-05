import type { APIRoute } from 'astro';

import { getRuntimeConfig } from '../../../../config';
import { createAuthorizationHeader } from '../../../../utils/createAuthorizationHeader';
import { parseAccessionVersionFromString } from '../../../../utils/extractAccessionVersion';
import { getAccessToken } from '../../../../utils/getAccessToken';

// Allow requests from any origin
// Same as the backend allows on /files/get, which this route proxies
function withCorsHeader(headers: Headers): Headers {
    headers.set('Access-Control-Allow-Origin', '*');
    return headers;
}

async function proxyToBackend({ params, locals }: Parameters<APIRoute>[0], method: 'GET' | 'HEAD'): Promise<Response> {
    const runtimeConfig = getRuntimeConfig();
    const { accessionVersion, fileCategory, fileName } = params;
    const { accession, version } = parseAccessionVersionFromString(accessionVersion!);

    const backendUrl = `${runtimeConfig.serverSide.backendUrl}/files/get/${accession}/${version}/${encodeURIComponent(fileCategory!)}/${encodeURIComponent(fileName!)}`;

    const accessToken = getAccessToken(locals.session);

    const response = await fetch(backendUrl, {
        method,
        redirect: 'manual',
        headers: createAuthorizationHeader(accessToken),
    });

    // A backend 307 to S3 passes through unchanged below: the response already carries the
    // Location header, and the CORS header is added here as for every other response.
    return new Response(response.body, {
        status: response.status,
        headers: withCorsHeader(new Headers(response.headers)),
    });
}

export const GET: APIRoute = (ctx) => proxyToBackend(ctx, 'GET');
export const HEAD: APIRoute = (ctx) => proxyToBackend(ctx, 'HEAD');
