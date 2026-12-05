"""Per-base depth plot (one panel per segment) from `samtools depth -a` output."""

import gzip
import sys
from collections import defaultdict

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

depth_path, out_path, sample, min_depth = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])

pos, dep = defaultdict(list), defaultdict(list)
with gzip.open(depth_path, "rt") as f:
    for line in f:
        c, p, d = line.split("\t")
        pos[c].append(int(p))
        dep[c].append(int(d))

segs = list(pos)
fig, axes = plt.subplots(len(segs), 1, figsize=(12, 2.6 * len(segs)), squeeze=False)
for ax, c in zip(axes[:, 0], segs):
    d = dep[c]
    ax.fill_between(pos[c], [max(x, 0.8) for x in d], 0.8, step="mid", color="#4477aa", linewidth=0)
    ax.axhline(min_depth, color="#cc3311", linewidth=0.8, linestyle="--", label=f"min depth {min_depth}")
    ax.set_yscale("log")
    ax.set_xlim(1, len(d))
    ax.set_ylim(0.8, max(max(d), min_depth) * 1.5)
    covered = sum(x >= min_depth for x in d) / len(d)
    mean = sum(d) / len(d)
    ax.set_title(f"{sample} {c}: mean depth {mean:,.0f}, {covered:.1%} of positions >= {min_depth}x", fontsize=10)
    ax.set_ylabel("depth")
    ax.legend(loc="lower right", fontsize=8, frameon=False)
axes[-1, 0].set_xlabel("reference position")
fig.tight_layout()
fig.savefig(out_path, dpi=110)
