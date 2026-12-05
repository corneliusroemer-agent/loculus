import { AxiosError, CanceledError } from 'axios';
import { describe, expect, test } from 'vitest';

import { isAbortedRequest } from './isAbortedRequest';

describe('isAbortedRequest', () => {
    test('a cancelled request is aborted', () => {
        expect(isAbortedRequest(new CanceledError(), false)).toBe(true);
    });

    test('a request aborted by the browser is aborted', () => {
        expect(isAbortedRequest(new AxiosError('Request aborted', AxiosError.ECONNABORTED), false)).toBe(true);
    });

    test('a timeout is not aborted', () => {
        expect(isAbortedRequest(new AxiosError('timeout of 1000ms exceeded', AxiosError.ECONNABORTED), false)).toBe(
            false,
        );
    });

    test('a network error is reported, unless the user is leaving the page', () => {
        const networkError = new AxiosError('Network Error', AxiosError.ERR_NETWORK);
        expect(isAbortedRequest(networkError, false)).toBe(false);
        expect(isAbortedRequest(networkError, true)).toBe(true);
    });

    test('a server error is reported', () => {
        expect(isAbortedRequest(new AxiosError('Request failed with status code 500'), false)).toBe(false);
    });
});
