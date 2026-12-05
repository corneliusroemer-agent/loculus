import { useEffect, useMemo, useState, type FC } from 'react';

import type { LapisSearchParameters } from './DownloadDialog/SequenceFilters.tsx';
import { lapisClientHooks } from '../../services/serviceHooks.ts';
import { buildAccessionMatchReport, formatAccessionMatchReport } from '../../utils/accessionList.ts';
import { Button } from '../common/Button';

type AccessionMatchReportProps = {
    lapisUrl: string;
    lapisSearchParameters: LapisSearchParameters;
};

/** For a search by a list of accessions, says how many of them are in the results and lists the others. */
export const AccessionMatchReport: FC<AccessionMatchReportProps> = ({ lapisUrl, lapisSearchParameters }) => {
    const requested = useMemo(
        () => (Array.isArray(lapisSearchParameters.accession) ? (lapisSearchParameters.accession as string[]) : []),
        [lapisSearchParameters],
    );
    const aggregatedHook = lapisClientHooks(lapisUrl).useAggregated();
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (requested.length < 2) return;
        setCopied(false);
        aggregatedHook.mutate({ ...lapisSearchParameters, fields: ['accession'] });
    }, [lapisSearchParameters, requested.length]);

    if (requested.length < 2 || aggregatedHook.data === undefined) return null;

    const found = aggregatedHook.data.data.map((row) => String(row.accession));
    const report = buildAccessionMatchReport(requested, found);
    const allFound = report.notFound.length === 0;

    return (
        <div
            className={`text-sm mb-2 px-3 py-2 rounded border ${allFound ? 'border-green-300 bg-green-50' : 'border-amber-300 bg-amber-50'}`}
            data-testid='accession-match-report'
        >
            {formatAccessionMatchReport(report)}
            {!allFound && (
                <Button
                    className='ml-2 underline text-primary-700 hover:text-primary-500'
                    onClick={() => {
                        void navigator.clipboard.writeText(report.notFound.join('\n')).then(() => setCopied(true));
                    }}
                >
                    {copied ? 'Copied' : 'Copy not found'}
                </Button>
            )}
        </div>
    );
};
