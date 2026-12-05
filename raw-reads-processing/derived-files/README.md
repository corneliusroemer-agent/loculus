# Derived files from raw reads (experiment)

A small Snakemake workflow that takes the raw reads attached to a Pathoplexus/Loculus entry and produces files for quick inspection:

- fastp QC report and trimmed reads (trimmed reads are temporary);
- reads mapped to the organism's reference (minimap2 `sr` for short reads, `map-ont` for Nanopore), sorted BAM + index;
- a downsampled BAM (~200x per 500 bp window, low-coverage windows kept whole) small enough to download and open in IGV or igv.js;
- per-base depth (`samtools depth -a`), `samtools coverage` summary and a coverage plot;
- a read-based consensus (`samtools consensus`, simple mode, depth >= 10, 75% agreement, MAPQ/BQ >= 20; N below that);
- the differences between that consensus and the submitted assembly, in submitted coordinates, split into real disagreements (SNPs, indels) and ambiguity (N on one side);
- a static `igv.html` per sample and a `summary.tsv` across samples with QC numbers, step runtimes and peak memory.

The reference and the submitted assembly come from the organism's LAPIS instance, so any Pathoplexus organism works, including segmented ones (one contig per segment).

## Run

```sh
micromamba create -f environment.yml && micromamba activate raw-reads-derived
snakemake -s workflow/Snakefile --cores 8 --config samples=config/samples.example.tsv
```

`config/samples.example.tsv` has one row per sample: `sample`, `accession` (Pathoplexus `accession.version`; organism looked up if empty), `organism`, `runs` (INSDC run accessions). Reads are taken from the entry's uploaded raw-read files if it has any, else from its `insdcRawReadsAccession` at ENA, else from `runs`. With only `organism` + `runs` there is no submitted assembly to compare with.

Look at one sample:

```sh
python -m http.server -d results/PP_0083WS5.1 8000   # igv.js needs range requests
open http://localhost:8000/igv.html
```

Options (`--config key=value`): `threads` (8), `min_depth` (10), `call_fract` (0.75), `view_depth` (200).

The workflow does no dehosting. Its BAMs keep only reads that map to the pathogen reference, so they carry far fewer host reads than the input, but trimmed reads keep everything; run it after the human-read screen.
