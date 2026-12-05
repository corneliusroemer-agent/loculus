/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

type TokenCookie = {
    accessToken: string;
    refreshToken: string;
};

type Session = {
    isLoggedIn: boolean;
    user?: {
        name?: string;
        username?: string;
        email?: string;
        emailVerified?: boolean;
    };
    token?: TokenCookie;
};

declare namespace App {
    interface Locals {
        session?: Session;
        /** Set by requestLoggingMiddleware; echoed as X-Request-Id. */
        requestId?: string;
        /** Set by catchErrorMiddleware when it turned an exception into a redirect to /500. */
        unhandledError?: boolean;
    }
}
