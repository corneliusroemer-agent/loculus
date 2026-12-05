import { type FC, useState } from 'react';

import { BaseDialog } from '../common/BaseDialog';
import { Button } from '../common/Button';

type MetadataValue = string | number | boolean | null | undefined;

export type InsdcDepositionStatus = 'notDeposited' | 'inProgress' | 'deposited';

export type InsdcDepositionInfo = {
    status: InsdcDepositionStatus;
    bioprojectAccession?: string;
    biosampleAccession?: string;
    rawReadsAccessions: string[];
    insdcAccessions: string[];
};

/** Fields the deposition pipeline writes back; `insdcAccessionFull` is suffixed with `_<segment>` for multi-segment organisms. */
export const isInsdcDepositionField = (name: string): boolean =>
    name === 'insdcAccessionFull' ||
    name.startsWith('insdcAccessionFull_') ||
    name === 'bioprojectAccession' ||
    name === 'biosampleAccession' ||
    name === 'insdcRawReadsAccession';

const asNonEmptyString = (value: MetadataValue): string | undefined =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

const splitAccessions = (value: MetadataValue): string[] =>
    (asNonEmptyString(value) ?? '')
        .split(',')
        .map((it) => it.trim())
        .filter((it) => it !== '');

/**
 * Derives the INSDC deposition state from fields the deposition pipeline writes back as external metadata.
 * Multi-segment organisms have one `insdcAccessionFull_<segment>` field per segment.
 */
export const getInsdcDepositionInfo = (metadata: Record<string, MetadataValue>): InsdcDepositionInfo => {
    const insdcAccessions = Object.entries(metadata)
        .filter(([key]) => key === 'insdcAccessionFull' || key.startsWith('insdcAccessionFull_'))
        .flatMap(([, value]) => splitAccessions(value));
    const bioprojectAccession = asNonEmptyString(metadata.bioprojectAccession);
    const biosampleAccession = asNonEmptyString(metadata.biosampleAccession);
    const rawReadsAccessions = splitAccessions(metadata.insdcRawReadsAccession);

    let status: InsdcDepositionStatus = 'notDeposited';
    if (insdcAccessions.length > 0) {
        status = 'deposited';
    } else if (bioprojectAccession !== undefined || biosampleAccession !== undefined) {
        status = 'inProgress';
    }
    return { status, bioprojectAccession, biosampleAccession, rawReadsAccessions, insdcAccessions };
};

const statusLabel: Record<InsdcDepositionStatus, string> = {
    notDeposited: 'Not (yet) available in INSDC',
    inProgress: 'Deposition in progress: project/sample registered, sequence accession pending',
    deposited: 'Available in INSDC',
};

const enaLink = (accession: string) => `https://www.ebi.ac.uk/ena/browser/view/${accession}`;

const AccessionRow: FC<{ label: string; accessions: string[] }> = ({ label, accessions }) => (
    <tr>
        <th className='whitespace-nowrap'>{label}</th>
        <td>
            {accessions.length === 0
                ? '-'
                : accessions.map((accession, index) => (
                      <span key={accession}>
                          {index > 0 && ', '}
                          <a href={enaLink(accession)} target='_blank' rel='noopener noreferrer' className='underline'>
                              {accession}
                          </a>
                      </span>
                  ))}
        </td>
    </tr>
);

export const InsdcDepositionModal: FC<{ metadata: Record<string, MetadataValue> }> = ({ metadata }) => {
    const [isOpen, setIsOpen] = useState(false);
    const info = getInsdcDepositionInfo(metadata);

    return (
        <>
            <Button className='underline' onClick={() => setIsOpen(true)}>
                (INSDC status)
            </Button>
            <BaseDialog
                title='INSDC deposition'
                isOpen={isOpen}
                onClose={() => setIsOpen(false)}
                fullWidth={false}
                className='max-w-xl'
            >
                <p className='mb-3 text-sm'>{statusLabel[info.status]}</p>
                <table className='w-full text-sm [&_:where(th,td)]:px-3 [&_:where(th,td)]:py-2 [&_:where(th,td)]:text-left [&_th]:font-semibold [&_tr]:border-t [&_tr]:border-base-200'>
                    <tbody>
                        <AccessionRow
                            label='BioProject'
                            accessions={info.bioprojectAccession !== undefined ? [info.bioprojectAccession] : []}
                        />
                        <AccessionRow
                            label='BioSample'
                            accessions={info.biosampleAccession !== undefined ? [info.biosampleAccession] : []}
                        />
                        <AccessionRow label='Raw reads' accessions={info.rawReadsAccessions} />
                        <AccessionRow label='Sequence' accessions={info.insdcAccessions} />
                    </tbody>
                </table>
            </BaseDialog>
        </>
    );
};
