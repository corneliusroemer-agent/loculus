import Papa from 'papaparse';

import type { SeqSet, SeqSetRecord } from '../../types/seqSetCitation';
import { serializeSeqSetRecords } from '../../utils/parseAccessionInput';

/** One header row and one data row; values containing tabs, quotes or line breaks are quoted, null is empty. */
export const seqSetToTsv = (seqSet: SeqSet, seqSetRecords: SeqSetRecord[]): string => {
    const headers = [...Object.keys(seqSet), 'focalAccessions', 'backgroundAccessions'];
    const values = [
        ...Object.values(seqSet),
        serializeSeqSetRecords(seqSetRecords, true),
        serializeSeqSetRecords(seqSetRecords, false),
    ];
    return Papa.unparse([headers, values], { delimiter: '\t', newline: '\r\n' });
};
