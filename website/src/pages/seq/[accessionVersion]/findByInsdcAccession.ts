import { getConfiguredOrganisms, getSchema } from '../../../config.ts';
import { LapisClient } from '../../../services/lapisClient.ts';
import { ACCESSION_VERSION_FIELD } from '../../../settings.ts';
import { versionStatuses } from '../../../types/lapis.ts';
import { insdcLookups } from '../../../utils/insdcAccession.ts';

export type InsdcMatch = {
    organism: string;
    organismDisplayName: string;
    accessionVersion: string;
    field: string;
    insdcAccession: string;
};

async function lookup(input: string, useBase: boolean): Promise<InsdcMatch[]> {
    const requests = getConfiguredOrganisms().flatMap(({ key, displayName }) =>
        insdcLookups(input, getSchema(key).metadata, useBase).map(async ({ field, value }) => {
            const result = await LapisClient.createForOrganism(key).getDetails({
                [field]: value,
                versionStatus: versionStatuses.latestVersion,
                fields: [ACCESSION_VERSION_FIELD, field],
            });
            return result.match(
                ({ data }) =>
                    data.map((row) => ({
                        organism: key,
                        organismDisplayName: displayName,
                        accessionVersion: String(row[ACCESSION_VERSION_FIELD]),
                        field,
                        insdcAccession: String(row[field]),
                    })),
                () => [],
            );
        }),
    );
    const matches = (await Promise.all(requests)).flat();
    const unique = new Map(matches.map((match) => [match.accessionVersion, match]));
    return [...unique.values()];
}

/**
 * Finds the latest versions of entries whose INSDC accession is `input`. A versioned input that matches
 * nothing falls back to the unversioned accession, since INSDC versions move on independently.
 */
export async function findByInsdcAccession(input: string): Promise<{ matches: InsdcMatch[]; versionIgnored: boolean }> {
    const exact = await lookup(input, false);
    if (exact.length > 0 || !input.includes('.')) {
        return { matches: exact, versionIgnored: false };
    }
    const byBase = await lookup(input, true);
    return { matches: byBase, versionIgnored: byBase.length > 0 };
}
