# Test files for agent preview PRs (synthetic data)

All files are synthetic, made for testing; no real samples or people.

## review-at-scale/ (west-nile, 200 entries)
`metadata.tsv` + `sequences.fasta`. Submit as west-nile, then open the review page. Planted mistakes: country `Untied States`/`Brasil` (50), non-integer `depthOfCoverage` (80), future collection dates (20), misspelled host (28).

## submission-preflight/ (pick on the submit page; the panel lists problems before upload)
- `metadata.tsv` + `sequences.fasta` (west-nile): dates `13/02/2024`, instrument `MiSeq`, an unknown column `Collection device`, FASTA headers with a `WNV/` prefix the TSV lacks.
- `double-gzipped.fasta.gz`: gzipped twice.
- `renamed-zip.fasta`: a ZIP archive with a .fasta name.
- `cchf-metadata.tsv` + `cchf-sequences.fasta` (or `.fasta.gz`): multi-segment IDs `_L/_M/_S` without a `fastaIds` column.
