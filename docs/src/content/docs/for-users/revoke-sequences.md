---
title: Revoke sequences
---

Sequences can be revoked if they contain errors that cannot be corrected.

Note that revoking a sequence **does not delete it**. While it will not turn up in default searches, and will be clearly marked as revoked, it will still be publicly visible.

## How to revoke a sequence

Revocation can only be done by members of the group that originally submitted that sequence.

- Find the sequence you would like to revoke via searching the main database, or by viewing your submitted sequences.
  (Go to 'Submit' and 'View sequences').
- Scroll to the bottom of the sequence page and find the 'Revoke this sequence' button in the bottom-left corner.
- Confirm you want to revoke the sequence.

The sequence is now revoked.

### API

Revocation can also be requested through the HTTP API. You will need to:

1. To identify the URL to the backend of the Loculus instance, see [Where are the APIs?](../../introduction/api-overview/#where-are-the-apis).
2. Retrieve an authentication JSON web token: see the [Authenticating via API guide](../authenticate-via-api/).
3. Send a POST request:
   - The API path to use is: `<Backend URL>/<organism>/revoke`
   - The header should contain
     - `Authorization: Bearer <authentication-token>`
     - `Content-Type: application/json`
   - The request body should be JSON with an `accessions` key, listing the Loculus [accession numbers](../../reference/glossary/#accession) to revoke. Optionally, a `versionComment` with the reason for the revocation can be included.

Below you can see an example of revoking a sequence through the API with cURL:

```
curl -X 'POST' \
  '<Backend URL>/<organism>/revoke' \
  -H 'accept: application/json' \
  -H 'Authorization: Bearer <authentication token>' \
  -H 'Content-Type: application/json' \
  -d '{"accessions": ["<accession>"], "versionComment": "<reason for revocation>"}'
```

The request only succeeds if you are a member of the group that submitted the sequence, and the latest version of each accession has been released and is not itself a revocation. If any of the accessions cannot be revoked, the whole request fails and none of them are revoked.

The response lists the accession and version of each revocation created. Revoking creates a new version of the sequence entry which is staged for approval: you will have to approve the revocation before it is released. You can see how to do this [here](../approve-submissions/).

## How to restore a revoked sequence

A revoked sequence can be restored by adding a new version which is no longer marked as revoked.

- Find the revoked sequence you would like to restore by viewing your submitted sequences.
  (Go to 'Submit' and 'View sequences').
- Scroll to the bottom of the page for the revoked sequence and find the 'Restore this sequence' button in the bottom-left corner.
- Review the data, which is pre-filled from the latest version before the revocation, and submit it as you would a [revision](../revise-sequences/).
- Approve the new version to release it.

The sequence is now restored.
