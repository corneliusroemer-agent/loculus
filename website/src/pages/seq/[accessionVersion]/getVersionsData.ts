import { err, ok } from 'neverthrow';

import { LapisClient } from '../../../services/lapisClient.ts';
import { findOrganismOfAccession } from '../../../utils/findOrganismOfAccession.ts';

export const getVersionsData = async (accession: string) => {
    const organism = await findOrganismOfAccession(accession);
    if (organism === undefined) {
        return { versionListResult: err('Sequence not found'), organism };
    }

    const versionListResult = (
        await LapisClient.createForOrganism(organism).getAllSequenceEntryHistoryForAccession(accession)
    )
        .mapErr((error) => error.detail)
        .andThen((result) => (result.length > 0 ? ok(result) : err('Sequence not found')));
    return { versionListResult, organism };
};
