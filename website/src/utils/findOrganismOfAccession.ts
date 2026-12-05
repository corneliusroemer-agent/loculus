import { getConfiguredOrganisms } from '../config.ts';
import { LapisClient } from '../services/lapisClient.ts';
import { ACCESSION_FIELD } from '../settings.ts';

const organismHasAccession = async (organism: string, accession: string) => {
    const result = await LapisClient.createForOrganism(organism).call('details', {
        accession,
        fields: [ACCESSION_FIELD],
        limit: 1,
    });
    return result.isOk() && result.value.data.length > 0;
};

/**
 * Returns the organism whose LAPIS holds the accession, or undefined.
 * Asks every organism for one field of one row, so callers can then fetch the full data from a single organism.
 */
export async function findOrganismOfAccession(
    accession: string,
    organisms: string[] = getConfiguredOrganisms().map(({ key }) => key),
    hasAccession: (organism: string, accession: string) => Promise<boolean> = organismHasAccession,
): Promise<string | undefined> {
    try {
        return await Promise.any(
            organisms.map(async (organism) => {
                if (await hasAccession(organism, accession)) {
                    return organism;
                }
                throw new Error(`${organism}: not found`);
            }),
        );
    } catch {
        return undefined;
    }
}
