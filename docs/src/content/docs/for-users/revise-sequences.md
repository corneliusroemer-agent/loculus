---
title: Revise sequences
---

Sequences can be corrected or updated after they have been submitted to Loculus. Submitting these changes ("revisions") will cause the [version](../../reference/glossary/#version) of the sequence to be incremented, and previous versions of the metadata and sequence data can always be accessed via previous version numbers.

The process of submitting revisions is very similar to original submission. The main difference is that you must provide an `accession` column in the metadata file, which contains the Loculus [accession number(s)](../../reference/glossary/#accession) assigned when the sequences were submitted originally.

## Downloading originally submitted data for revision

If you no longer have the original files you submitted, you can download them from Loculus. Note that Loculus stores your originally submitted data separately from the processed data shown on the website, so this download gives you the exact data you need for revisions.

1. Navigate to your group's **Released sequences** page
2. Filter or select specific sequences you want to revise
3. Click the **Download originally submitted data** button on the top-right.

This downloads a zip file containing:

- `metadata.tsv` - your original metadata with an `accession` column already included
- `sequences.fasta` - your original unaligned sequences (if the organism supports sequence files)

You can then edit these files as needed and resubmit them as a revision. The download is limited to 500 sequences at a time.

## Preparing the metadata file

The metadata file should include all the metadata fields that were originally included, **both** those that you wish to update and that should remain the same. (Not including a metadata column will set its value to 'empty'.)

The metadata file should only have rows of data for the sequences in the FASTA file. It needs to include an `accession` column, which includes the Loculus accessions assigned at initial submission. You should also include the `id` column, which will match the sequence ids in your FASTA file. (In the case of segmented organisms, the FASTA ids will additionally contain segment suffix, e.g. `_L` for segment L)

## Preparing the FASTA file

Create a FASTA file that contains only the sequences you'd like to revise, with whatever changes you'd like to make. There is no reason to edit the sequence names in the FASTA file, as long as they still match those in your metadata file.

Even if you are not revising the sequence, you must provide a FASTA file that matches the metadata file you are uploading. It should only contain the sequences that are in the metadata file (if this is fewer than your original submission), and does not otherwise need to be edited.

## Submitting the revision

To submit a revision, navigate to the `Submit` section of the Loculus website using the link in the top-right corner of the website. Select the correct organism if requested, or ensure you're submitting to the correct organism database via the drop-down on the top-left of the website.

Just as with an original submission, drag and drop (or select) the files where you have made the appropriate revisions. Click 'Upload' and proceed through the confirmation steps.

You will be directed to the same processing page as you're taken to during initial submission, where you can view the sequences and their changes before releasing them. Once released, these changes will appear in the database after a few minutes, with the version numbers incremented.

### API

Revisions can also be submitted programmatically, using the same metadata and FASTA files as described above. To submit a revision through the HTTP API you will need to:

1. To identify the URL to the backend of the Loculus instance, see [Where are the APIs?](../../introduction/api-overview/#where-are-the-apis).
2. Retrieve an authentication JSON web token: see the [Authenticating via API guide](../authenticate-via-api/).
3. Send a POST request:
   - The API path to use is: `<Backend URL>/<organism>/revise`
   - The header should contain
     - `Authorization: Bearer <authentication-token>`
     - `Content-Type: multipart/form-data`
   - The request body should contain the metadata TSV under the key `metadataFile` — it must include the `accession` column as described above — and, if the organism supports sequence files, the FASTA file under the key `sequenceFile`.

Below you can see an example of submitting a revision to the API with cURL:

```
curl -X 'POST' \
  '<Backend URL>/<organism>/revise' \
  -H 'accept: application/json' \
  -H 'Authorization: Bearer <authentication token>' \
  -H 'Content-Type: multipart/form-data' \
  -F 'metadataFile=@<metadata file name>' \
  -F 'sequenceFile=@<fasta file name>'
```

In contrast to submitting new sequences, no group ID or data use terms are specified: a revision stays in the group that made the original submission, and keeps the data use terms of that submission. You can only revise sequences that your group submitted, whose latest version has been released.

The response lists the accession, new version and submission ID of each revised sequence entry. As with revisions submitted through the website, the revised data will now be processed, and you will have to approve the new versions before they are finalized. You can see how to do this [here](../approve-submissions/).
