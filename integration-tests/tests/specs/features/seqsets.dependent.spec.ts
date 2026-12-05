import { expect } from '@playwright/test';
import { randomUUID } from 'crypto';

import { test } from '../../fixtures/group.fixture';
import { SearchPage } from '../../pages/search.page';
import { SeqSetPage } from '../../pages/seqset.page';
import { collectAccessibleAccessions } from '../../utils/seqsetTestData';
import { parseTsv, readDownloadText } from '../../utils/download-helpers';

test.describe('SeqSet management', () => {
    test('authenticated users can create, edit, export, and delete seqsets', async ({
        page,
        groupId,
    }) => {
        test.setTimeout(120_000);
        void groupId;
        const searchPage = new SearchPage(page);
        await searchPage.ebolaSudan();

        const [focalAccession, backgroundAccession] = await collectAccessibleAccessions(searchPage);

        const seqSetPage = new SeqSetPage(page);
        const seqSetName = `SeqSet ${randomUUID().slice(0, 8)}`;
        const seqSetDescription = 'Playwright generated seqset für Zürich (ü, é)';

        await seqSetPage.gotoList();
        await expect(seqSetPage.getCreateButton()).toBeVisible();

        await seqSetPage.createSeqSet({
            name: seqSetName,
            description: seqSetDescription,
            focalAccessions: [focalAccession],
            backgroundAccessions: [backgroundAccession],
        });
        await seqSetPage.expectDetailLayout(seqSetName, seqSetDescription, '1');

        const jsonDownload = await seqSetPage.exportSeqSet('json');
        expect(jsonDownload.suggestedFilename()).toContain(seqSetName);
        // The seqset was created from unversioned accessions; the export must still list them.
        const jsonText = await readDownloadText(jsonDownload);
        const exported = JSON.stringify(JSON.parse(jsonText));
        expect(exported).toContain(focalAccession);
        expect(exported).toContain(backgroundAccession);

        const tsvDownload = await seqSetPage.exportSeqSet('tsv');
        expect(tsvDownload.suggestedFilename()).toContain(seqSetName);
        const tsvRows = parseTsv(await readDownloadText(tsvDownload));
        expect(tsvRows).toHaveLength(1);
        expect(tsvRows[0].name).toBe(seqSetName);
        expect(tsvRows[0].description).toBe(seqSetDescription);
        expect(tsvRows[0].focalAccessions).toContain(focalAccession);
        expect(tsvRows[0].backgroundAccessions).toContain(backgroundAccession);

        await seqSetPage.openDeleteDialog();
        await seqSetPage.cancelDeletion();

        const updatedSeqSetName = `${seqSetName} updated`;
        const updatedSeqSetDescription = `${seqSetDescription} (updated)`;
        await seqSetPage.editSeqSet(updatedSeqSetName, updatedSeqSetDescription);
        await seqSetPage.expectDetailLayout(updatedSeqSetName, updatedSeqSetDescription, '2');

        await seqSetPage.deleteSeqSet();
        await expect(seqSetPage.getCreateButton()).toBeVisible();
        await expect(seqSetPage.page.getByRole('cell', { name: updatedSeqSetName })).toHaveCount(0);
    });

    test('TSV export keeps a description containing a tab in one cell', async ({
        page,
        groupId,
    }) => {
        // Known issue: the export joins values with tabs without quoting them.
        test.fail();
        void groupId;
        const searchPage = new SearchPage(page);
        await searchPage.ebolaSudan();
        const [focalAccession] = await collectAccessibleAccessions(searchPage);
        const seqSetPage = new SeqSetPage(page);
        const seqSetName = `SeqSet ${randomUUID().slice(0, 8)}`;
        const seqSetDescription = 'pasted from a spreadsheet:\tcolumn two';
        await seqSetPage.gotoList();
        await seqSetPage.createSeqSet({
            name: seqSetName,
            description: seqSetDescription,
            focalAccessions: [focalAccession],
            backgroundAccessions: [],
        });
        await seqSetPage.expectDetailLayout(seqSetName, seqSetDescription, '1');
        const tsvRows = parseTsv(await readDownloadText(await seqSetPage.exportSeqSet('tsv')));
        expect(tsvRows[0].description).toBe(seqSetDescription);
    });
});
