#!/usr/bin/env python3
"""Sample host CPU/PSI/cgroup/process stats every INTERVAL s as JSON lines. Run as root.
usage: sampler.py OUTFILE [INTERVAL]
"""
import glob, json, os, sys, time

out = open(sys.argv[1], "a", buffering=1)
interval = float(sys.argv[2]) if len(sys.argv) > 2 else 5
CG = "/sys/fs/cgroup"
SLICES = {"u1000": "user.slice/user-1000.slice", "u1001": "user.slice/user-1001.slice",
          "u1002": "user.slice/user-1002.slice", "system": "system.slice", "root": ""}
PROCS = ("slirp4netns", "rootlesskit", "rootlesskit-doc", "docker-proxy", "dockerd", "containerd",
         "k3s-server", "k3s-agent", "k3s", "java", "node", "chrome", "chrome_crashpad", "headless_shell",
         "postgres", "silo", "python3", "python", "opencode", "claude", "minio", "registry", "Runner.Worker")
CLK = os.sysconf("SC_CLK_TCK")

def rd(p):
    try:
        with open(p) as f:
            return f.read()
    except OSError:
        return None

def kv(text):
    d = {}
    if text:
        for line in text.splitlines():
            parts = line.split()
            if len(parts) == 2:
                d[parts[0]] = int(parts[1])
    return d

def psi(text):
    d = {}
    if text:
        for line in text.splitlines():
            parts = line.split()
            d[parts[0]] = int(parts[-1].split("=")[1])  # total usec
    return d

def procs():
    agg = {}
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        st = rd(f"/proc/{pid}/stat")
        if not st:
            continue
        r = st.rfind(")")
        comm = st[st.find("(") + 1:r]
        f = st[r + 2:].split()
        uid = None
        stl = rd(f"/proc/{pid}/status")
        if stl:
            for line in stl.splitlines():
                if line.startswith("Uid:"):
                    uid = line.split()[1]
                    break
        key = (comm if comm in PROCS else "other") + "@" + str(uid)
        t = (int(f[11]) + int(f[12])) / CLK
        a = agg.setdefault(key, [0.0, 0])
        a[0] += t
        a[1] += 1
    return agg

while True:
    rec = {"t": time.time()}
    rec["stat"] = [int(x) for x in rd("/proc/stat").splitlines()[0].split()[1:]]
    vm = kv(rd("/proc/vmstat"))
    rec["vm"] = {k: vm.get(k) for k in ("pswpin", "pswpout", "pgmajfault", "pgfault")}
    rec["load"] = rd("/proc/loadavg").split()[:4]
    mi = {}
    for line in rd("/proc/meminfo").splitlines():
        k, v = line.split(":")
        if k in ("MemAvailable", "SwapFree", "SwapTotal", "Cached", "Dirty"):
            mi[k] = int(v.split()[0])
    rec["mem"] = mi
    for line in rd("/proc/diskstats").splitlines():
        p = line.split()
        if p[2] in ("vda", "sda", "nvme0n1", "vdb", "sdb"):
            rec.setdefault("disks", {})[p[2]] = [int(x) for x in p[3:14]]
            if "disk" not in rec:
                rec["disk"] = [int(x) for x in p[3:14]]
    rec["cg"] = {}
    for name, rel in SLICES.items():
        base = os.path.join(CG, rel)
        cs = kv(rd(base + "/cpu.stat"))
        rec["cg"][name] = {
            "usage": cs.get("usage_usec"), "thr": cs.get("throttled_usec"),
            "cpu_p": psi(rd(base + "/cpu.pressure")), "io_p": psi(rd(base + "/io.pressure")),
            "mem_p": psi(rd(base + "/memory.pressure")),
            "mem": int(rd(base + "/memory.current") or 0) if rel else None,
            "swap": int(rd(base + "/memory.swap.current") or 0) if rel else None,
        }
    sc = {}
    for pat in ("system.slice/docker-*.scope", "user.slice/user-*.slice/user@*.service/user.slice/docker-*.scope",
                "user.slice/user-*.slice/user@*.service/app.slice/*.service"):
        for path in glob.glob(os.path.join(CG, pat)):
            cs = kv(rd(path + "/cpu.stat"))
            b = os.path.basename(path)
            sc[b.replace("docker-", "")[:12] if b.startswith("docker-") else b] = [cs.get("usage_usec"), cs.get("system_usec")]
    rec["sc"] = sc
    rec["p"] = procs()
    out.write(json.dumps(rec) + "\n")
    time.sleep(interval)
