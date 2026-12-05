import React, { useState } from 'react';

import { Button } from './Button';

interface BannerProps {
    message?: string;
    lastTimeBannerWasClosed: number | undefined;
    serverTime: number;
    cookieName?: string;
}

export const Banner: React.FC<BannerProps> = ({
    message,
    lastTimeBannerWasClosed,
    serverTime,
    cookieName = 'lastTimeBannerWasClosed',
}) => {
    const [isDismissed, setIsDismissed] = useState(false);

    const timeToKeepBannerClosed = 1000 * 60 * 60 * 24;
    if (
        isDismissed ||
        message === undefined ||
        (lastTimeBannerWasClosed !== undefined && lastTimeBannerWasClosed + timeToKeepBannerClosed > serverTime)
    ) {
        return null;
    }

    const initialClientTime = Date.now();
    const serverClientOffset = serverTime - initialClientTime;

    // The cookie keeps the banner hidden on subsequent page loads; hide it right away without
    // reloading, as a reload would abort anything in progress on the page (e.g. a submission).
    const setBannerClosed = () => {
        document.cookie = `${cookieName}=${Date.now() + serverClientOffset}; max-age=${60 * 60 * 24 * 365}`;
        setIsDismissed(true);
    };

    return (
        <div className='bg-yellow-100 border-b border-gray-400 text-yellow-700 px-4 py-2 opacity-90 flex justify-between'>
            {/* eslint-disable-next-line @typescript-eslint/naming-convention */}
            <div dangerouslySetInnerHTML={{ __html: message }} />
            <Button
                onClick={setBannerClosed}
                className='text-yellow-700'
                style={{
                    fontSize: '.7rem',
                }}
            >
                X
            </Button>
        </div>
    );
};
