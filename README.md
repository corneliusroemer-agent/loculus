# Test files for agent preview PRs (synthetic data)

All files are synthetic, made for testing; no real samples or people.

## review-at-scale/ (west-nile, 200 entries)
`metadata.tsv` + `sequences.fasta`. Submit as west-nile, then open the review page. Planted mistakes: country `Untied States`/`Brasil` (50), non-integer `depthOfCoverage` (80), future collection dates (20), misspelled host (28).

## submission-preflight/ (pick on the submit page; the panel lists problems before upload)
- `metadata.tsv` + `sequences.fasta` (west-nile): dates `13/02/2024`, instrument `MiSeq`, an unknown column `Collection device`, FASTA headers with a `WNV/` prefix the TSV lacks.
- `double-gzipped.fasta.gz`: gzipped twice.
- `renamed-zip.fasta`: a ZIP archive with a .fasta name.
- `cchf-metadata.tsv` + `cchf-sequences.fasta` (or `.fasta.gz`): multi-segment IDs `_L/_M/_S` without a `fastaIds` column.

## Prepare a preview

`prepare-preview.py` does the whole setup on a preview (log in as `testuser` / `testuser`, create the group `agent-preview-seed`, submit, wait, approve) and prints the page to open. It needs [uv](https://docs.astral.sh/uv/); Mac or Linux.

```sh
uv run https://raw.githubusercontent.com/corneliusroemer-agent/loculus/sprint/test-files-previews/prepare-preview.py <scenario> <preview-name>
```

`<preview-name>` is the preview's subdomain, e.g. `agent-preview-review-at-s`. The backend (`backend-<name>.loculus.org`), Keycloak (`authentication-<name>.loculus.org`) and LAPIS (`lapis-<name>.loculus.org`) hosts are derived from it and checked.

| scenario | what it does |
|---|---|
| `review` | submits `review-at-scale/`, waits for processing, prints the review page URL |
| `released` | as `review`, then approves every entry without errors and waits until they are visible in LAPIS (up to `--timeout` minutes, default 15); prints the released-sequences page URL |
| `preflight` | downloads `submission-preflight/` into `./preflight-files/` and prints the submit page URL; nothing is submitted |
| `raw-reads` | West Nile only: submits three entries with raw reads from ENA (`ERR15364089`, `SRR17262060`, `SRR33219787`, about 220 MB in total) and the matching public sequences; prints the entry URLs |
| `pending` | submits 5 entries from `review-at-scale/` (4 clean, 1 with country `Untied States`), waits for processing and leaves them unapproved; prints the search page, where the pending-approval banner shows |

`--if-unseeded` makes it safe to run after every deploy: it exits 0 with "already seeded" if testuser's `agent-preview-seed` group already has entries, and with "not ready" if the preview is down or answers 5xx.
