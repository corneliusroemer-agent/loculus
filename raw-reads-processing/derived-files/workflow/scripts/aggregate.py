"""One TSV row per sample from the summary.json files."""

import json
import sys

out, paths = sys.argv[1], sys.argv[2:]
cols = ["sample", "accession", "organism", "read_source", "instrument", "reads_before", "bases_before",
        "mapping_rate", "mean_depth", "consensus_n_fraction", "snp", "ins", "del", "ambiguous", "reads_resolve_submitted_n", "reads_lack_submitted_base",
        "bam_full_mb", "bam_view_mb", "cpu_wall_s_total", "max_rss_mb"]
with open(out, "w") as f:
    f.write("\t".join(cols) + "\n")
    for p in paths:
        s = json.load(open(p))
        d = {k: 0 for k in ("snp", "ins", "del", "ambiguous", "reads_resolve_submitted_n", "reads_lack_submitted_base")}
        for seg in s["diff_vs_submitted"].values():
            for k in d:
                d[k] += seg.get(k, 0)
        b = s["bench"]
        row = dict(s, **d)
        row["mapping_rate"] = f"{s['mapping_rate']:.3f}" if s["mapping_rate"] is not None else ""
        row["bam_full_mb"] = f"{s['bytes']['bam_full'] / 1e6:.1f}"
        row["bam_view_mb"] = f"{s['bytes']['bam_view'] / 1e6:.1f}"
        row["cpu_wall_s_total"] = f"{sum(v['s'] for k, v in b.items() if k != 'download'):.0f}"
        row["max_rss_mb"] = f"{max((v['max_rss_mb'] or 0) for v in b.values()):.0f}"
        f.write("\t".join(str(row.get(c, "")) for c in cols) + "\n")
