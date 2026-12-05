import { type FC } from 'react';

import { NormalTextField } from './NormalTextField.tsx';
import { MAX_PASTED_ACCESSIONS, parseAccessionList } from '../../../utils/accessionList.ts';

type AccessionFieldProps = {
    textValue: string;
    setTextValue: (value: string) => void;
};

export const AccessionField: FC<AccessionFieldProps> = ({ textValue, setTextValue }) => {
    const parsed = parseAccessionList(textValue);
    const count = parsed.accessions.length;
    return (
        <div>
            <NormalTextField
                field={{
                    type: 'string',
                    displayName: 'Accession',
                    autocomplete: false,
                    name: 'accession',
                    notSearchable: false,
                }}
                setSomeFieldValues={([, filter]) => {
                    setTextValue(filter as string);
                }}
                fieldValue={textValue}
                multiline
            />
            <p className='text-xs text-gray-500 -mt-1 mb-1 px-1' data-testid='accession-field-hint'>
                {count <= 1
                    ? 'Paste a list to search many: one per line or comma-separated, versions are ignored.'
                    : `${count.toLocaleString('en-US')} accessions` +
                      (parsed.duplicatesRemoved > 0 ? ` (${parsed.duplicatesRemoved} duplicates ignored)` : '')}
                {parsed.truncatedFrom !== undefined && (
                    <span className='block text-red-700'>
                        Only the first {MAX_PASTED_ACCESSIONS.toLocaleString('en-US')} of{' '}
                        {parsed.truncatedFrom.toLocaleString('en-US')} are used.
                    </span>
                )}
            </p>
        </div>
    );
};
