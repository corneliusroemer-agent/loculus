import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
    COUNTS_TTL_MS,
    clearPendingApprovalsCache,
    forgetPendingApprovals,
    GROUPS_TTL_MS,
    MAX_GROUPS,
    countsSignature,
    loadPendingApprovals,
    summarizeCounts,
} from './pendingApprovals.ts';
import {
    approvedForReleaseStatus,
    errorsProcessingResult,
    inProcessingStatus,
    noIssuesProcessingResult,
    processedStatus,
    receivedStatus,
    warningsProcessingResult,
} from '../../types/backend.ts';
import { createAuthorizationHeader } from '../../utils/createAuthorizationHeader.ts';

const backendUrl = 'http://backend.test';

function group(groupId: number) {
    return {
        groupId,
        groupName: `Group ${groupId}`,
        institution: 'Institution',
        address: { line1: 'l1', line2: '', city: 'c', state: '', postalCode: 'p', country: 'Switzerland' },
        contactEmail: null,
    };
}

function sequencesResponse(processed: number, errors: number, received = 0) {
    return {
        sequenceEntries: [],
        statusCounts: {
            [receivedStatus]: received,
            [inProcessingStatus]: 0,
            [processedStatus]: processed,
            [approvedForReleaseStatus]: 7,
        },
        processingResultCounts: {
            [noIssuesProcessingResult]: processed - errors,
            [warningsProcessingResult]: 0,
            [errorsProcessingResult]: errors,
        },
    };
}

function fakeBackend(
    groups: ReturnType<typeof group>[],
    countsByGroup: Record<number, [number, number]>,
    forbiddenGroups: number[] = [],
) {
    return vi.fn((input: RequestInfo | URL, _init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.pathname === '/user/groups') {
            return Promise.resolve(Response.json(groups));
        }
        const groupId = Number(url.searchParams.get('groupIdsFilter'));
        if (forbiddenGroups.includes(groupId)) {
            return Promise.resolve(new Response('', { status: 403 }));
        }
        const [processed, errors] = countsByGroup[groupId] ?? [0, 0];
        return Promise.resolve(Response.json(sequencesResponse(processed, errors)));
    });
}

describe('summarizeCounts', () => {
    test('splits processed entries into ready and with errors', () => {
        const r = sequencesResponse(5, 2, 3);
        expect(summarizeCounts(r.statusCounts, r.processingResultCounts)).toEqual({
            readyToApprove: 3,
            withErrors: 2,
            processing: 3,
        });
    });

    test('treats missing keys as zero', () => {
        expect(summarizeCounts({}, {})).toEqual({ readyToApprove: 0, withErrors: 0, processing: 0 });
    });
});

describe('loadPendingApprovals', () => {
    let storage: Storage;
    beforeEach(() => {
        storage = window.sessionStorage;
        storage.clear();
    });

    const params = (fetchFn: typeof fetch, now: number) => ({
        backendUrl,
        organism: 'ebola',
        accessToken: 'token',
        username: 'alice',
        storage,
        fetchFn,
        now,
    });

    test('returns per-group counts and sends the token', async () => {
        const fetchFn = fakeBackend([group(1), group(2)], { 1: [4, 1], 2: [0, 0] });

        const result = await loadPendingApprovals(params(fetchFn, 0));

        expect(result).toEqual([
            { groupId: 1, groupName: 'Group 1', readyToApprove: 3, withErrors: 1, processing: 0 },
            { groupId: 2, groupName: 'Group 2', readyToApprove: 0, withErrors: 0, processing: 0 },
        ]);
        expect(fetchFn).toHaveBeenCalledTimes(3);
        expect(fetchFn.mock.calls[1][0]).toBe(`${backendUrl}/ebola/get-sequences?groupIdsFilter=1&page=0&size=0`);
        expect(fetchFn.mock.calls[1][1]).toEqual({ headers: createAuthorizationHeader('token') });
    });

    test('a user without groups costs only the groups request', async () => {
        const fetchFn = fakeBackend([], {});
        expect(await loadPendingApprovals(params(fetchFn, 0))).toEqual([]);
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    test('serves counts from the cache within the TTL, then refetches counts but not groups', async () => {
        const fetchFn = fakeBackend([group(1)], { 1: [2, 0] });

        await loadPendingApprovals(params(fetchFn, 0));
        await loadPendingApprovals(params(fetchFn, COUNTS_TTL_MS - 1));
        expect(fetchFn).toHaveBeenCalledTimes(2);

        await loadPendingApprovals(params(fetchFn, COUNTS_TTL_MS));
        expect(fetchFn).toHaveBeenCalledTimes(3);
        expect(fetchFn.mock.calls[2][0]).toContain('/get-sequences');

        await loadPendingApprovals(params(fetchFn, GROUPS_TTL_MS));
        expect(fetchFn).toHaveBeenCalledTimes(5);
    });

    test('cache is per user and organism', async () => {
        const fetchFn = fakeBackend([group(1)], { 1: [2, 0] });
        await loadPendingApprovals(params(fetchFn, 0));
        await loadPendingApprovals({ ...params(fetchFn, 0), username: 'bob' });
        await loadPendingApprovals({ ...params(fetchFn, 0), organism: 'mpox' });
        expect(fetchFn).toHaveBeenCalledTimes(6);
    });

    test('clearPendingApprovalsCache forces a refetch and leaves other keys alone', async () => {
        const fetchFn = fakeBackend([group(1)], { 1: [2, 0] });
        storage.setItem('unrelated', 'x');
        await loadPendingApprovals(params(fetchFn, 0));
        clearPendingApprovalsCache(storage);
        await loadPendingApprovals(params(fetchFn, 1));
        expect(fetchFn).toHaveBeenCalledTimes(4);
        expect(storage.getItem('unrelated')).toBe('x');
    });

    test('ignores a corrupt cache entry', async () => {
        storage.setItem('pendingApprovals:alice:ebola', '{not json');
        const fetchFn = fakeBackend([group(1)], { 1: [1, 0] });
        expect(await loadPendingApprovals(params(fetchFn, 0))).toHaveLength(1);
    });

    test(`queries at most ${MAX_GROUPS} groups`, async () => {
        const groups = Array.from({ length: MAX_GROUPS + 3 }, (_, i) => group(i + 1));
        const fetchFn = fakeBackend(groups, {});
        expect(await loadPendingApprovals(params(fetchFn, 0))).toHaveLength(MAX_GROUPS);
        expect(fetchFn).toHaveBeenCalledTimes(MAX_GROUPS + 1);
    });

    test('a failed groups request yields nothing and is cached for the counts TTL', async () => {
        const fetchFn = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
            Promise.resolve(new Response('', { status: 500 })),
        );
        expect(await loadPendingApprovals(params(fetchFn, 0))).toEqual([]);
        expect(await loadPendingApprovals(params(fetchFn, COUNTS_TTL_MS - 1))).toEqual([]);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        await loadPendingApprovals(params(fetchFn, COUNTS_TTL_MS));
        expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    test('a group that fails (403 after leaving it) does not hide the others', async () => {
        const fetchFn = fakeBackend([group(1), group(2)], { 2: [3, 0] }, [1]);
        expect(await loadPendingApprovals(params(fetchFn, 0))).toEqual([
            { groupId: 2, groupName: 'Group 2', readyToApprove: 3, withErrors: 0, processing: 0 },
        ]);
    });

    test('forgetPendingApprovals also removes dismissals', async () => {
        const fetchFn = fakeBackend([group(1)], { 1: [2, 0] });
        await loadPendingApprovals(params(fetchFn, 0));
        storage.setItem('pendingApprovalsDismissed:alice:ebola', '1:2:0');
        storage.setItem('unrelated', 'x');
        forgetPendingApprovals(storage);
        expect(storage.length).toBe(1);
        expect(storage.getItem('unrelated')).toBe('x');
    });
});

describe('countsSignature', () => {
    const groups = [
        { groupId: 1, groupName: 'a', readyToApprove: 3, withErrors: 1, processing: 0 },
        { groupId: 2, groupName: 'b', readyToApprove: 0, withErrors: 0, processing: 5 },
    ];

    test('signature covers only groups that need attention', () => {
        expect(countsSignature(groups)).toBe('1:3:1');
        expect(countsSignature([groups[1]])).toBe('');
    });
});
