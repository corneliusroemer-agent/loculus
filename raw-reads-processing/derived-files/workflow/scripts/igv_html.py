"""Static igv.js page for one sample: reference, consensus-vs-reference is visible in the reads.

Serve the sample directory over HTTP (igv.js needs range requests), e.g.
  python -m http.server -d results/SAMPLE 8000  ->  http://localhost:8000/igv.html
"""

import json
import sys

sample, ref_path, out_path = sys.argv[1:4]
first = next(l[1:].split()[0] for l in open(ref_path) if l.startswith(">"))
options = {
    "reference": {"id": "ref", "name": "reference", "fastaURL": "reference.fasta", "indexURL": "reference.fasta.fai"},
    "locus": first,
    "tracks": [
        {"type": "alignment", "format": "bam", "name": f"{sample} reads (depth-capped)",
         "url": "view.bam", "indexURL": "view.bam.bai", "height": 500, "displayMode": "SQUISHED"},
    ],
}
html = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>{sample}: reads vs reference</title>
<script src="https://cdn.jsdelivr.net/npm/igv@3.1.2/dist/igv.min.js"></script>
<style>body{{font-family:sans-serif;margin:12px}} img{{max-width:100%}}</style></head>
<body><h3>{sample}: reads mapped to the organism reference</h3>
<p><a href="coverage.png">coverage plot</a> &middot; <a href="consensus.fasta">consensus FASTA</a> &middot;
<a href="diff_vs_submitted.tsv">diff vs submitted assembly</a> &middot; <a href="fastp.html">fastp QC</a> &middot;
<a href="summary.json">summary</a></p>
<div id="igv"></div>
<script>
const options = {json.dumps(options)};
// igv.html#main:132000-133000 opens at that locus.
if (location.hash.length > 1) options.locus = decodeURIComponent(location.hash.slice(1));
igv.createBrowser(document.getElementById("igv"), options);
</script>
</body></html>
"""
open(out_path, "w").write(html)
