import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import RestrictedUseDownloadTerms from './RestrictedUseDownloadTerms';
import RestrictedUseWarning from './RestrictedUseWarning';

describe('RestrictedUseWarning', () => {
    it('links to the restricted data use terms page', () => {
        render(<RestrictedUseWarning />);

        const link = screen.getByRole('link', { name: 'terms of use' });
        expect(link).toHaveAttribute('href', '/about/terms-of-use/restricted-data');
    });
});

describe('RestrictedUseDownloadTerms', () => {
    it('links to the restricted data use terms page', () => {
        render(<RestrictedUseDownloadTerms />);

        const link = screen.getByRole('link', { name: 'Restricted Use Terms' });
        expect(link).toHaveAttribute('href', '/about/terms-of-use/restricted-data');
        expect(link).toHaveAttribute('target', '_blank');
    });
});
