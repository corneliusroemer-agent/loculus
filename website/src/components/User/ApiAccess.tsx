import { type FC, useEffect, useState } from 'react';

import { Button } from '../common/Button';

type Props = {
    accessToken: string;
    /** Expiry of the access token, seconds since the epoch (JWT `exp`). */
    expiresAt: number | undefined;
    backendUrl: string;
    docsUrl: string;
};

export function buildCurlExample(backendUrl: string, token: string) {
    return `TOKEN='${token}'\ncurl -H "Authorization: Bearer $TOKEN" ${backendUrl}/user/groups`;
}

export function maskToken(token: string) {
    return token.length <= 12 ? '•'.repeat(token.length) : `${token.slice(0, 6)}…${token.slice(-6)}`;
}

export function minutesLeft(expiresAt: number, nowMs: number) {
    return Math.max(0, Math.floor((expiresAt * 1000 - nowMs) / 60000));
}

export const ApiAccess: FC<Props> = ({ accessToken, expiresAt, backendUrl, docsUrl }) => {
    const [revealed, setRevealed] = useState(false);
    const [copied, setCopied] = useState<'token' | 'curl' | null>(null);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const interval = setInterval(() => setNow(Date.now()), 30000);
        return () => clearInterval(interval);
    }, []);

    const copy = async (what: 'token' | 'curl') => {
        await navigator.clipboard.writeText(what === 'token' ? accessToken : buildCurlExample(backendUrl, accessToken));
        setCopied(what);
        setTimeout(() => setCopied(null), 2000);
    };

    const left = expiresAt === undefined ? undefined : minutesLeft(expiresAt, now);
    const shownToken = revealed ? accessToken : maskToken(accessToken);

    return (
        <div data-testid='api-access'>
            <p className='text-sm text-gray-700 mb-2'>
                Scripts and other tools can act as you with this access token. Treat it like a password.{' '}
                {left !== undefined &&
                    (left > 0 ? (
                        <span data-testid='api-token-expiry'>
                            It expires in {left} minute{left === 1 ? '' : 's'}; reload this page for a new one.
                        </span>
                    ) : (
                        <span data-testid='api-token-expiry'>It has expired; reload this page for a new one.</span>
                    ))}{' '}
                For long-running scripts, get tokens as described in the{' '}
                <a href={docsUrl} className='underline' target='_blank' rel='noopener noreferrer'>
                    API authentication docs
                </a>
                .
            </p>
            <div className='flex items-center gap-2 mb-3'>
                <code
                    className='flex-1 min-w-0 truncate rounded border border-gray-300 bg-gray-50 px-2 py-1 text-xs'
                    data-testid='api-token'
                >
                    {shownToken}
                </code>
                <Button
                    type='button'
                    className='text-sm text-primary-600 hover:text-primary-900 font-medium'
                    onClick={() => setRevealed(!revealed)}
                >
                    {revealed ? 'Hide' : 'Show'}
                </Button>
                <Button
                    type='button'
                    className='bg-primary-500 hover:bg-primary-700 text-white font-bold py-1 px-3 rounded-sm text-sm'
                    onClick={() => void copy('token')}
                >
                    {copied === 'token' ? 'Copied' : 'Copy token'}
                </Button>
            </div>
            <div className='text-sm text-gray-700 mb-1'>Example request (lists your groups):</div>
            <div className='flex items-start gap-2'>
                <pre
                    className='flex-1 min-w-0 overflow-x-auto rounded border border-gray-300 bg-gray-50 px-2 py-1 text-xs'
                    data-testid='api-curl-example'
                >
                    {buildCurlExample(backendUrl, shownToken)}
                </pre>
                <Button
                    type='button'
                    className='bg-primary-500 hover:bg-primary-700 text-white font-bold py-1 px-3 rounded-sm text-sm'
                    onClick={() => void copy('curl')}
                >
                    {copied === 'curl' ? 'Copied' : 'Copy command'}
                </Button>
            </div>
        </div>
    );
};
