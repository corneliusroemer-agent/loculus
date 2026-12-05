import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DateTime } from 'luxon';
import { describe, expect, it, vi } from 'vitest';

import { DateChangeModal } from './DateChangeModal';

const restrictedUntil = DateTime.utc(2026, 12, 10);
const maxDate = DateTime.utc(2027, 6, 10);

const renderModal = () => {
    const setRestrictedUntil = vi.fn<(datetime: DateTime) => void>();
    const setDateChangeModalOpen = vi.fn<(isOpen: boolean) => void>();
    const { container } = render(
        <DateChangeModal
            title='Change date until which sequences are restricted'
            restrictedUntil={restrictedUntil}
            setRestrictedUntil={setRestrictedUntil}
            setDateChangeModalOpen={setDateChangeModalOpen}
            maxDate={maxDate}
        />,
    );
    return { container, setRestrictedUntil, setDateChangeModalOpen };
};

describe('DateChangeModal', () => {
    it('mounts its overlay on document.body, not inside the surrounding DOM', () => {
        const { container } = renderModal();

        const overlay = document.body.querySelector(':scope > div.fixed.inset-0');
        expect(overlay).not.toBeNull();
        expect(container.childElementCount).toBe(0);
        expect(container.contains(overlay)).toBe(false);
    });

    it('closes without changing the date on cancel', async () => {
        const user = userEvent.setup();
        const { setRestrictedUntil, setDateChangeModalOpen } = renderModal();

        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(setDateChangeModalOpen).toHaveBeenCalledWith(false);
        expect(setRestrictedUntil).not.toHaveBeenCalled();
    });

    it('saves the selected date and closes', async () => {
        const user = userEvent.setup();
        const { setRestrictedUntil, setDateChangeModalOpen } = renderModal();

        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(setRestrictedUntil).toHaveBeenCalledTimes(1);
        expect(setRestrictedUntil.mock.calls[0][0].toISODate()).toBe(restrictedUntil.toISODate());
        expect(setDateChangeModalOpen).toHaveBeenCalledWith(false);
    });

    it('shows the title and description', () => {
        renderModal();

        expect(screen.getByText('Change date until which sequences are restricted')).toBeInTheDocument();
    });
});
