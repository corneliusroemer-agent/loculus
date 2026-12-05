import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { PendingApprovalBanner, PendingApprovalBannerView, describeCounts } from './PendingApprovalBanner.tsx';
import { loadPendingApprovals, type GroupPendingCounts } from './pendingApprovals.ts';

vi.mock('./pendingApprovals.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./pendingApprovals.ts')>()),
    loadPendingApprovals: vi.fn(),
}));
const load = vi.mocked(loadPendingApprovals);

const groupA: GroupPendingCounts = { groupId: 1, groupName: 'Lab A', readyToApprove: 12, withErrors: 3, processing: 0 };
const groupB: GroupPendingCounts = { groupId: 2, groupName: 'Lab B', readyToApprove: 0, withErrors: 0, processing: 4 };

describe('describeCounts', () => {
    test.each([
        [
            { readyToApprove: 12, withErrors: 3 },
            { approval: '12 entries waiting for your approval', errors: '3 with errors' },
        ],
        [
            { readyToApprove: 1, withErrors: 0 },
            { approval: '1 entry waiting for your approval', errors: undefined },
        ],
        [
            { readyToApprove: 0, withErrors: 2 },
            { approval: undefined, errors: '2 entries with errors to fix' },
        ],
    ])('%o', (counts, expected) => {
        expect(describeCounts(counts)).toEqual(expected);
    });
});

describe('PendingApprovalBannerView', () => {
    test('renders nothing when no group needs attention', () => {
        const { container } = render(
            <PendingApprovalBannerView organism='ebola' organismDisplayName='Ebola' groups={[groupB]} />,
        );
        expect(container).toBeEmptyDOMElement();
    });

    test('links a single group straight to its review page, without the group name', () => {
        render(<PendingApprovalBannerView organism='ebola' organismDisplayName='Ebola' groups={[groupA]} />);
        expect(screen.getByRole('status')).toHaveTextContent(
            'Ebola: 12 entries waiting for your approval, 3 with errors. Review now',
        );
        expect(screen.queryByText(/Lab A/)).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Review now' })).toHaveAttribute('href', '/ebola/submission/1/review');
    });

    test('names the group when the user is in several, and lists only groups that need attention', () => {
        render(<PendingApprovalBannerView organism='ebola' organismDisplayName='Ebola' groups={[groupA, groupB]} />);
        expect(screen.getByText(/Lab A/)).toBeInTheDocument();
        expect(screen.queryByText(/Lab B/)).not.toBeInTheDocument();
        expect(screen.getAllByRole('link')).toHaveLength(1);
    });
});

describe('PendingApprovalBanner', () => {
    const props = {
        organism: 'ebola',
        organismDisplayName: 'Ebola',
        backendUrl: 'http://backend.test',
        accessToken: 'token',
        username: 'alice',
    };

    beforeEach(() => {
        window.sessionStorage.clear();
        load.mockReset();
    });

    test('shows loaded counts and stays dismissed until they change', async () => {
        load.mockResolvedValue([groupA]);

        const first = render(<PendingApprovalBanner {...props} />);
        await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
        expect(load).toHaveBeenCalledWith(expect.objectContaining({ organism: 'ebola', username: 'alice' }));

        await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        first.unmount();

        const second = render(<PendingApprovalBanner {...props} />);
        await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
        second.unmount();

        load.mockResolvedValue([{ ...groupA, readyToApprove: 13 }]);
        render(<PendingApprovalBanner {...props} />);
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('13 entries'));
    });

    test('stays hidden when loading fails', async () => {
        load.mockRejectedValue(new Error('401'));
        render(<PendingApprovalBanner {...props} />);
        await waitFor(() => expect(load).toHaveBeenCalled());
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
});
