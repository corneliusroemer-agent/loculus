import { err, ok } from 'neverthrow';

import { getSequenceDetailsTableData } from './getSequenceDetailsTableData.ts';
import { parseAccessionVersionFromString } from '../../../utils/extractAccessionVersion.ts';
import { findOrganismOfAccession } from '../../../utils/findOrganismOfAccession.ts';

export async function findOrganismAndData(accessionVersion: string) {
    const { accession } = parseAccessionVersionFromString(accessionVersion);
    const organism = await findOrganismOfAccession(accession);
    if (organism === undefined) {
        return err({ message: `${accessionVersion} not found in any organism` });
    }

    const result = await getSequenceDetailsTableData(accessionVersion, organism);
    return result.isOk()
        ? ok({ organism, result: result.value })
        : err({ message: `${organism}: '${result.error.detail}'` });
}
