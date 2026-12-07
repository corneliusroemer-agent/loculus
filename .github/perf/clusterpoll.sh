#!/usr/bin/env bash
# Run on agentbox as cr (sudo). Polls the k3d cluster of ghrunner every 20 s.
# Writes OUTDIR/pods_<epoch>.json (every 60 s), top.txt, podcpu.txt (cumulative cgroup CPU per pod).
OUT=$1; mkdir -p "$OUT"
if [[ -n "${PERF_GH:-}" ]]; then D() { docker "$@"; }; else D() { sudo -u ghrunner XDG_RUNTIME_DIR=/run/user/1002 DOCKER_HOST=unix:///run/user/1002/docker.sock docker "$@"; }; fi
n=0
while true; do
  t=$(date +%s)
  if D inspect k3d-testCluster-server-0 >/dev/null 2>&1; then
    if (( n % 3 == 0 )); then
      D exec k3d-testCluster-server-0 kubectl get pods -A -o json > "$OUT/pods_$t.json" 2>/dev/null
    fi
    D exec k3d-testCluster-server-0 kubectl top pods -A --no-headers 2>/dev/null | sed "s/^/$t /" >> "$OUT/top.txt"
    for node in k3d-testCluster-server-0 k3d-testCluster-agent-0; do
      D exec $node sh -c 'for f in $(find /sys/fs/cgroup -maxdepth 4 -name "pod*" -type d 2>/dev/null); do printf "%s %s\n" "$f" "$(grep usage_usec $f/cpu.stat)"; done' 2>/dev/null | sed "s#^#$t $node #" >> "$OUT/podcpu.txt"
    done
    D ps --no-trunc --format "{{.ID}} {{.Names}}" >> "$OUT/dockerps.txt" 2>/dev/null
    n=$((n+1))
  fi
  command sleep 20
done
