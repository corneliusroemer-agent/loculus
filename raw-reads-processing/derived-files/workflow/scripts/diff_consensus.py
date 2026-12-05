"""Compare the read-derived consensus with the submitted assembly.

Aligns each consensus segment to the submitted segment of the same name with
minimap2 (asm5, --cs=long) and lists every difference in submitted coordinates.
A difference where either side is N or another ambiguity code is "ambiguous"
(coverage or calling, not a real disagreement); the rest are "snp", "ins"
(bases in the consensus, not in the submission) and "del".
"""

import json
import re
import subprocess
import sys
import tempfile

submitted_path, consensus_path, tsv_path, json_path = sys.argv[1:5]
ACGT = set("ACGT")


def read_fasta(path):
    seqs, name = {}, None
    for line in open(path):
        line = line.strip()
        if line.startswith(">"):
            name = line[1:].split("|")[-1].split()[0]
            seqs[name] = []
        elif name:
            seqs[name].append(line)
    return {k: "".join(v).upper() for k, v in seqs.items()}


sub, cons = read_fasta(submitted_path), read_fasta(consensus_path)
rows, per_seg = [], {}
for seg, c in cons.items():
    s = sub.get(seg)
    stats = {"consensus_length": len(c), "consensus_n": c.count("N")}
    per_seg[seg] = stats
    if not s:
        stats["submitted"] = False
        continue
    stats.update(submitted=True, submitted_length=len(s), submitted_n=s.count("N"))
    with tempfile.NamedTemporaryFile("w", suffix=".fa") as fs, tempfile.NamedTemporaryFile("w", suffix=".fa") as fc:
        fs.write(f">s\n{s}\n"); fs.flush()
        fc.write(f">c\n{c}\n"); fc.flush()
        paf = subprocess.run(
            ["minimap2", "-c", "-x", "asm5", "--cs=long", "--secondary=no", fs.name, fc.name],
            capture_output=True, text=True, check=True,
        ).stdout.splitlines()
    if not paf:
        stats["aligned"] = False
        continue
    # minimap2 splits the alignment at long N runs; keep a colinear, non-overlapping
    # set of blocks, largest first, and report what lies between them separately.
    blocks = []
    for f in sorted((l.split("\t") for l in paf), key=lambda f: -int(f[9])):
        q0, q1, t0, t1 = int(f[2]), int(f[3]), int(f[7]), int(f[8])
        if f[4] != "+":
            continue
        if all((t1 <= b[2] and q1 <= b[0]) or (t0 >= b[3] and q0 >= b[1]) for b in blocks):
            blocks.append((q0, q1, t0, t1, next(x[5:] for x in f[12:] if x.startswith("cs:Z:"))))
    blocks.sort(key=lambda b: b[2])
    counts = {"snp": 0, "ambiguous": 0, "ins": 0, "del": 0, "ins_bases": 0, "del_bases": 0,
              "blocks": len(blocks), "between_blocks_submitted_bases": 0, "between_blocks_submitted_n": 0}
    stats.update(aligned=True, submitted_aligned_from=blocks[0][2] + 1, submitted_aligned_to=blocks[-1][3])
    ops = []
    for i, (q0, q1, t0, t1, cs) in enumerate(blocks):
        if i:
            gap = s[blocks[i - 1][3]:t0]
            counts["between_blocks_submitted_bases"] += len(gap)
            counts["between_blocks_submitted_n"] += gap.count("N")
            if gap:
                rows.append((seg, blocks[i - 1][3] + 1, "unaligned", f"{len(gap)}bp/{gap.count('N')}N",
                             f"{q0 - blocks[i - 1][1]}bp/{c[blocks[i - 1][1]:q0].count('N')}N"))
        ops.append((t0, re.findall(r"([=*+\-~])([a-zA-Z0-9]+)", cs)))
    for pos, block_ops in ops:  # pos: 0-based position in submitted
        for op, val in block_ops:
            if op == "=":
                pos += len(val)
            elif op == "*":
                ref_b, alt_b = val[0].upper(), val[1].upper()
                kind = "snp" if ref_b in ACGT and alt_b in ACGT else "ambiguous"
                counts[kind] += 1
                if kind == "ambiguous":
                    side = "reads_resolve_submitted_n" if alt_b in ACGT else "reads_lack_submitted_base"
                    counts[side] = counts.get(side, 0) + 1
                rows.append((seg, pos + 1, kind, ref_b, alt_b))
                pos += 1
            elif op in "+-":
                kind = "ins" if op == "+" else "del"
                if set(val.upper()) <= {"N"}:
                    kind = f"ambiguous_{kind}"  # an N run on one side only: masking, not a disagreement
                counts[kind] = counts.get(kind, 0) + 1
                counts[f"{kind}_bases"] = counts.get(f"{kind}_bases", 0) + len(val)
                if op == "+":
                    rows.append((seg, pos, kind, "-", val.upper()))
                else:
                    rows.append((seg, pos + 1, kind, val.upper(), "-"))
                    pos += len(val)
    stats.update(counts)

with open(tsv_path, "w") as f:
    f.write("segment\tsubmitted_pos\tkind\tsubmitted\tconsensus\n")
    for r in rows:
        f.write("\t".join(map(str, r)) + "\n")
with open(json_path, "w") as f:
    json.dump(per_seg, f, indent=2)
