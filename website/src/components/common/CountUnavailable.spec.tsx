import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { COUNT_UNAVAILABLE_TEXT, COUNT_UNAVAILABLE_TOOLTIP, CountUnavailable } from './CountUnavailable';

describe('CountUnavailable', () => {
    it('renders the default text with a tooltip and screen-reader explanation, and no number', () => {
        render(<CountUnavailable />);
        const element = screen.getByTestId('count-unavailable');
        expect(element).toHaveTextContent(COUNT_UNAVAILABLE_TEXT);
        expect(element).toHaveAttribute('title', COUNT_UNAVAILABLE_TOOLTIP);
        expect(element).toHaveTextContent(COUNT_UNAVAILABLE_TOOLTIP);
        expect(element.textContent).not.toMatch(/\d/);
    });

    it('accepts custom text', () => {
        render(<CountUnavailable text='Sequence count currently unavailable' />);
        expect(screen.getByTestId('count-unavailable')).toHaveTextContent('Sequence count currently unavailable');
    });
});
