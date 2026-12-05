"""Prefix FASTA headers on stdin with the sample name: >main -> >SAMPLE|main."""

import sys

sample = sys.argv[1]
for line in sys.stdin:
    if line.startswith(">"):
        sys.stdout.write(f">{sample}|{line[1:].split()[0]}\n")
    else:
        sys.stdout.write(line)
