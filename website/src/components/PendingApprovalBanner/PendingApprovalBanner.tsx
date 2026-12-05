import { useEffect, useState, type FC } from 'react';

import { countsSignature, loadPendingApprovals, needsAttention, type GroupPendingCounts } from './pendingApprovals.ts';
import { routes } from '../../routes/routes.ts';
import { Button } from '../common/Button.tsx';
import MaterialSymbolsClose from '~icons/material-symbols/close';

const DISMISSED_KEY_PREFIX = 'pendingApprovalsDismissed:';

function pluralEntries(n: number) {
    return n === 1 ? '1 entry' : `${n} entries`;
}

/** The approval part and the error part of a group's line; either may be absent. */
export function describeCounts({ readyToApprove, withErrors }: { readyToApprove: number; withErrors: number }) {
    if (readyToApprove === 0) {
        return { approval: undefined, errors: `${pluralEntries(withErrors)} with errors to fix` };
    }
    return {
        approval: `${pluralEntries(readyToApprove)} waiting for your approval`,
        errors: withErrors > 0 ? `${withErrors} with errors` : undefined,
    };
}

const CountsText: FC<ReturnType<typeof describeCounts>> = ({ approval, errors }) => (
    <>
        {approval}
        {approval !== undefined && errors !== undefined && ', '}
        {errors !== undefined && <span className='text-red-700'>{errors}</span>}
    </>
);

type PendingApprovalBannerViewProps = {
    organism: string;
    organismDisplayName: string;
    groups: GroupPendingCounts[];
    onDismiss?: () => void;
};

export const PendingApprovalBannerView: FC<PendingApprovalBannerViewProps> = ({
    organism,
    organismDisplayName,
    groups,
    onDismiss,
}) => {
    const pending = groups.filter(needsAttention);
    if (pending.length === 0) {
        return null;
    }
    const showGroupNames = groups.length > 1;

    return (
        <div
            role='status'
            aria-label='Unreleased submissions'
            className='bg-primary-50 border-b border-primary-200 text-gray-800 px-8 py-2 text-sm flex justify-between items-start gap-4'
        >
            <ul className='space-y-1'>
                {pending.map((g) => (
                    <li key={g.groupId}>
                        <span className='font-medium'>{organismDisplayName}</span>
                        {showGroupNames && <span className='text-gray-600'> ({g.groupName})</span>}
                        {': '}
                        <CountsText {...describeCounts(g)} />
                        {'. '}
                        <a
                            href={routes.userSequenceReviewPage(organism, g.groupId)}
                            className='font-medium text-primary-700 underline'
                        >
                            Review now
                        </a>
                    </li>
                ))}
            </ul>
            {onDismiss !== undefined && (
                <Button onClick={onDismiss} className='text-gray-500 hover:text-gray-700' aria-label='Dismiss'>
                    <MaterialSymbolsClose className='w-4 h-4' />
                </Button>
            )}
        </div>
    );
};

type PendingApprovalBannerProps = {
    organism: string;
    organismDisplayName: string;
    backendUrl: string;
    accessToken: string;
    username: string;
};

/**
 * Tells a logged-in submitter on an organism's pages that entries of their groups wait for
 * approval or have errors, with a direct link to each group's review page.
 */
export const PendingApprovalBanner: FC<PendingApprovalBannerProps> = ({
    organism,
    organismDisplayName,
    backendUrl,
    accessToken,
    username,
}) => {
    const [groups, setGroups] = useState<GroupPendingCounts[]>([]);
    const [dismissedSignature, setDismissedSignature] = useState<string | null>(null);
    const dismissedKey = `${DISMISSED_KEY_PREFIX}${username}:${organism}`;

    useEffect(() => {
        let cancelled = false;
        setDismissedSignature(window.sessionStorage.getItem(dismissedKey));
        loadPendingApprovals({ backendUrl, organism, accessToken, username, storage: window.sessionStorage })
            .then((result) => {
                if (!cancelled) {
                    setGroups(result);
                }
            })
            .catch(() => {
                // The banner is a hint only; on errors it stays hidden.
            });
        return () => {
            cancelled = true;
        };
    }, [backendUrl, organism, accessToken, username, dismissedKey]);

    const signature = countsSignature(groups);
    if (signature === '' || signature === dismissedSignature) {
        return null;
    }

    const dismiss = () => {
        window.sessionStorage.setItem(dismissedKey, signature);
        setDismissedSignature(signature);
    };

    return (
        <PendingApprovalBannerView
            organism={organism}
            organismDisplayName={organismDisplayName}
            groups={groups}
            onDismiss={dismiss}
        />
    );
};
