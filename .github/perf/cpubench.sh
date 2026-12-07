#!/usr/bin/env bash
# Portable CPU micro-benchmarks: single-thread and all-core throughput.
# Prints wall seconds for fixed work (lower is better).
set -u
N=$(nproc)
py() { python3 -c 'import time
t=time.time(); s=0
for i in range(30_000_000): s+=i*i%7
print(f"{time.time()-t:.2f}")'; }
echo "nproc=$N model=$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2 | xargs)"
echo "load_before=$(cut -d' ' -f1-3 /proc/loadavg)"
echo "python_1thread_s=$(py)"
s=$(date +%s.%N); for i in $(seq 1 $N); do py >/dev/null & done; wait; e=$(date +%s.%N)
echo "python_${N}parallel_wall_s=$(python3 -c "print(round($e-$s,2))")"
s=$(date +%s.%N); for i in $(seq 1 $((N*2))); do py >/dev/null & done; wait; e=$(date +%s.%N)
echo "python_$((N*2))parallel_wall_s=$(python3 -c "print(round($e-$s,2))")"
if command -v node >/dev/null; then
  echo "node_1thread_s=$(node -e 'const t=Date.now(); let s=0; for (let i=0;i<1e9;i++){s+=i%7} console.log(((Date.now()-t)/1000).toFixed(2))')"
fi
s=$(date +%s.%N); head -c 400000000 /dev/zero | gzip -1 > /dev/null; e=$(date +%s.%N)
echo "gzip_400MB_s=$(python3 -c "print(round($e-$s,2))")"
echo "openssl_sha256_1thread_16k_kBps=$(openssl speed -seconds 3 sha256 2>/dev/null | awk '/^sha256/{print $NF}')"
echo "load_after=$(cut -d' ' -f1-3 /proc/loadavg)"
