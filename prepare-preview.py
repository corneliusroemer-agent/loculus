#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.9"
# dependencies = ["requests"]
# ///
"""Prepare a Loculus preview for manual testing (synthetic / public data only).

usage: prepare-preview.py <scenario> <preview-name> [--if-unseeded] [--timeout MIN]

scenarios
  review     create a group, submit review-at-scale/ (200 west-nile entries with planted mistakes),
             wait for processing, print the review page URL
  released   same, then approve every entry without errors and wait until they are released
  preflight  download submission-preflight/ files into ./preflight-files/, print the submit page URL
  raw-reads  submit three West Nile entries with raw reads (ENA) and sequences (Pathoplexus LAPIS)
  pending    submit 5 entries from review-at-scale/ (4 clean, 1 with an invalid country), wait for
             processing and leave them unapproved; prints the search page that shows the pending banner

<preview-name> is the subdomain, e.g. agent-preview-review-at-s (or a full host name). Backend, Keycloak and
LAPIS are <prefix>-<preview-name>.loculus.org. Login is testuser / testuser (public preview credentials).
The group is called `agent-preview-seed`; with --if-unseeded nothing happens if testuser already has data in
it (exit 0), or if the preview is not reachable / returns 5xx ("not ready", exit 0).
"""

import argparse
import sys
import time
from pathlib import Path

import requests

RAW = "https://raw.githubusercontent.com/corneliusroemer-agent/loculus/sprint/test-files-previews"
GROUP_NAME = "agent-preview-seed"
ORGANISM = "west-nile"
USER = PASSWORD = "testuser"

PREFLIGHT_FILES = [
    "metadata.tsv", "sequences.fasta", "double-gzipped.fasta.gz", "renamed-zip.fasta",
    "cchf-metadata.tsv", "cchf-sequences.fasta", "cchf-sequences.fasta.gz",
]
# (Pathoplexus record, INSDC run): mosquito pools; SRR17262060 (human host) fails the human-read screen
RAW_READS = [("PP_0031ZD4.1", "ERR15364089"), ("PP_002YX6S.1", "SRR33219789"), ("PP_002YX7Q.1", "SRR33219787")]


class Fail(Exception):
    pass


class NotReady(Exception):
    pass


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


class Preview:
    def __init__(self, name):
        if "." in name:
            self.host_site, self.domain = name, name.split(".", 1)[1]
            name = name.split(".", 1)[0]
        else:
            self.domain = "loculus.org"
        self.name = name
        self.site = f"https://{name}.{self.domain}"
        self.backend = f"https://backend-{name}.{self.domain}"
        self.keycloak = f"https://authentication-{name}.{self.domain}"
        self.lapis = f"https://lapis-{name}.{self.domain}"
        self.token_time = 0
        self._token = None

    def check(self):
        """Verify the website and derived backend / Keycloak URLs; NotReady if the preview is down."""
        for label, url in [("website", self.site + "/"), ("backend", self.backend + "/api-docs"),
                           ("keycloak", self.keycloak + "/realms/loculus/.well-known/openid-configuration")]:
            try:
                r = requests.get(url, timeout=30)
            except requests.RequestException as e:
                raise NotReady(f"{label} {url} unreachable: {type(e).__name__}")
            if r.status_code >= 500 or r.status_code == 404:
                raise NotReady(f"{label} {url} returned {r.status_code}")
            if r.status_code != 200:
                raise Fail(f"{label} {url} returned {r.status_code}; is '{self.name}' a preview name?")
        log(f"website {self.site}\n           backend {self.backend}\n           keycloak {self.keycloak}")

    def headers(self):
        if self._token is None or time.time() - self.token_time > 120:
            try:
                r = requests.post(
                    f"{self.keycloak}/realms/loculus/protocol/openid-connect/token",
                    data={"client_id": "backend-client", "grant_type": "password",
                          "username": USER, "password": PASSWORD}, timeout=30)
            except requests.RequestException as e:
                raise NotReady(f"login failed: {type(e).__name__}")
            if r.status_code >= 500:
                raise NotReady(f"login returned {r.status_code}")
            if r.status_code != 200:
                raise Fail(f"login as {USER} failed: {r.status_code} {r.text[:200]}")
            self._token, self.token_time = r.json()["access_token"], time.time()
        return {"Authorization": f"Bearer {self._token}"}

    def req(self, method, path, **kw):
        kw.setdefault("timeout", 120)
        try:
            r = requests.request(method, self.backend + path, headers=self.headers(), **kw)
        except requests.RequestException as e:
            raise NotReady(f"{method} {path}: {type(e).__name__}")
        if r.status_code >= 500:
            raise NotReady(f"{method} {path} returned {r.status_code}")
        if r.status_code >= 400:
            raise Fail(f"{method} {path} returned {r.status_code}: {r.text[:400]}")
        return r

    # --- groups / entries
    def find_group(self):
        for g in self.req("GET", "/user/groups").json():
            if g["groupName"] == GROUP_NAME:
                return g["groupId"]
        return None

    def ensure_group(self):
        gid = self.find_group()
        if gid is not None:
            log(f"group '{GROUP_NAME}' exists: id {gid}")
            return gid
        group = {"groupName": GROUP_NAME, "institution": "Agent preview seed",
                 "address": {"line1": "1 Street", "line2": "", "city": "Basel", "state": "BS",
                             "postalCode": "4000", "country": "Switzerland"},
                 "contactEmail": "seed@example.org"}
        gid = self.req("POST", "/groups", json=group).json()["groupId"]
        log(f"created group '{GROUP_NAME}': id {gid}")
        return gid

    def counts(self, gid):
        d = self.req("GET", f"/{ORGANISM}/review-data",
                     params={"groupIdsFilter": gid, "page": 0, "size": 0}).json()
        return d["statusCounts"], d["processingResultCounts"]

    def entries(self, gid, **filters):
        out, page = [], 0
        while True:
            d = self.req("GET", f"/{ORGANISM}/review-data",
                         params={"groupIdsFilter": gid, "page": page, "size": 100, **filters}).json()
            out += d["sequenceEntries"]
            if len(d["sequenceEntries"]) < 100:
                return out
            page += 1

    def submit(self, gid, metadata, sequences):
        with open(metadata, "rb") as m, open(sequences, "rb") as s:
            r = self.req("POST", f"/{ORGANISM}/submit",
                         params={"groupId": gid, "dataUseTermsType": "OPEN"},
                         files={"metadataFile": m, "sequenceFile": s}, timeout=300)
        log(f"submitted {len(r.json())} entries")
        return r.json()

    def wait_processed(self, gid, deadline, expected=None):
        last = None
        while True:
            st, res = self.counts(gid)
            total = sum(st.values())
            pending = st["RECEIVED"] + st["IN_PROCESSING"]
            line = f"status {st} result {res}"
            if line != last:
                log(line)
                last = line
            if pending == 0 and total and (expected is None or total >= expected):
                return st, res
            if time.time() > deadline:
                raise Fail(f"timeout waiting for processing: {line}")
            time.sleep(10)

    def lapis_count(self, gid):
        try:
            r = requests.get(f"{self.lapis}/{ORGANISM}/sample/aggregated", params={"groupId": gid}, timeout=60)
        except requests.RequestException:
            return 0
        if r.status_code != 200:
            return 0
        return r.json()["data"][0]["count"]

    def url(self, gid, page):
        return f"{self.site}/{ORGANISM}/submission/{gid}/{page}"


def need_files(dest, rel):
    """Local test-files checkout next to this script if present, else download from the repo."""
    local = Path(__file__).resolve().parent / rel if "__file__" in globals() else None
    if local and local.exists():
        return local
    out = Path(dest) / Path(rel).name
    out.parent.mkdir(parents=True, exist_ok=True)
    r = requests.get(f"{RAW}/{rel}", timeout=120)
    if r.status_code != 200:
        raise Fail(f"download {RAW}/{rel}: {r.status_code}")
    out.write_bytes(r.content)
    return out


def review_files():
    d = Path("preview-seed-files")
    return need_files(d, "review-at-scale/metadata.tsv"), need_files(d, "review-at-scale/sequences.fasta")


def seeded(pv):
    gid = pv.find_group()
    if gid is None:
        return False
    return sum(pv.counts(gid)[0].values()) > 0


# --- scenarios
def scenario_review(pv, a, release=False):
    meta, seqs = review_files()
    gid = pv.ensure_group()
    deadline = time.time() + a.timeout * 60
    ids = pv.submit(gid, meta, seqs)
    st, res = pv.wait_processed(gid, deadline, expected=len(ids))
    if not release:
        log(f"processing finished: {res}")
        print(f"\nReview page: {pv.url(gid, 'review')}")
        return
    ok = [e for e in pv.entries(gid, statusesFilter="PROCESSED")
          if e.get("processingResult") != "HAS_ERRORS"]
    ok = [{"accession": e["accession"], "version": e["version"]} for e in ok]
    log(f"approving {len(ok)} entries without errors (of {len(ids)})")
    if not ok:
        raise Fail("no entries without errors to approve")
    pv.req("POST", f"/{ORGANISM}/approve-processed-data",
           json={"scope": "ALL", "accessionVersionsFilter": ok, "groupIdsFilter": [gid]})
    start = time.time()
    while True:
        n = pv.lapis_count(gid)
        log(f"released and visible in LAPIS: {n}/{len(ok)}")
        if n >= len(ok):
            break
        if time.time() > deadline:
            raise Fail(f"timeout: only {n}/{len(ok)} entries released after {int(time.time() - start)} s")
        time.sleep(15)
    print(f"\nReleased sequences page: {pv.url(gid, 'released')}")


def pending_files():
    """4 clean rows and 1 row with an invalid country from review-at-scale/, so 4 can be approved and 1 has errors."""
    meta, seqs = review_files()
    header, *rows = meta.read_text().splitlines()
    cols = header.split("\t")
    rec = [dict(zip(cols, r.split("\t"))) for r in rows]
    clean = [r for r in rec if r["geoLocCountry"] == "USA" and r["sampleCollectionDate"] == "2024-07-01"
             and r["host"] == "Aedes aegypti" and r["depthOfCoverage"].isdigit()][:4]
    bad = [r for r in rec if r["geoLocCountry"] == "Untied States" and r["host"] == "Aedes aegypti"
           and r["depthOfCoverage"].isdigit()][:1]
    pick = clean + bad
    if len(pick) != 5:
        raise Fail(f"review-at-scale/ has changed: found {len(clean)} clean and {len(bad)} bad rows")
    ids = {r["id"] for r in pick}
    d = Path("preview-seed-files") / "pending"
    d.mkdir(parents=True, exist_ok=True)
    (d / "metadata.tsv").write_text("\n".join([header] + ["\t".join(r[c] for c in cols) for r in pick]) + "\n")
    out, keep = [], False
    for line in seqs.read_text().splitlines():
        if line.startswith(">"):
            keep = line[1:].split()[0] in ids
        if keep:
            out.append(line)
    (d / "sequences.fasta").write_text("\n".join(out) + "\n")
    return d / "metadata.tsv", d / "sequences.fasta"


def scenario_pending(pv, a):
    meta, seqs = pending_files()
    gid = pv.ensure_group()
    deadline = time.time() + a.timeout * 60
    ids = pv.submit(gid, meta, seqs)
    st, res = pv.wait_processed(gid, deadline, expected=len(ids))
    log(f"left unapproved: {st['PROCESSED']} processed, {res['HAS_ERRORS']} with errors")
    if res["HAS_ERRORS"] == 0:
        log("WARNING: no entry has errors; the banner will show only the approval count")
    print(f"\nBanner shows on: {pv.site}/{ORGANISM}/search (log in as {USER})")
    print(f"Review page: {pv.url(gid, 'review')}")


def scenario_preflight(pv, a):
    dest = Path("preflight-files")
    dest.mkdir(exist_ok=True)
    for f in PREFLIGHT_FILES:
        r = requests.get(f"{RAW}/submission-preflight/{f}", timeout=120)
        if r.status_code != 200:
            raise Fail(f"download submission-preflight/{f}: {r.status_code}")
        (dest / f).write_bytes(r.content)
        log(f"downloaded {dest / f}")
    gid = pv.ensure_group()
    print(f"\nSubmit page: {pv.url(gid, 'submit')}")
    print(f"Pick files from {dest.resolve()}:")
    print("  west-nile: metadata.tsv + sequences.fasta (bad dates, unknown column, WNV/ header prefix)")
    print("  double-gzipped.fasta.gz or renamed-zip.fasta as the sequence file")
    print("  CCHF (switch organism to crimean-congo-haemorrhagic-fever): cchf-metadata.tsv + cchf-sequences.fasta[.gz]")


def ena_instrument(run):
    r = requests.get("https://www.ebi.ac.uk/ena/portal/api/filereport",
                     params={"accession": run, "result": "read_run", "fields": "instrument_model", "format": "tsv"},
                     timeout=60)
    lines = r.text.strip().splitlines()
    return lines[-1].split("\t")[-1] if r.status_code == 200 and len(lines) > 1 else ""


def ena_fastqs(run, dest):
    r = requests.get("https://www.ebi.ac.uk/ena/portal/api/filereport",
                     params={"accession": run, "result": "read_run", "fields": "fastq_ftp", "format": "tsv"},
                     timeout=60)
    if r.status_code != 200:
        raise Fail(f"ENA filereport {run}: {r.status_code}")
    lines = r.text.strip().splitlines()
    urls = [u for u in (lines[-1].split("\t")[-1].split(";") if len(lines) > 1 else [])
            if u.endswith(("_1.fastq.gz", "_2.fastq.gz"))]
    if not urls:
        raise Fail(f"no paired fastq.gz for {run} in ENA")
    out = []
    for u in urls:
        p = dest / u.rsplit("/", 1)[1]
        if not p.exists():
            log(f"downloading {u}")
            with requests.get("http://" + u, stream=True, timeout=120) as resp:
                resp.raise_for_status()
                with open(p, "wb") as f:
                    for chunk in resp.iter_content(1 << 20):
                        f.write(chunk)
        out.append(p)
    return out


def scenario_raw_reads(pv, a):
    dest = Path("raw-reads-files")
    dest.mkdir(exist_ok=True)
    rows, fasta = [], []
    gid = pv.ensure_group()
    for acc, run in RAW_READS:
        r = requests.get("https://lapis.pathoplexus.org/west-nile/sample/unalignedNucleotideSequences",
                         params={"accessionVersion": acc}, timeout=120)
        if r.status_code != 200 or not r.text.startswith(">"):
            raise Fail(f"Pathoplexus sequence {acc}: {r.status_code}")
        seq = "".join(r.text.splitlines()[1:])
        details = requests.get("https://lapis.pathoplexus.org/west-nile/sample/details",
                               params={"accessionVersion": acc, "limit": 1},
                               timeout=60).json()["data"][0]
        sid = f"{acc.replace('.', '_')}_{run}"
        fasta.append(f">{sid}\n{seq}\n")
        files = ena_fastqs(run, dest)
        ups = pv.req("POST", "/files/request-upload", params={"groupId": gid, "numberFiles": len(files)}).json()
        mapping = []
        for p, up in zip(files, ups):
            log(f"uploading {p.name} ({p.stat().st_size // 1_000_000} MB) as {up['fileId']}")
            with open(p, "rb") as f:
                pr = requests.put(up["url"], data=f, headers=up.get("headers") or {}, timeout=1800)
            if pr.status_code >= 300:
                raise Fail(f"PUT {p.name}: {pr.status_code} {pr.text[:200]}")
            mapping.append(f"{p.name}:{up['fileId']}")
        rows.append({"id": sid, "geoLocCountry": details.get("geoLocCountry") or "USA",
                     "sampleCollectionDate": details.get("sampleCollectionDate") or "2024-07-01",
                     "host": details.get("hostNameScientific") or "Culex pipiens", "authors": "Smith, Anna",
                     "sequencingInstrument": ena_instrument(run),
                     "files.rawReads": " ".join(mapping)})
    cols = list(rows[0])
    tmp = Path("raw-reads-files")
    (tmp / "metadata.tsv").write_text("\n".join("\t".join(r[c] for c in cols) for r in [dict(zip(cols, cols)), *rows]) + "\n")
    (tmp / "sequences.fasta").write_text("".join(fasta))
    deadline = time.time() + a.timeout * 60
    pv.submit(gid, tmp / "metadata.tsv", tmp / "sequences.fasta")
    pv.wait_processed(gid, deadline, expected=len(RAW_READS))
    for e in pv.entries(gid):
        print(f"Entry: {pv.site}/seq/{e['accession']}.{e['version']}  ({e.get('submissionId')}; "
              f"result {e.get('processingResult')})")
    print(f"\nReview page: {pv.url(gid, 'review')}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("scenario", choices=["review", "released", "preflight", "raw-reads", "pending"])
    ap.add_argument("preview")
    ap.add_argument("--if-unseeded", action="store_true",
                    help="exit 0 without doing anything if already seeded or the preview is not ready")
    ap.add_argument("--timeout", type=int, default=15, help="minutes to wait for processing/release")
    a = ap.parse_args()
    pv = Preview(a.preview)
    try:
        pv.check()
        if a.if_unseeded:
            if a.scenario == "preflight":
                print("preflight seeds nothing")
                return 0
            if seeded(pv):
                print(f"{a.preview}: already seeded")
                return 0
        log(f"scenario {a.scenario} on {pv.name}")
        {"review": scenario_review, "released": lambda p, x: scenario_review(p, x, True),
         "preflight": scenario_preflight, "raw-reads": scenario_raw_reads, "pending": scenario_pending}[a.scenario](pv, a)
    except NotReady as e:
        if a.if_unseeded:
            print(f"{a.preview}: not ready ({e})")
            return 0
        print(f"ERROR: preview not ready: {e}", file=sys.stderr)
        return 1
    except Fail as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
