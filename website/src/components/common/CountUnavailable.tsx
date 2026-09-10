import type { FC } from 'react';

export const COUNT_UNAVAILABLE_TEXT = 'Currently unavailable';
export const COUNT_UNAVAILABLE_TOOLTIP = 'This count could not be loaded right now. Please try again later.';

type CountUnavailableProps = {
    text?: string;
    className?: string;
};

/** Shown in place of a count that could not be fetched, so that it is never mistaken for 0. */
export const CountUnavailable: FC<CountUnavailableProps> = ({ text = COUNT_UNAVAILABLE_TEXT, className = '' }) => (
    <span
        className={`text-gray-500 italic ${className}`}
        title={COUNT_UNAVAILABLE_TOOLTIP}
        data-testid='count-unavailable'
    >
        {text}
        <span className='sr-only'> ({COUNT_UNAVAILABLE_TOOLTIP})</span>
    </span>
);
