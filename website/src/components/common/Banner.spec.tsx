import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Banner } from './Banner';

// The dismiss button is disabled until hydration completes (see DisabledUntilHydrated).
vi.mock('../../hooks/isClient', () => ({
    default: () => true,
}));

const serverTime = Date.parse('2026-12-05T12:00:00Z');

describe('Banner', () => {
    const reload = vi.fn();
    const originalLocation = window.location;

    beforeEach(() => {
        reload.mockReset();
        Object.defineProperty(window, 'location', {
            value: { href: '', reload },
            writable: true,
            configurable: true,
        });
    });

    afterEach(() => {
        Object.defineProperty(window, 'location', {
            value: originalLocation,
            writable: true,
            configurable: true,
        });
    });

    it('renders the message when it was never closed', () => {
        render(<Banner message='This is a demo page' lastTimeBannerWasClosed={undefined} serverTime={serverTime} />);
        expect(screen.getByText('This is a demo page')).toBeInTheDocument();
    });

    it('does not render when it was closed within the last day', () => {
        render(
            <Banner
                message='This is a demo page'
                lastTimeBannerWasClosed={serverTime - 1000}
                serverTime={serverTime}
            />,
        );
        expect(screen.queryByText('This is a demo page')).not.toBeInTheDocument();
    });

    it('hides the banner without reloading the page when dismissed', async () => {
        const user = userEvent.setup();
        render(<Banner message='This is a demo page' lastTimeBannerWasClosed={undefined} serverTime={serverTime} />);

        await user.click(screen.getByRole('button', { name: 'X' }));

        expect(screen.queryByText('This is a demo page')).not.toBeInTheDocument();
        expect(reload).not.toHaveBeenCalled();
    });

    it('remembers the dismissal in a cookie so the banner stays hidden on later page loads', async () => {
        const user = userEvent.setup();
        render(
            <Banner
                message='This is a demo page'
                lastTimeBannerWasClosed={undefined}
                serverTime={serverTime}
                cookieName='lastTimeSubmissionBannerWasClosed'
            />,
        );

        const clientTimeBeforeClick = Date.now();
        await user.click(screen.getByRole('button', { name: 'X' }));
        const clientTimeAfterClick = Date.now();

        const cookieValue = document.cookie
            .split('; ')
            .find((cookie) => cookie.startsWith('lastTimeSubmissionBannerWasClosed='));
        expect(cookieValue).toBeDefined();
        const closedAt = Number(cookieValue!.split('=')[1]);
        // The stored time is the server-side time, i.e. the client time shifted by the server-client offset.
        const serverClientOffset = serverTime - clientTimeBeforeClick;
        expect(closedAt).toBeGreaterThanOrEqual(clientTimeBeforeClick + serverClientOffset);
        expect(closedAt).toBeLessThanOrEqual(clientTimeAfterClick + serverClientOffset);
    });
});
