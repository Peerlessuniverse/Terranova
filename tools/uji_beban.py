"""Load test: N players standing in the Alun-alun at the same time (100-player preparation, 1 Dec 2026).

Starts its own server on a temporary database (never touches the real data), registers N test players, lets each
of them send a plaza position update every 2 s (like the game) plus a /state read every 30 s, and reports
latency, errors and how much CPU the server process used.

usage: python tools/uji_beban.py [--pemain 100] [--detik 60] [--server server.py]
       (--server lets you compare another version of server.py, e.g. an older copy)
"""
import argparse
import ctypes
import http.cookiejar
import json
import os
import random
import shutil
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def cpu_detik(pid):
    """CPU time (user + kernel, seconds) used so far by a process (Windows API; falls back to /proc on Linux)."""
    if os.name == "nt":
        k32 = ctypes.windll.kernel32
        h = k32.OpenProcess(0x1000, False, pid)   # PROCESS_QUERY_LIMITED_INFORMATION
        ft = [ctypes.c_ulonglong() for _ in range(4)]
        k32.GetProcessTimes(h, *[ctypes.byref(f) for f in ft])
        k32.CloseHandle(h)
        return (ft[2].value + ft[3].value) / 1e7
    with open(f"/proc/{pid}/stat") as f:
        p = f.read().split(")")[1].split()
    return (int(p[11]) + int(p[12])) / os.sysconf("SC_CLK_TCK")


def port_bebas():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


class Pemain:
    def __init__(self, base, i):
        self.base, self.i = base, i
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def req(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(self.base + path, data=data, method=method,
                                   headers={"Content-Type": "application/json"} if data else {})
        t0 = time.perf_counter()
        try:
            with self.op.open(r, timeout=15) as resp:
                resp.read()
                return resp.status, (time.perf_counter() - t0) * 1000
        except urllib.error.HTTPError as e:
            e.read()
            return e.code, (time.perf_counter() - t0) * 1000
        except Exception:
            return 0, (time.perf_counter() - t0) * 1000

    def siapkan(self):
        st, _ = self.req("POST", "/daftar", {"username": f"beban_{self.i:04d}", "email": f"beban{self.i}@uji.local", "password": "Password123!"})
        st2, _ = self.req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "terima"})
        return st == 200 and st2 == 200


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pemain", type=int, default=100)
    ap.add_argument("--detik", type=int, default=60)
    ap.add_argument("--server", default=str(ROOT / "server.py"))
    a = ap.parse_args()

    tmp = Path(tempfile.mkdtemp(prefix="tn_beban_"))
    port = port_bebas()
    env = dict(os.environ, TN_DB_PATH=str(tmp / "beban.sqlite3"), PORT=str(port), TN_HOST="127.0.0.1",
               TN_DAFTAR_LIMIT="0", PYTHONPATH=str(ROOT), PYTHONIOENCODING="utf-8")
    srv = subprocess.Popen([sys.executable, a.server], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    base = f"http://127.0.0.1:{port}"
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(base + "/sponsor", timeout=1); break
            except Exception:
                time.sleep(0.2)
        print(f"Server uji {Path(a.server).name} di port {port}. Mendaftarkan {a.pemain} pemain uji…", flush=True)
        pemain = [Pemain(base, i) for i in range(a.pemain)]
        with ThreadPoolExecutor(8) as ex:
            siap = sum(ex.map(lambda p: p.siapkan(), pemain))
        print(f"{siap}/{a.pemain} pemain siap. Simulasi {a.detik} detik di alun-alun…", flush=True)

        hasil, lock = [], threading.Lock()
        mulai = time.time() + 1
        akhir = mulai + a.detik

        def jalan(p):
            time.sleep(max(0, mulai - time.time()) + random.random() * 2)
            n = 0
            while time.time() < akhir:
                t = time.time()
                body = {"x": random.randint(300, 1300), "y": random.randint(350, 800), "lengkap": n % 5 == 0}
                st, ms = p.req("POST", "/alun/hadir", body)
                rec = [("hadir", st, ms)]
                if n % 15 == 7:
                    rec.append(("state",) + p.req("GET", "/state"))
                with lock:
                    hasil.extend(rec)
                n += 1
                time.sleep(max(0, 2 - (time.time() - t)))

        cpu0 = cpu_detik(srv.pid)
        th = [threading.Thread(target=jalan, args=(p,)) for p in pemain]
        for t in th:
            t.start()
        for t in th:
            t.join()
        cpu = cpu_detik(srv.pid) - cpu0
        durasi = time.time() - mulai

        print(f"\n=== HASIL UJI BEBAN: {a.pemain} pemain, {durasi:.0f} detik ===")
        for jenis in ("hadir", "state"):
            L = [h for h in hasil if h[0] == jenis]
            if not L:
                continue
            ms = sorted(h[2] for h in L)
            gagal = sum(1 for h in L if h[1] != 200)
            print(f"{jenis:6s}: {len(L)} permintaan ({len(L) / durasi:.1f}/detik) · gagal {gagal} · "
                  f"p50 {statistics.median(ms):.0f} ms · p95 {ms[int(len(ms) * 0.95)]:.0f} ms · p99 {ms[int(len(ms) * 0.99)]:.0f} ms")
        print(f"CPU server: {cpu:.1f} detik dalam {durasi:.0f} detik = {cpu / durasi * 100:.0f}% dari 1 core "
              f"· {cpu / max(1, len(hasil)) * 1000:.2f} ms CPU per permintaan")
    finally:
        srv.terminate()
        try:
            srv.wait(5)
        except Exception:
            srv.kill()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
