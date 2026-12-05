import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { VersionsWithDiff } from './VersionsWithDiff';
import { versionStatuses, type SequenceEntryHistoryEntry } from '../../types/lapis';

// The component starts a comparison query on mount; keep it pending without network access.
vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => {})),
);

const versionEntry = (version: number): SequenceEntryHistoryEntry => ({
    accession: 'PP_123',
    version,
    accessionVersion: `PP_123.${version}`,
    versionStatus: version === 1 ? versionStatuses.latestVersion : versionStatuses.revised,
    isRevocation: false,
    submittedAtTimestamp: `2026-01-0${version} 00:00 UTC`,
});

describe('VersionsWithDiff', () => {
    it('makes the whole version block a link to the version details page', async () => {
        render(<VersionsWithDiff versions={[versionEntry(1), versionEntry(2)]} accession='PP_123' />);

        const link = await screen.findByRole('link', { name: /PP_123\.2/ });
        expect(link.getAttribute('href')).toBe('/seq/PP_123.2');
        // The timestamp rendered above the accession is inside the link, so clicking it navigates
        expect(within(link).getByText('2026-01-02 00:00 UTC')).toBeInTheDocument();
    });

    it('keeps the compare checkboxes outside of the version links', async () => {
        render(<VersionsWithDiff versions={[versionEntry(1), versionEntry(2), versionEntry(3)]} accession='PP_123' />);

        const link = await screen.findByRole('link', { name: /PP_123\.3/ });
        expect(within(link).queryByRole('checkbox')).not.toBeInTheDocument();
        // 3 version checkboxes plus the "Hide unchanged fields" checkbox of the comparison view
        expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    });
});
