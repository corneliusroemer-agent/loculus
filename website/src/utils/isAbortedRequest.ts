import axios from 'axios';

let leavingPage = false;
if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', () => {
        leavingPage = true;
    });
    window.addEventListener('pageshow', () => {
        leavingPage = false;
    });
}

/**
 * True when a request failed because it was cancelled or the user is leaving the page, which
 * browsers report as "Request aborted" (Firefox) or "Network Error" (Chromium). Such failures
 * are not errors worth reporting.
 */
export const isAbortedRequest = (error: unknown, isLeavingPage: boolean = leavingPage): boolean =>
    isLeavingPage ||
    axios.isCancel(error) ||
    (axios.isAxiosError(error) && error.code === axios.AxiosError.ECONNABORTED && error.message === 'Request aborted');
