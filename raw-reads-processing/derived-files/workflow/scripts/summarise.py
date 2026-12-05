"""Collect per-sample QC, sizes and step benchmarks (wall s, max RSS) into summary.json."""

import csv
import glob
import json
import os
import sys

sample, out = sys.argv[1], sys.argv[2]
d = f"results/{sample}"
info = json.load(open(f"{d}/info.json"))
fp = json.load(open(f"{d}/fastp.json"))["summary"]
diff = json.load(open(f"{d}/diff_vs_submitted.json"))

mapped = 0
for line in open(f"{d}/flagstat.txt"):
    if "primary mapped" in line:
        mapped = int(line.split()[0])
reads_after = fp["after_filtering"]["total_reads"]

cov = list(csv.DictReader(open(f"{d}/coverage.tsv"), delimiter="\t"))
ref_len = sum(int(r["endpos"]) for r in cov)
mean_depth = sum(float(r["meandepth"]) * int(r["endpos"]) for r in cov) / ref_len

cons_seq = "".join(l.strip() for l in open(f"{d}/consensus.fasta") if not l.startswith(">"))

bench = {}
for p in sorted(glob.glob(f"{d}/bench/*.tsv")):
    row = next(csv.DictReader(open(p), delimiter="\t"))
    bench[os.path.basename(p)[:-4]] = {"s": float(row["s"]), "max_rss_mb": float(row["max_rss"]) if row["max_rss"] != "NA" else None}


def size(p):
    return os.path.getsize(p) if os.path.exists(p) else None


summary = {
    "sample": sample,
    "accession": info.get("accession"),
    "organism": info["organism"],
    "read_source": info.get("read_source"),
    "instrument": info.get("instrument"),
    "reads_before": fp["before_filtering"]["total_reads"],
    "bases_before": fp["before_filtering"]["total_bases"],
    "reads_after_trim": reads_after,
    "q30_after": fp["after_filtering"].get("q30_rate"),
    "mapped_reads": mapped,
    "mapping_rate": mapped / reads_after if reads_after else None,
    "reference_length": ref_len,
    "mean_depth": round(mean_depth, 1),
    "consensus_length": len(cons_seq),
    "consensus_n_fraction": round(cons_seq.count("N") / max(len(cons_seq), 1), 4),
    "diff_vs_submitted": diff,
    "bytes": {
        "reads_in": None,
        "bam_full": size(f"work/{sample}/aligned.bam"),
        "bam_view": size(f"{d}/view.bam"),
        "depth_tsv_gz": size(f"{d}/depth.tsv.gz"),
        "consensus": size(f"{d}/consensus.fasta"),
        "coverage_png": size(f"{d}/coverage.png"),
    },
    "bench": bench,
}
json.dump(summary, open(out, "w"), indent=2)
