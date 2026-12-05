"""Resolve one sample to: reference FASTA, submitted assembly FASTA, read URLs.

A sample is either a Pathoplexus accession (organism looked up across instances)
or an organism plus INSDC run accessions. Stdlib only.
"""

import argparse
import json
import sys
import urllib.parse
import urllib.request

LAPIS = "https://lapis.pathoplexus.org"
# All Pathoplexus organisms (2026-12); pass --organism for other Loculus instances.
ORGANISMS = [
    "mpox", "dengue", "rsv-a", "rsv-b", "measles", "hmpv", "west-nile", "ebola-zaire",
    "ebola-sudan", "ebola-bdbv", "marburg", "cchf", "andv", "zika", "chikungunya", "yellow-fever",
]
LONG_READ_WORDS = ("nanopore", "minion", "gridion", "promethion", "pacbio", "sequel")


def get(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=120) as r:
        return r.read()


def get_json(url: str):
    return json.loads(get(url))


def lapis_details(organism: str, accession_version: str) -> dict | None:
    q = urllib.parse.urlencode({"accessionVersion": accession_version})
    data = get_json(f"{LAPIS}/{organism}/sample/details?{q}")["data"]
    return data[0] if data else None


def find_organism(accession_version: str) -> tuple[str, dict]:
    for org in ORGANISMS:
        row = lapis_details(org, accession_version)
        if row:
            return org, row
    sys.exit(f"{accession_version}: not found in any Pathoplexus organism")


def ena_runs(run_accessions: list[str]) -> list[dict]:
    out = []
    for run in run_accessions:
        q = urllib.parse.urlencode({
            "accession": run, "result": "read_run",
            "fields": "run_accession,fastq_ftp,fastq_bytes,instrument_platform,instrument_model,library_layout",
            "format": "json",
        })
        rows = get_json(f"https://www.ebi.ac.uk/ena/portal/api/filereport?{q}")
        if not rows:
            sys.exit(f"{run}: no ENA read_run record")
        out.extend(rows)
    return out


def write_reference(organism: str, path: str) -> list[str]:
    segs = get_json(f"{LAPIS}/{organism}/sample/referenceGenome")["nucleotideSequences"]
    with open(path, "w") as f:
        for s in segs:
            f.write(f">{s['name']}\n{s['sequence']}\n")
    return [s["name"] for s in segs]


def write_submitted(organism: str, segments: list[str], accession_version: str, path: str) -> bool:
    q = urllib.parse.urlencode({"accessionVersion": accession_version})
    chunks = []
    for seg in segments:
        suffix = "" if segments == ["main"] else f"/{seg}"
        fasta = get(f"{LAPIS}/{organism}/sample/unalignedNucleotideSequences{suffix}?{q}").decode()
        if fasta.strip():
            body = "".join(fasta.splitlines()[1:])
            chunks.append(f">{seg}\n{body}\n")
    with open(path, "w") as f:
        f.writelines(chunks)
    return bool(chunks)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", required=True)
    ap.add_argument("--accession", default="", help="Pathoplexus accession.version")
    ap.add_argument("--organism", default="")
    ap.add_argument("--runs", default="", help="comma-separated INSDC run accessions")
    ap.add_argument("--reference", required=True)
    ap.add_argument("--submitted", required=True)
    ap.add_argument("--info", required=True)
    a = ap.parse_args()

    info = {"sample": a.sample, "accession": a.accession or None}
    row = None
    if a.accession:
        if a.organism:
            organism, row = a.organism, lapis_details(a.organism, a.accession)
        else:
            organism, row = find_organism(a.accession)
        if row is None:
            sys.exit(f"{a.accession}: not found in {organism}")
    else:
        organism = a.organism
        if not organism or not a.runs:
            sys.exit("need --accession, or --organism plus --runs")
    info["organism"] = organism

    instrument = ""
    reads: list[str] = []
    runs = [r for r in a.runs.split(",") if r]
    if row is not None:
        instrument = row.get("sequencingInstrument") or ""
        files = json.loads(row["rawReads"]) if row.get("rawReads") else []
        if files and not runs:
            # Files the submitter uploaded to Pathoplexus (dehosted by the submitter).
            reads = [f["url"] for f in sorted(files, key=lambda f: f["name"])]
            info["read_source"] = "pathoplexus-file-upload"
        elif not runs and row.get("insdcRawReadsAccession"):
            runs = row["insdcRawReadsAccession"].split(",")
    if not reads:
        if not runs:
            sys.exit(f"{a.sample}: no raw reads attached and no runs given")
        ena = ena_runs(runs)
        for r in ena:
            reads.extend("https://" + u for u in r["fastq_ftp"].split(";") if u)
        instrument = instrument or ena[0].get("instrument_model", "")
        info["read_source"] = "ena:" + ",".join(runs)
    # ENA lists an unpaired _0/plain file before _1/_2 for some runs; keep the pair.
    paired = [u for u in reads if u.endswith(("_1.fastq.gz", "_2.fastq.gz"))]
    if len(paired) == 2:
        reads = paired
    info["read_urls"] = reads
    info["instrument"] = instrument
    info["long_reads"] = any(w in instrument.lower() for w in LONG_READ_WORDS)

    info["segments"] = write_reference(organism, a.reference)
    info["has_submitted"] = (
        write_submitted(organism, info["segments"], a.accession, a.submitted)
        if a.accession else False
    )
    if not info["has_submitted"]:
        open(a.submitted, "w").close()
    with open(a.info, "w") as f:
        json.dump(info, f, indent=2)


if __name__ == "__main__":
    main()
