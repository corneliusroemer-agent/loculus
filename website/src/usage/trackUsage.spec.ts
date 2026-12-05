import { afterEach, describe, expect, test, vi } from 'vitest';

import { toEventAttributes, trackUsage } from './trackUsage.ts';

type WindowWithFaro = Window & { faro?: unknown };

describe('trackUsage', () => {
    afterEach(() => {
        delete (window as WindowWithFaro).faro;
    });

    test('converts attributes to strings and drops missing values', () => {
        expect(toEventAttributes({ a: 'x', b: 2, c: false, d: null, e: undefined, f: ['p', 'q'] })).toEqual({
            a: 'x',
            b: '2',
            c: 'false',
            f: 'p,q',
        });
    });

    test('pushes the event to the global Faro instance', () => {
        const pushEvent = vi.fn();
        (window as WindowWithFaro).faro = { api: { pushEvent } };

        trackUsage('download', { dataType: 'metadata', fields: 3 });

        expect(pushEvent).toHaveBeenCalledWith('download', { dataType: 'metadata', fields: '3' }, 'loculus');
    });

    test('does nothing when usage capture was not started', () => {
        expect(() => trackUsage('download')).not.toThrow();
    });

    test('never throws, even if Faro does', () => {
        (window as WindowWithFaro).faro = {
            api: {
                pushEvent: () => {
                    throw new Error('boom');
                },
            },
        };
        expect(() => trackUsage('download')).not.toThrow();
    });
});
