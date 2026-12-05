"""Prefix FASTA headers on stdin with the sample name (>main -> >SAMPLE|main) and drop
all-N records, e.g. the serotype references of a multi-reference organism that got no reads."""

import sys

sample = sys.argv[1]
records, name = [], None
for line in sys.stdin:
    line = line.strip()
    if line.startswith(">"):
        name = line[1:].split()[0]
        records.append((name, []))
    elif records:
        records[-1][1].append(line)
for name, lines in records:
    seq = "".join(lines)
    if seq.strip("N"):
        sys.stdout.write(f">{sample}|{name}\n{seq}\n")
