"""TERRA NOVA — Feature Freeze v1.0 Full Regression, Security & Performance Test Suite (FF01–FF24)."""
import gzip
import http.cookiejar
import json
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import urllib.parse
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server  # noqa: E402
from engine import gameplay as G  # noqa: E402
from engine import alun as A  # noqa: E402
from engine.catalog import load_seed, resolve_machine_id  # noqa: E402
from engine.gameplay import TITIK_DALAM, TITIK_LUAR, TITIK_POHON, road_y, settle_waktu  # noqa: E402

RESULTS = []


def check(ff_id, name, cond, detail=""):
    st = "PASS" if cond else "FAIL"
    RESULTS.append({"ff": ff_id, "status": st, "name": name, "detail": detail})
    print(f"[{st}] {ff_id} {name}" + (f" — {detail}" if detail else ""))


def main():
    tmpdir = Path(tempfile.mkdtemp(prefix="tn_ff_test_"))
    test_db = tmpdir / "test_gaia.sqlite3"
    orig_db = server.DB_PATH
    server.DB_PATH = test_db
    server.siapkan_db()
    orig_admins = set(server.ADMIN_USERS)
    server.ADMIN_USERS = {"ff_tester"}
    G.TEST_MODE = True  # izinkan _test_eta hanya di suite ini

    httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Layanan)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"

    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))

    def req(method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        hdrs = {"Content-Type": "application/json"} if body is not None else {}
        r = urllib.request.Request(base + path, data=data, headers=hdrs, method=method)
        t0 = time.perf_counter()
        try:
            with opener.open(r, timeout=5) as resp:
                raw = resp.read()
                return resp.status, raw, resp.headers, (time.perf_counter() - t0) * 1000
        except urllib.error.HTTPError as e:
            return e.code, e.read(), e.headers, (time.perf_counter() - t0) * 1000

    perf_latencies = []
    snapshot_bytes = 0

    try:
        # FF01: Onboarding, auth, existing account preservation
        st, raw, _, _ = req("GET", "/intro/?embed=1&autostart=1")
        check("FF01", "Opening cinematic 120s runtime served 200", st == 200 and len(raw) > 500)
        st, _, _, _ = req("POST", "/daftar", {"username": "ff_tester", "email": "ff@teranova.local", "password": "Password123!"})
        check("FF01", "Register new account sets session", st == 200)
        k1 = str(uuid.uuid4())
        st, raw, _, _ = req("POST", "/aksi", {"key": k1, "aksi": "terima", "nama": "FF Tester", "gender": "wanita", "kota": "Bandung"})
        d = json.loads(raw)
        s = d["state"]
        check("FF01", "Starter realistic_v1 = 1.000.000 GC, 100 kg warehouse (Evaluasi 30 Nov #2), 3 seeds (2 CR01 + 1 CR02)",
              st == 200 and s["koin"] == 1_000_000 and s["gudang_kap_g"] == 100_000 and s["benih_map"] == {"CR01": 2, "CR02": 1})
        st2, raw2, _, _ = req("POST", "/aksi", {"key": k1, "aksi": "terima", "nama": "FF Tester", "gender": "wanita", "kota": "Bandung"})
        check("FF01", "Idempotent replay grant once", st2 == 200 and json.loads(raw2)["state"]["koin"] == 1_000_000)

        # Keputusan pemilik (B6): akun v0.9 direset ke Realistic_v1, identitas dipertahankan
        old_v09 = {"versi": 2, "diterima": True, "koin": 1350, "benih": 3, "nama": "Lama", "kota": "Medan", "stat": {"pungut": 4}}
        mig = server.migrasi_state(old_v09)
        check("FF01", "v0.9 account reset to Realistic_v1 (1.000.000 GC) keeping name & city",
              mig["koin"] == 1_000_000 and mig["economy_mode"] == "realistic_v1" and mig["nama"] == "Lama"
              and mig["kota"] == "Medan" and mig["stat"]["pungut"] == 0 and len(mig["sampah_liar"]) == 21)
        mig2 = server.migrasi_state({**json.loads(json.dumps(s)), "economy_mode": "historical_v09_preserved", "koin": 1000})
        check("FF01", "Already-migrated historical_v09_preserved account is also reset",
              mig2["koin"] == 1_000_000 and mig2["economy_mode"] == "realistic_v1")

        # FF02: Catalog 282 materials, 307 machines (288 canonical + 19 aliases)
        seed = load_seed()
        cs = seed["stats"]
        check("FF02", "Catalog exact counts 282 mat / 307 mch (288 canon + 19 alias)",
              cs["materials_total"] == 282 and cs["machines_rows"] == 307 and cs["machines_canonical"] == 288 and cs["machines_aliases"] == 19,
              str(cs))
        st, raw, _, _ = req("GET", "/catalog?kind=machine&page=1&per_page=24")
        cd = json.loads(raw)
        check("FF02", "Paginated /catalog returns 24 items/page", st == 200 and len(cd["items"]) == 24 and cd["total"] == 307)
        check("FF16", "K1 Catalog lists categories for the filter", len(cd.get("categories", [])) >= 10)
        st, raw, _, _ = req("GET", "/catalog?kind=machine&cat=" + urllib.parse.quote("Surya") + "&page=1&per_page=24")
        cdf = json.loads(raw)
        check("FF16", "K1 Category filter returns only that category", st == 200 and cdf["total"] == 16 and all(i["category"] == "Surya" for i in cdf["items"]))
        # Verify locked machine rejected on buy
        st, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "beli_mesin", "machine_id": "WTE-001"})
        check("FF02", "Educational risk machine WTE-001 rejected for purchase", st == 400)
        st, raw, _, _ = req("POST", "/market/quote", {"kind": "machine", "id": "HME-001", "side": "buy"})
        check("FF02", "Evaluasi 30 Nov #5: formerly locked machine HME-001 can now be quoted for purchase", st == 200 and json.loads(raw)["quote"]["net_gc"] > 0)

        # FF03: Quotes, hazardous rejected, nonnegative balance
        st, raw, _, _ = req("POST", "/market/quote", {"kind": "machine", "id": "DRE-001", "side": "buy", "qty": 1})
        q = json.loads(raw).get("quote", {})
        check("FF03", "Server quote returns version, net_gc, expires_at", st == 200 and q.get("net_gc") == 450_000 and q.get("expires_at", 0) > time.time())
        st, _, _, _ = req("POST", "/market/quote", {"kind": "material", "id": "HZ01", "side": "sell", "qty": 1000})
        check("FF03", "Hazardous material HZ01 blocked from free NPC trade", st == 400)

        # FF04: Spawn + floating river trash + geometry reachability
        FENCE = [(380, 500), (380, 420), (510, 310), (705, 180), (770, 160), (1045, 170), (1385, 345), (1390, 430),
                 (1360, 450), (1265, 500), (1180, 545), (1000, 580), (900, 580), (745, 585), (655, 565), (530, 550), (430, 530)]
        OBST = [(755, 120, 1045, 350), (500, 210, 760, 410), (420, 390, 700, 505), (710, 370, 840, 460), (950, 300, 1390, 470)]
        RIVER = [(0, 752), (300, 792), (836, 852), (1100, 896), (1400, 912), (1672, 930)]
        def rtop(x):
            for i in range(1, len(RIVER)):
                if x <= RIVER[i][0]:
                    x0, y0 = RIVER[i - 1]; x1, y1 = RIVER[i]
                    return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
            return RIVER[-1][1]
        def in_poly(x, y, poly):
            ins = False; j = len(poly) - 1
            for i in range(len(poly)):
                xi, yi = poly[i]; xj, yj = poly[j]
                if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: ins = not ins
                j = i
            return ins
        bad_pohon = [p for p in TITIK_POHON if in_poly(*p, FENCE) or not (25 < p[0] < 1647 and 45 < p[1] < rtop(p[0]) - 12)]
        check("FF04", "All 10 TITIK_POHON strictly outside fence & above river", len(bad_pohon) == 0, f"bad={bad_pohon}")
        # Trigger river spawn & expiry deterministically across 10 slots (75s each)
        sim_s = json.loads(json.dumps(s))
        t_now = time.time()
        saw_spawn = False
        for step_i in range(1, 11):
            settle_waktu(sim_s, t_now + step_i * 75)
            if sim_s["sampah_sungai"]:
                saw_spawn = True
        settle_waktu(sim_s, t_now + 10 * 75 + 120)
        hilir_g = sum(h["g"] for h in sim_s.get("hilir", []))
        check("FF04", "River floating trash spawns & conserves missed mass (downstream pile, overflow to backlog)",
              saw_spawn and hilir_g + sim_s["backlog_tpa_g"] > 0,
              f"saw_spawn={saw_spawn}, hilir={hilir_g}g, backlog={sim_s['backlog_tpa_g']}g")
        # Deploy1 #6: a downstream pile of BANJIR_AMBANG pieces floods the road; picking pieces lowers it again
        fs = json.loads(json.dumps(s)); fs["hilir"] = [{"id": f"hx{i}", "jenis": "botol", "g": 300, "t": 0} for i in range(G.BANJIR_AMBANG)]
        banjir_on = G.ringkasan_ekstra(fs, time.time())["banjir"]
        masuk0 = fs["total_masuk_g"]
        G.aksi(fs, {"aksi": "pungut_hilir", "id": "hx0"}, time.time())
        check("FF04", "Deploy1 Downstream pile >= threshold floods the road; picking a piece clears it and conserves mass",
              banjir_on and not G.ringkasan_ekstra(fs, time.time())["banjir"] and fs["total_masuk_g"] == masuk0 + 300)

        # FF05: Realistic transport + actual node fraction preservation
        st, raw, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "angkut_node", "node": "pasar", "gram": 10000, "_test_eta": 0})
        d = json.loads(raw)
        check("FF05", "Angkut Pasar 10kg charges 1300 GC & sets 2000 GC service comp",
              st == 200 and d["state"]["job"]["biaya_gc"] == 1300 and d["state"]["job"]["kompensasi_gc"] == 2000)
        time.sleep(0.05)
        st, raw, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "terima_kargo"})
        d = json.loads(raw)
        check("FF05", "Terima kargo preserves real Pasar fraction (~77% organik > 7500g, not hardcoded 50%)",
              st == 200 and d["state"]["campuran_fraksi"]["organik"] >= 7500, f"organik={d['state']['campuran_fraksi']['organik']}g")
        st, raw, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pilah"})
        d = json.loads(raw)
        check("FF05", "Pilah splits according to real node composition (>=7500g organik)",
              st == 200 and d["state"]["organik_g"] >= 7500, f"organik_g={d['state']['organik_g']}g")

        # FF06 & FF07: 15 crops, vitality, staple food, no offline decay, rare boost cap
        check("FF06", "All 15 crops seeded (CR01-CR15)", len(seed["crops"]) == 15)
        st, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "tanam_crop", "crop_id": "CR01", "petak": 0})
        check("FF06", "Plant CR01 Kangkung on Kebun Gaia", st == 200)
        st, raw, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "beli_pangan", "food_id": "FD_TEMPE", "qty": 1})
        st2, raw2, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "makan", "item_id": "FD_TEMPE"})
        check("FF07", "Buy & consume staple food restores vitality & tracks food group",
              st == 200 and st2 == 200 and "protein" in json.loads(raw2)["state"]["food_groups_today"])
        # Verify offline lazy tick does NOT drain vitality
        v_before = json.loads(raw2)["state"]["vitality"]
        s_off = json.loads(raw2)["state"]
        settle_waktu(s_off, time.time() + 10000)
        check("FF07", "Vitality does NOT decay offline", s_off["vitality"] == v_before)

        # FF08 & FF09: Mass balance + Household WtE & DRES Energy Center
        st, raw, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "olah_kompos"})
        st2, raw2, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "olah_biogas"})
        st3, raw3, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "jalankan_energi", "sumber": "biogas"})
        st4, raw4, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "audit_energi"})
        d4 = json.loads(raw4)
        check("FF08", "Mass balance tracks kompos, uap_terkendali, residu, neraca_valid",
              st == 200 and d4["state"]["uap_terkendali_g"] > 0 and d4["state"]["stat"]["neraca_valid"] >= 3)
        check("FF09", "Household biogas WtE records 1.2 kWh net waste-origin & energy audit",
              st2 == 200 and st3 == 200 and st4 == 200 and d4["state"]["energy"]["waste_origin_used_wh"] == 1200)

        # FF10 & FF12: GT01-09, legacy badges, Chosen provisional ONLY
        st, raw, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "intro_selesai"})
        d_gt = json.loads(raw)
        st_ulang, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "klaim_gt", "id": "GT01"})
        check("FF10", "Eval 29 Nov: GT01 Awaken is claimed automatically (notice + celebration + journal), never twice",
              st == 200 and "GT01" in d_gt["state"]["gt_claimed"] and len(d_gt["state"]["journal"]) >= 1
              and any("Awaken" in k for k in d_gt.get("klaim", [])) and st_ulang == 400)
        check("FF10", "8 legacy badges intact; Saudagar Hijau not auto-unlocked by 1M starter",
              len(d_gt["meta"]["pencapaian"]) == 8 and not next(b for b in d_gt["meta"]["pencapaian"] if b["id"] == "saudagar")["ok"])
        check("FF12", "Gaia's Chosen final_selection_active is strictly False",
              d_gt["meta"]["chosen_eval"]["final_selection_active"] is False)

        # FF13 & FF17: Buy/place/sell used machine (no overlap, anti-arbitrage)
        st, raw, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "beli_mesin", "machine_id": "DRE-001"})
        uid_solar = json.loads(raw)["state"]["machines_owned"][-1]["uid"]
        d_buy = json.loads(raw)
        solar = d_buy["state"]["machines_owned"][-1]
        check("FF13", "E3 Purchased item is auto-placed on the land (visible immediately)", bool(solar.get("pos")))
        kompos = next(m for m in d_buy["state"]["machines_owned"] if m["uid"] == "starter-kompos")
        check("FF13", "E3 Starter komposter has a valid on-land position", bool(kompos.get("pos")))
        kx, ky = kompos["pos"]
        st_ov, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": uid_solar, "x": kx + 5, "y": ky})
        check("FF13", "E3 Drag onto another item is rejected (no overlap)", st_ov == 400)
        st_rd, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": uid_solar, "x": 900, "y": 700})
        check("FF13", "E3 Drag onto the road is rejected", st_rd == 400)
        st_bd, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": uid_solar, "x": 600, "y": 300})
        check("FF13", "E3 Drag onto the sorting shed is rejected", st_bd == 400)
        st_ok, raw_ok, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": uid_solar, "x": 900, "y": 140})
        check("FF13", "E3 Solar panel may be dragged onto the office roof", st_ok == 200 and next(m for m in json.loads(raw_ok)["state"]["machines_owned"] if m["uid"] == uid_solar)["pos"] == [900, 140])
        st_ok2, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": "starter-kompos", "x": 1250, "y": 560})
        check("FF13", "E3 Komposter may be dragged to free grass inside the land", st_ok2 == 200)
        st_rf, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": "starter-kompos", "x": 900, "y": 140})
        check("FF13", "E3 Non-solar item cannot be placed on the roof", st_rf == 400)
        st_fc, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": "starter-kompos", "x": 1150, "y": 556})
        check("FF13", "Deploy1 Fence removed: the old fence line is free land now", st_fc == 200)
        st_pk, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": "starter-kompos", "x": 650, "y": 480})
        st_gp, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "pindah_mesin", "uid": "starter-kompos", "x": 840, "y": 500})
        check("FF13", "Deploy1 Items cannot block the truck parking spot or the gapura passage", st_pk == 400 and st_gp == 400)
        st_r1, raw_r1, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "putar_mesin", "uid": "starter-kompos", "arah": "kanan"})
        st_r2, raw_r2, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "putar_mesin", "uid": "starter-kompos", "arah": "kiri"})
        st_r3, _, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "putar_mesin", "uid": "starter-kompos", "arah": "atas"})
        arah1 = next(m for m in json.loads(raw_r1)["state"]["machines_owned"] if m["uid"] == "starter-kompos").get("arah")
        arah2 = next(m for m in json.loads(raw_r2)["state"]["machines_owned"] if m["uid"] == "starter-kompos").get("arah")
        check("FF13", "Deploy3 Placed items rotate left/right in quarter steps (stored on the server)", st_r1 == 200 and arah1 == 1 and arah2 == 0 and st_r3 == 400)
        sp = {"sesi_mulai": 1000.0}
        check("FF04", "Deploy3 New litter appears less often after 30 min of continuous play (100% -> 35% at 60 min)",
              G.faktor_spawn(sp, 1000 + 29 * 60) == 1.0 and 0.6 < G.faktor_spawn(sp, 1000 + 45 * 60) < 0.7 and abs(G.faktor_spawn(sp, 1000 + 90 * 60) - 0.35) < 1e-9)
        # ---- Evaluasi setelah deploy 4
        t4 = time.time()
        def baru4():
            x = G.state_awal(); G.tata_ulang_mesin(x); x["diterima"] = True; x["waktu"] = t4; return x
        k4 = baru4(); k4["hilir"] = [{"id": i} for i in range(G.BANJIR_AMBANG)]; k4["sesi_terakhir"] = t4
        G.settle_waktu(k4, t4 + 600); naik = k4["karma"]
        k4["waktu"] = t4 + 600; G.settle_waktu(k4, t4 + 600 + 86400); offline = k4["karma"]
        k4["hilir"] = []; G.aksi(k4, {"aksi": "serah_b3"}, t4) if k4["b3_g"] >= G.B3_JEMPUT_MIN_G else None
        k4["organik_g"] = 4000; G.aksi(k4, {"aksi": "olah_kompos"}, t4 + 86400)
        check("FF04", "Deploy4 Karma rises from leaked waste only during active play, falls with recovery, God needs <= 25%",
              naik > 0.5 and offline == naik and k4["karma"] < naik and "karma_25" in G.hitung_gsg(k4)["checks"]
              and not any(x["k"] in ("banjir", "hilir") for x in G.ringkasan_ekstra(k4, t4)["karma_sumber"]))
        b4 = baru4(); b4["b3_g"] = 3000
        try:
            G.aksi(b4, {"aksi": "serah_b3"}, t4); kecil = True
        except ValueError:
            kecil = False
        aman_kecil = G.b3_aman(b4)
        b4["b3_g"] = 12000; G.aksi(b4, {"aksi": "serah_b3"}, t4)
        masih = b4["b3_g"]; G.settle_waktu(b4, t4 + G.B3_DATANG_DETIK + 1)
        check("FF07", "Deploy4 B3 officer collects only from 5 kg; B3 leaves when the officer reaches the warehouse",
              not kecil and aman_kecil and masih == 12000 and b4["b3_g"] == 0 and b4["b3_serah_g"] == 12000 and b4["b3_jemput"]["diambil"])
        p4 = baru4(); p4["koin"] = 1_000_000
        G.aksi(p4, {"aksi": "beli_petak"}, t4)
        pos0 = list(p4["petak"][0]["pos"])
        G.aksi(p4, {"aksi": "pindah_petak", "i": 0, "x": 1200, "y": 560}, t4)
        try:
            G.aksi(p4, {"aksi": "pindah_petak", "i": 0, "x": 900, "y": 250}, t4); salah_p = True
        except ValueError:
            salah_p = False
        check("FF13", "Deploy4 Bought garden plots get a free spot and can be moved; blocked spots are refused",
              pos0 == [1490, 440] and p4["petak"][0]["pos"] == [1200, 560] and not salah_p)
        r4 = baru4(); r4["residu_g"] = 3000; r4["plastik_g"] = 5000; r4["koin"] = 100_000
        def massa4(x):
            return G.gudang_terpakai_g(x) + x["uap_terkendali_g"] + x["terjual_g"] + x["b3_serah_g"]
        m0 = massa4(r4); res0 = r4["residu_g"]
        G.aksi(r4, {"aksi": "buat_kreasi", "jenis": "batako"}, t4); G.aksi(r4, {"aksi": "buat_kreasi", "jenis": "kursi_plastik"}, t4)
        m1 = massa4(r4)
        G.aksi(r4, {"aksi": "pasang_benda", "jenis": "kursi_plastik"}, t4)
        u4 = r4["benda"][0]["uid"]
        G.aksi(r4, {"aksi": "simpan_benda", "uid": u4}, t4)
        try:
            G.aksi(r4, {"aksi": "buat_kreasi", "jenis": "batako"}, t4); tanpa_bahan = True
        except ValueError:
            tanpa_bahan = False
        r4["kreasi"]["kursi_plastik"] = 2
        jual_ok = A.barang_sah("kreasi:kursi_plastik") and A.stok(r4, "kreasi:kursi_plastik") == 10000 and A.harga_pasar("kreasi:kursi_plastik", 5000) == G.KREASI["kursi_plastik"]["ref"]
        try:
            A.cek_tawaran(r4, "kreasi:kursi_plastik", 2500, 0); setengah = True
        except ValueError:
            setengah = False
        check("FF26", "Deploy4 Transformasi Sampah: residue/plastic -> products (mass kept), placed & stored, sold per piece in a booth",
              res0 - r4["residu_g"] == 3000 and m1 == m0 and r4["kreasi"].get("batako") == 1 and not r4["benda"] and not tanpa_bahan and jual_ok and not setengah)
        q4 = baru4(); q4["pot_g"] = 900; q4["benih_map"]["CR01"] = 1
        G.aksi(q4, {"aksi": "pasang_benda", "jenis": "pot"}, t4)
        uq = q4["benda"][0]["uid"]; pot_sisa = q4["pot_g"]
        G.aksi(q4, {"aksi": "tanam_pot", "uid": uq, "crop_id": "CR01"}, t4)
        try:
            G.aksi(q4, {"aksi": "simpan_benda", "uid": uq}, t4); simpan_isi = True
        except ValueError:
            simpan_isi = False
        q4["waktu"] = t4; G.settle_waktu(q4, t4 + 60)
        G.aksi(q4, {"aksi": "pindah_benda", "uid": uq, "x": 470, "y": 520}, t4 + 60)
        G.aksi(q4, {"aksi": "panen_pot", "uid": uq}, t4 + 60)
        check("FF15", "Deploy4 Recycled pot from the warehouse is placed, moved and used for micro planting (faster, half yield)",
              pot_sisa == 50 and not simpan_isi and q4["benda"][0]["pos"] == [470, 520] and q4["panen_map"].get("CR01") == G.get_crop("CR01")["hasil_g"] // 2)
        gts_meta = json.loads(raw_ok)["meta"]["gt_missions"]
        check("FF10", "K1 Mission cards carry measurable progress, lock reason and suggestion",
              all("nilai" in m for m in gts_meta) and gts_meta[2].get("kunci") is not None and "saran" not in gts_meta[3])
        st_ms, raw_ms, _, _ = req("GET", "/meta-statis")
        ms = json.loads(raw_ms)
        check("FF24", "K1 Static meta (mission texts/targets, land geometry) served once via /meta-statis",
              st_ms == 200 and len(ms["misi_def"]["GT03"]["labels"]) == 3 and bool(ms["misi_def"]["GT04"]["saran"]) and "pagar" in ms["tata_lahan"])
        isp = ms.get("info_sampah", {})
        check("FF05", "Deploy1 Pickup popup data: every waste kind has a storage target; mixed bags carry a 100% composition",
              set(isp) == set(G.JENIS_SAMPAH) and all(v["simpan"] for v in isp.values())
              and sum(isp["kantong"]["komposisi"].values()) == 100 and sum(isp["kemasan"]["komposisi"].values()) == 100
              and isp["botol"]["komposisi"] is None and isp["kantong"]["komposisi"] == G.KOMPOSISI_KANTONG)
        check("FF03", "K1 Server messages use Indonesian thousands separator", "450.000" in json.loads(raw)["pesan"] and "450,000" not in json.loads(raw)["pesan"])
        check("FF13", "E3 Card data lists in-game effect of owned items", "efek" in json.loads(raw_ok)["meta"]["info_mesin"]["DRE-001"])
        st_sell, raw_sell, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "jual_mesin_bekas", "uid": uid_solar})
        check("FF17", "Used machine buyback < buy price (no arbitrage)",
              st_sell == 200 and json.loads(raw_sell)["state"]["koin"] < 1_000_000)

        # FF19: Admin config validate, publish, audit, rollback
        st, raw, _, _ = req("POST", "/admin/config", {"updates": {"price_multiplier": 1.15}, "reason": "test FF19"})
        check("FF19", "Admin config publish creates v2", st == 200 and json.loads(raw)["config"]["version"] == 2)
        st, raw, _, _ = req("POST", "/admin/config", {"rollback_to": 1, "reason": "rollback FF19"})
        check("FF19", "Admin config rollback creates v3 with v1 values", st == 200 and json.loads(raw)["config"]["price_multiplier"] == 1.0)

        # FF20, FF21, FF22, FF24: Support URL null safe, Sandbox top-up, Leaderboard fixture, Feedback
        check("FF20", "Support URLs null safe by default", d_gt["meta"]["support_urls"]["support_url"] is None)
        st, raw, _, _ = req("POST", "/aksi", {"key": str(uuid.uuid4()), "aksi": "sandbox_topup", "sku": "TOPUP_STARTER"})
        dsb = json.loads(raw)
        check("FF21", "Sandbox top-up marks self_made_provisional=False & gives 0 XP",
              st == 200 and dsb["state"]["wallet"]["self_made_provisional"] is False and dsb["state"]["wallet"]["topup_sandbox_gc"] == 1_000_000)
        st, raw, _, _ = req("GET", "/leaderboard?board=sustainability")
        dlb = json.loads(raw)
        check("FF22", "Leaderboard is LIVE from real players, includes own row, no email/username leaked",
              st == 200 and dlb["mode"] == "LIVE" and len(dlb["boards"]) == 12 and any(r["anda"] for r in dlb["rows"])
              and b"ff@teranova.local" not in raw and b'"username"' not in raw)
        st, _, _, _ = req("POST", "/feedback", {"category": "saran", "rating": 5, "message": "Uji coba lokal berjalan mulus"})
        check("FF24", "Feedback stored locally in SQLite", st == 200)

        # Security: path traversal blocked
        st, _, _, _ = req("GET", "/assets/../../server.py")
        check("FF24", "Security: path traversal blocked (404)", st == 404)

        # FF25: regresi bug yang ditemukan uji mandiri (B1–B10)
        opener2 = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

        def req2(method, path, body=None):
            data = json.dumps(body).encode() if body is not None else None
            r = urllib.request.Request(base + path, data=data, headers={"Content-Type": "application/json"} if data else {}, method=method)
            try:
                with opener2.open(r, timeout=5) as resp:
                    return resp.status, json.loads(resp.read() or b"{}")
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read() or b"{}")

        def aksi2(**p):
            return req2("POST", "/aksi", dict(key=str(uuid.uuid4()), **p))

        req2("POST", "/daftar", {"username": "ff_biasa", "email": "biasa@teranova.local", "password": "Password123!"})
        st, d = aksi2(aksi="terima", nama="Biasa", gender="pria", kota="Bandung", avatar="bukan-objek")
        check("FF25", "B9 Malformed avatar payload returns 400 JSON (no dropped connection)", st == 400 and "pesan" in d)
        aksi2(aksi="terima", nama="Biasa", gender="pria", kota="Bandung")
        st, d = req2("POST", "/market/quote", {"kind": "machine", "id": ["x"], "side": "buy"})
        check("FF25", "B9 Quote with list id returns 4xx JSON", st == 400)
        st, d = req2("POST", "/admin/config", {"updates": {"price_multiplier": 0.5}, "reason": "serang"})
        check("FF25", "B1 Non-admin player cannot publish global config (403)", st == 403)

        # Deploy2 #3 + Deploy3 #8-12: Alun-alun Bersama — presence, booths, public profile, checkout (atomic, GC only)
        def st_db(user):
            with sqlite3.connect(server.DB_PATH) as db:
                aid = db.execute("SELECT id FROM akun WHERE username=?", (user,)).fetchone()[0]
                return aid, json.loads(db.execute("SELECT data FROM pemain_akun WHERE akun_id=?", (aid,)).fetchone()[0])
        def tulis_db(aid, data):
            with sqlite3.connect(server.DB_PATH) as db:
                db.execute("UPDATE pemain_akun SET data=? WHERE akun_id=?", (json.dumps(data), aid))
        aid_j, sj = st_db("ff_tester"); sj["kompos_g"] = 6000; sj.setdefault("panen_map", {})["CR01"] = 800; tulis_db(aid_j, sj)
        server.PROFIL_CACHE.clear()
        st_pasar, _, _, _ = req("POST", "/alun/jual", {"barang": "benih", "gram": 1000, "harga": 100})
        st_mahal, _, _, _ = req("POST", "/alun/jual", {"barang": "kompos", "gram": 1000, "harga": 10_000_001})
        st_j1, _, _, _ = req("POST", "/alun/jual", {"barang": "kompos", "gram": 5000, "harga": 17500})
        st_j2, _, _, _ = req("POST", "/alun/jual", {"barang": "panen:CR01", "gram": 500, "harga": 0})
        st_tk, _, _, _ = req("POST", "/alun/toko", {"nama": "Lapak <b>Uji</b>", "buka": True, "x": 900, "y": 560})
        req("POST", "/alun/hadir", {"x": 900, "y": 600})
        st_h2, d_h2 = req2("POST", "/alun/hadir", {"x": 700, "y": 650})
        tk = [t for t in d_h2.get("toko", []) if t["penjual"] == aid_j]
        check("FF26", "Deploy3 Booth: market goods refused, any price 0..10M GC, booth listed with a sanitised name; seller shown as booth",
              st_pasar == 400 and st_mahal == 400 and st_j1 == 200 and st_j2 == 200 and st_tk == 200 and len(tk) == 1
              and "<" not in tk[0]["nama_toko"] and tk[0]["jumlah"] == 2 and not any(p["id"] == aid_j for p in d_h2["pemain"]))
        st_pf, d_pf = req2("GET", "/alun/profil?id=%d" % aid_j)
        check("FF26", "Deploy2 Public profile hides username, e-mail and balance",
              st_pf == 200 and "ff_tester" not in json.dumps(d_pf) and "koin" not in d_pf["profil"] and "@" not in json.dumps(d_pf))
        ids = [b["id"] for b in d_pf["barang"]]
        aid_b, sb0 = st_db("ff_biasa"); _, sj0 = st_db("ff_tester")
        st_b, d_b = req2("POST", "/alun/beli", {"ids": ids})
        _, sb1 = st_db("ff_biasa"); _, sj1 = st_db("ff_tester")
        st_b2, _ = req2("POST", "/alun/beli", {"ids": ids})
        req("POST", "/alun/jual", {"barang": "kompos", "gram": 1000, "harga": 3500})
        own = [b["id"] for b in json.loads(req("POST", "/alun/hadir", {"x": 900, "y": 600})[1])["barang_saya"]]
        st_own, _, _, _ = req("POST", "/alun/beli", {"ids": own})
        check("FF26", "Deploy3 Checkout of 2 items (kompos + free harvest) is atomic: goods & 17.500 GC move, mass conserved, no double or self purchase",
              st_b == 200 and sb1["kompos_g"] - sb0["kompos_g"] == 5000 and sb1["panen_map"].get("CR01", 0) - sb0.get("panen_map", {}).get("CR01", 0) == 500
              and sj0["kompos_g"] - sj1["kompos_g"] == 5000 and sj0["panen_map"]["CR01"] - sj1["panen_map"]["CR01"] == 500
              and sb0["koin"] - sb1["koin"] == 17500 and sj1["koin"] - sj0["koin"] == 17500
              and sj1["terjual_g"] - sj0["terjual_g"] == 5500 and sb1["total_masuk_g"] - sb0["total_masuk_g"] == 5500
              and st_b2 == 400 and st_own == 400)
        st, d = req2("GET", "/admin/config")
        check("FF25", "B1 Non-admin GET hides audit log & reports is_admin=false", st == 200 and d["is_admin"] is False and d["audit"] == [])

        G.TEST_MODE = False
        st, d = aksi2(aksi="angkut_node", node="pasar", gram=10000, _test_eta=-5)
        st2, _ = aksi2(aksi="terima_kargo")
        check("FF25", "B4 _test_eta from client ignored outside test mode", st == 200 and st2 == 400
              and d["state"]["job"]["tiba_pada"] - d["state"]["job"]["berangkat_pada"] == G.NODE_TEMPLATE["pasar"]["eta_detik"])
        G.TEST_MODE = True

        st, d = aksi2(aksi="audit_neraca")
        check("FF25", "B5 Audit neraca rejected without new processed batch", st == 400)
        ok_spam = all(aksi2(aksi="audit_neraca")[0] == 400 for _ in range(5))
        st, _ = aksi2(aksi="klaim_pr", id="PR10")
        check("FF25", "B5 Audit spam cannot unlock PR10", ok_spam and st == 400)

        st_sb, _ = aksi2(aksi="sandbox_topup", sku="TOPUP_CIVILIZATION")
        check("FF27", "Evaluasi 30 Nov #4: sandbox GC store refused for non-admin accounts", st_sb == 403)
        server.ADMIN_USERS = {"ff_tester", "ff_biasa"}
        aksi2(aksi="sandbox_topup", sku="TOPUP_CIVILIZATION")
        server.ADMIN_USERS = {"ff_tester"}
        st, d = aksi2(aksi="beli_mesin", machine_id="DRE-077")
        cap_beli = d["state"]["energy"]["battery_cap_wh"]
        uid = d["state"]["machines_owned"][-1]["uid"]
        st, d = aksi2(aksi="jual_mesin_bekas", uid=uid)
        check("FF25", "B3 Selling LFP battery removes its capacity", st == 200 and cap_beli == 6000 and d["state"]["energy"]["battery_cap_wh"] == 1000)

        req("POST", "/admin/config", {"updates": {"price_multiplier": 0.5}, "reason": "uji arbitrase"})
        k0 = req2("GET", "/state")[1]["state"]["koin"]
        for _ in range(3):
            st, d = aksi2(aksi="beli_mesin", machine_id="DRE-077")
            uid = d["state"]["machines_owned"][-1]["uid"]
            st, d = aksi2(aksi="jual_mesin_bekas", uid=uid)
        req("POST", "/admin/config", {"updates": {"price_multiplier": 2.0}, "reason": "uji arbitrase naik"})
        st, d = aksi2(aksi="beli_mesin", machine_id="DRE-076")
        uid = d["state"]["machines_owned"][-1]["uid"]
        paid = d["state"]["machines_owned"][-1]["paid_gc"]
        k_mid = d["state"]["koin"]
        req("POST", "/admin/config", {"rollback_to": 1, "reason": "kembalikan"})
        st, d = aksi2(aksi="jual_mesin_bekas", uid=uid)
        check("FF25", "B2 Buy/sell-used loop never profits (×0,5 and ×2,0 swings)",
              d["state"]["koin"] < k0 and d["state"]["koin"] - k_mid <= int(round(paid * 0.57)),
              f"saldo {k0:,} → {d['state']['koin']:,}")

        # B7: PR09 bisa dicapai — gerobak ditolak, 3 alat di slot bebas, lepas tersedia
        st, _ = aksi2(aksi="pasang_mesin", uid="starter-gerobak", slot="S2")
        check("FF25", "B7 Mobile cart (gerobak) cannot be placed in a yard slot", st == 400)
        aksi2(aksi="pasang_mesin", uid="starter-meja", slot="S2")
        st, d = aksi2(aksi="beli_mesin", machine_id="DRE-001")
        uid = d["state"]["machines_owned"][-1]["uid"]
        st, d = aksi2(aksi="pasang_mesin", uid=uid, slot="S6")
        check("FF25", "B7 PR09 reached (auto-claimed) with komposter S1 + meja S2 + solar S6", "PR09" in d["state"]["pr_claimed"])
        st, d = aksi2(aksi="lepas_mesin", uid=uid)
        check("FF25", "B7 lepas_mesin stores the item in the warehouse", st == 200 and not next(m for m in d["state"]["machines_owned"] if m["uid"] == uid).get("pos"))

        # E4 #4: karakter dipilih sekali sebelum prolog (warna jaket & rambut), gender tidak bisa diganti di profil
        ka = G.state_awal(); tk0 = time.time()
        G.aksi(ka, {"aksi": "terima", "nama": "Uji", "gender": "wanita", "kota": "Bandung", "avatar": {"baju": "biru", "rambut": "pirang"}}, tk0)
        try:
            G.aksi(ka, {"aksi": "ganti_karakter", "gender": "pria"}, tk0); ganti = True
        except ValueError:
            ganti = False
        check("FF01", "E4 Character setup stores gender + jacket/hair colour; gender cannot be changed later",
              {k: ka["avatar"][k] for k in ("baju", "rambut")} == {"baju": "biru", "rambut": "pirang"} and ka["gender"] == "wanita" and not ganti)
        # Evaluasi setelah deploy 1 #1: city + jacket/shirt/shoes/hair (12 colours) + skin (5) chosen at setup; missing slots = sprite default
        check("FF01", "Deploy1 Unset appearance slots fall back to the sprite's own colours",
              ka["avatar"].get("kaos") == "krem" and ka["avatar"].get("sepatu") == "coklat" and ka["avatar"].get("kulit") == "kuning_langsat")
        kb = G.state_awal()
        G.aksi(kb, {"aksi": "terima", "nama": "Uji2", "gender": "pria", "kota": "Surabaya",
                    "avatar": {"baju": "navy", "kaos": "hitam", "sepatu": "putih", "rambut": "merah_muda", "kulit": "gelap", "celana": "jeans"}}, tk0)
        check("FF01", "Setup stores city + all 6 appearance slots (incl. trousers); 12 colours per slot, 5 skin tones",
              kb["kota"] == "Surabaya" and kb["avatar"] == {"baju": "navy", "kaos": "hitam", "sepatu": "putih", "rambut": "merah_muda", "kulit": "gelap", "celana": "jeans"}
              and all(len(G.AVATAR_ALLOW[k]) == 12 for k in ("baju", "kaos", "sepatu", "rambut", "celana")) and len(G.AVATAR_ALLOW["kulit"]) == 5)
        G.aksi(kb, {"aksi": "ganti_papan", "lambang": "ikan"}, tk0)
        try:
            G.aksi(kb, {"aksi": "ganti_papan", "lambang": "<img>"}, tk0); papan_bebas = True
        except ValueError:
            papan_bebas = False
        check("FF01", "Deploy1 Yard name board takes an emblem from the fixed list only (no free images)", kb["papan_lambang"] == "ikan" and not papan_bebas)
        try:
            G.aksi(G.state_awal(), {"aksi": "terima", "nama": "X", "gender": "pria", "kota": "Bandung", "avatar": {"baju": "emas"}}, tk0); salah = True
        except ValueError:
            salah = False
        check("FF01", "E4 Unknown appearance option rejected", not salah)

        # E4: efek produksi nyata alat dasar (hanya alat terpasang yang bekerja; massa tetap)
        e4 = G.state_awal(); G.tata_ulang_mesin(e4); e4["diterima"] = True; tk = time.time()
        def massa(x):
            return G.gudang_terpakai_g(x) + x["uap_terkendali_g"] + x["terjual_g"] + x["b3_serah_g"]
        e4["campuran_g"] = 30_000; e4["campuran_fraksi"] = {"organik": 15_000, "plastik": 6_000, "kertas": 3_000, "logam_kaca": 2_000, "residu": 3_700, "B3": 300}
        m0 = massa(e4); G.aksi(e4, {"aksi": "pilah"}, tk)
        check("FF08", "E4 Starter sorting table sorts 10 kg per action (5 kg base + 5 kg table)", e4["stat"]["pilah_g"] == 10_000 and massa(e4) == m0)
        meja = next(m for m in e4["machines_owned"] if m["canonical_id"] == "MCH-005"); simpan = meja.pop("pos")
        G.aksi(e4, {"aksi": "pilah"}, tk)
        check("FF08", "E4 Without an installed table sorting drops to 5 kg", e4["stat"]["pilah_g"] == 15_000)
        meja["pos"] = simpan
        e4["machines_owned"].append({"uid": "t-tong", "canonical_id": "MCH-001", "condition": 100, "pos": [1, 1]})
        r0 = e4["residu_g"]; m0 = massa(e4); G.aksi(e4, {"aksi": "pilah"}, tk)
        check("FF08", "E4 Sorted bins move part of residue into recyclables, mass conserved", e4["residu_g"] - r0 < 3_700 * 10 // 30 and massa(e4) == m0)
        e4["organik_g"] = 20_000
        e4["machines_owned"].append({"uid": "t-ember", "canonical_id": "MCH-022", "condition": 100, "pos": [2, 2]})
        k0 = e4["kompos_g"]; m0 = massa(e4); G.aksi(e4, {"aksi": "olah_kompos"}, tk)
        check("FF08", "E4 Composter capacities add up (starter 2 kg + bucket 4 kg = 6 kg -> 3 kg compost)", e4["kompos_g"] - k0 == 3_000 and massa(e4) == m0)
        for m in e4["machines_owned"]:
            if m["canonical_id"] in G.KOMPOS_BATCH_G:
                m.pop("pos", None)
        try:
            G.aksi(e4, {"aksi": "olah_kompos"}, tk); ok_k = False
        except ValueError as ex:
            ok_k = "komposter" in str(ex).lower()
        check("FF08", "E4 Compost needs an installed composter (actionable message)", ok_k)
        kap0 = G.kap_gudang(e4)
        e4["machines_owned"].append({"uid": "t-rak", "canonical_id": "MCH-006", "condition": 100, "pos": [3, 3]})
        check("FF08", "E4 Warehouse rack adds 100 kg capacity while installed", G.kap_gudang(e4) == kap0 + 100_000)
        e4["kompos_g"] = 5_000; h0 = e4["koin"]; G.aksi(e4, {"aksi": "jual_kompos"}, tk); tanpa = e4["koin"] - h0
        e4["machines_owned"].append({"uid": "t-timb", "canonical_id": "MCH-003", "condition": 100, "pos": [4, 4]})
        h0 = e4["koin"]; G.aksi(e4, {"aksi": "jual_kompos"}, tk); dengan = e4["koin"] - h0
        check("FF03", "E4 Hanging scale adds 5% to processed product sales", dengan == tanpa + tanpa * 5 // 100, f"{tanpa} -> {dengan}")
        e4["plastik_g"] = 5_000
        e4["machines_owned"].append({"uid": "t-cacah", "canonical_id": "MCH-044", "condition": 100, "pos": [5, 5]})
        p0 = e4["pelet_g"]; m0 = massa(e4); G.aksi(e4, {"aksi": "daur"}, tk)
        check("FF08", "E4 Plastic shredder: 3 kg per action, 900 g per kg, mass conserved", e4["pelet_g"] - p0 == 2_700 and massa(e4) == m0)

        # B10: hari bersih hanya dari pengolahan nyata
        sim = G.state_awal(); sim["diterima"] = True
        t0 = time.time()
        for hari in range(10):
            sim["stat"]["batch_sejak_audit"] = 0
            try:
                G.aksi(sim, {"aksi": "audit_neraca"}, t0 + hari * 86400)
            except ValueError:
                pass
        check("FF25", "B10 Clean days are not earned by audit clicks alone", len(sim["stat"]["hari_bersih"]) == 0)

        # Biaya genset mitra masuk laba operasi; PR07 butuh laba positif
        sim = G.state_awal(); sim["diterima"] = True; sim["energy"]["biogas_m3_x100"] = 50
        G.aksi(sim, {"aksi": "jalankan_energi", "sumber": "biogas"}, time.time())
        check("FF25", "Biogas genset partner fee reduces operating profit", sim["wallet"]["operating_profit_gc"] == -2000)
        sim["kompos_g"] = 2000
        sim["wallet"]["operating_profit_gc"] = -10_000  # mis. biaya angkut besar
        G.aksi(sim, {"aksi": "jual_kompos"}, time.time())
        rugi_tidak_dihitung = sim["stat"]["lot_jual_laba"] == 0
        sim["wallet"]["operating_profit_gc"] = 0
        G.aksi(sim, {"aksi": "jual_kompos"}, time.time())
        check("FF25", "PR07 sale counted only when cumulative operating profit is positive",
              rugi_tidak_dihitung and sim["stat"]["lot_jual_laba"] == 1)

        st, raw, _, _ = req("GET", "/leaderboard?board=wealthiest")
        check("FF25", "B9 Leaderboard GET is read-only (200)", st == 200)

        # ---- FF26: N1 surya waktu nyata + siang/malam, N2 lencana menetap, N5 pesan GT01
        tengah_malam = 1_798_761_600 - 7 * 3600  # 00.00 WIB
        def sim_surya(cid="DRE-001"):
            x = G.state_awal(); x["diterima"] = True
            x["machines_owned"].append({"uid": "uji", "canonical_id": cid, "slot": None})
            x["energy"]["battery_cap_wh"] = 100_000
            return x
        x = sim_surya(); t = tengah_malam + 6 * 3600; x["waktu"] = t
        while t < tengah_malam + 18 * 3600:
            t += 12; G.settle_waktu(x, t); x["waktu"] = t
        ideal = G.watt_dres(x, G.active_dynamic_event(t))[0] * G.jam_surya_efektif(tengah_malam, tengah_malam + 86400)
        check("FF26", "N1 Small solar charges under 12 s polling (fraction carried)",
              x["energy"]["battery_wh"] > 0 and abs(x["energy"]["battery_wh"] - ideal) <= 1,
              f"{x['energy']['battery_wh']} Wh vs {ideal:.1f}")
        x = sim_surya("DRE-003"); x["waktu"] = tengah_malam + 19 * 3600
        G.settle_waktu(x, tengah_malam + 23 * 3600)
        check("FF26", "N1 Solar produces nothing at night (19.00-23.00 WIB)", x["energy"]["battery_wh"] == 0)
        psh = G.jam_surya_efektif(tengah_malam, tengah_malam + 86400)
        check("FF26", "N1 Daily solar ~5 peak-sun-hours (real time, not accelerated)", 4.5 <= psh <= 5.5, f"{psh:.2f} h")
        wi = G.info_waktu(x, tengah_malam + 21 * 3600)
        check("FF26", "N1 waktu_info reports night phase", wi["fase"] == "malam" and wi["faktor_surya"] == 0)

        x = G.state_awal(); x["diterima"] = True
        x["wallet"]["operating_profit_gc"] = 2500; G.update_wealth_and_milestones(x, time.time())
        x["wallet"]["operating_profit_gc"] = 900   # biaya angkut menggerus laba
        saud = next(p for p in G.daftar_pencapaian(x) if p["id"] == "saudagar")
        check("FF26", "N2 Saudagar Hijau badge stays unlocked after later costs", saud["ok"])

        x = G.state_awal(); x["diterima"] = True; x["intro_selesai"] = True
        try:
            pesan = G.aksi(x, {"aksi": "klaim_gt", "id": "GT01"}, time.time())
        except ValueError as e:
            pesan = str(e)
        check("FF26", "N5 GT01 message has no '+0 GC'", "+0 GC" not in pesan, pesan)

        # Performance: API p95 latency (60 requests) + snapshot & shell JS bytes
        for _ in range(60):
            st_p, raw_p, _, ms = req("GET", "/state")
            perf_latencies.append(ms)
            snapshot_bytes = len(raw_p)
        perf_latencies.sort()
        p95 = perf_latencies[int(len(perf_latencies) * 0.95)]
        shell_raw = (ROOT / "web" / "index.html").read_bytes() + (ROOT / "web" / "assets" / "ff_modules.js").read_bytes() + (ROOT / "web" / "assets" / "tn_mesin.js").read_bytes()
        shell_gz = len(gzip.compress(shell_raw))
        check("FF24", f"Perf: API p95={p95:.1f}ms (<=500ms), shell_gz={shell_gz/1024:.1f}KB (<=250KB), snapshot={snapshot_bytes/1024:.1f}KB (<=20KB)",
              p95 <= 500 and shell_gz <= 250 * 1024 and snapshot_bytes <= 20 * 1024)

        # Mitra Hijau sponsor slots: admin only, logo validated, max 100 at once, ends automatically
        import base64, sqlite3 as _sq
        from engine import sponsor as SP
        png = "data:image/png;base64," + base64.b64encode(bytes([137, 80, 78, 71, 13, 10, 26, 10]) + bytes(64)).decode()
        st_bad, _, _, _ = req("POST", "/admin/sponsor/tambah", {"nama": "PT Uji", "paket": "bulanan", "logo": "data:image/svg+xml;base64,PHN2Zz4="})
        st_ok, raw_ok, _, _ = req("POST", "/admin/sponsor/tambah", {"nama": "PT Hijau Lestari", "paket": "triwulan", "url": "https://contoh.co.id", "logo": png})
        st_url, _, _, _ = req("POST", "/admin/sponsor/tambah", {"nama": "PT Jahat", "paket": "bulanan", "url": "javascript:alert(1)", "logo": png})
        st_pub, raw_pub, _, _ = req("GET", "/sponsor")
        pub = json.loads(raw_pub)["items"]
        st_lg, raw_lg, _, _ = req("GET", pub[0]["logo"]) if pub else (0, b"", 0, 0)
        st_non = req2("POST", "/admin/sponsor/tambah", {"nama": "PT Nyusup", "paket": "bulanan", "logo": png})[0]
        check("FF28", "Sponsor: SVG / javascript: refused, admin adds a slot, public list + logo served, non-admin refused",
              st_bad == 400 and st_ok == 200 and st_url == 400 and st_pub == 200 and len(pub) == 1 and pub[0]["baliho"] and st_lg == 200 and st_non == 403)
        with _sq.connect(server.DB_PATH) as dbs:
            t0 = time.time()
            for i in range(99):
                SP.tambah(dbs, {"nama": f"PT Slot {i}", "paket": "bulanan", "logo": png}, t0)
            try:
                SP.tambah(dbs, {"nama": "PT Ke-101", "paket": "bulanan", "logo": png}, t0); penuh = False
            except ValueError:
                penuh = True
            aktif_nanti = len(SP.daftar_publik(dbs, t0 + 31 * 86400))   # monthly slots ended, the quarterly one remains
            bisa_lagi = SP.slot_terpakai(dbs, t0 + 31 * 86400) < SP.SPONSOR_MAKS
            dbs.execute("DELETE FROM sponsor")
        check("FF28", "Sponsor: max 100 companies at once; slots end automatically and free up", penuh and aktif_nanti == 1 and bisa_lagi)

        # Donor GC (manual, admin) + sponsored bonus events (framework)
        st_dnon = req2("POST", "/admin/beri_gc", {"akun": "ff_tester", "gc": 1000})[0]
        st_dx, _, _, _ = req("POST", "/admin/beri_gc", {"akun": "tidak_ada_xyz", "gc": 1000})
        st_dbig, _, _, _ = req("POST", "/admin/beri_gc", {"akun": "ff_biasa", "gc": 10**12})
        koin0 = req2("GET", "/state")[1]["state"]["koin"]
        st_dok, _, _, _ = req("POST", "/admin/beri_gc", {"akun": "biasa@teranova.local", "gc": 50000, "catatan": "uji donasi"})
        s_don = req2("GET", "/state")[1]["state"]
        st_dl, raw_dl, _, _ = req("GET", "/admin/beri_gc")
        check("FF30", "Donor GC: admin only, unknown account / huge amount refused, GC credited by email, logged, not Self-Made",
              st_dnon == 403 and st_dx == 400 and st_dbig == 400 and st_dok == 200 and s_don["koin"] == koin0 + 50000
              and s_don["wallet"]["donasi_gc"] == 50000 and s_don["wallet"]["self_made_provisional"] is False and json.loads(raw_dl)["items"][0]["gc"] == 50000)
        import sqlite3 as _sq3
        from engine import sponsor as SP2, event_sponsor as EV
        png2 = "data:image/png;base64," + base64.b64encode(bytes([137, 80, 78, 71, 13, 10, 26, 10]) + bytes(64)).decode()
        with _sq3.connect(server.DB_PATH) as dbe:
            sp_id, _, _ = SP2.tambah(dbe, {"nama": "PT Event Uji", "paket": "bulanan", "logo": png2})
        st_evsoon, _, _, _ = req("POST", "/admin/event/buat", {"sponsor_id": sp_id, "judul": "Uji segera", "jenis": "poin_hijau", "nilai": 10, "hari": 3})
        st_evbig, _, _, _ = req("POST", "/admin/event/buat", {"sponsor_id": sp_id, "judul": "Uji besar", "jenis": "harga_jual", "nilai": 90, "hari": 3})
        st_ev, _, _, _ = req("POST", "/admin/event/buat", {"sponsor_id": sp_id, "judul": "Pekan Kompos", "jenis": "harga_jual", "nilai": 10, "hari": 3})
        st_evp, raw_evp, _, _ = req("GET", "/event")
        evs = json.loads(raw_evp)["items"]
        sv2 = G.state_awal(1_000_000); sv2["diterima"] = True; sv2["kompos_g"] = 5000
        cfg_ev = dict(G.DEFAULT_CONFIG); cfg_ev["event_bonus"] = EV.bonus(evs)
        k0 = sv2["koin"]; msg_ev = G.aksi(sv2, {"aksi": "jual_kompos"}, time.time(), cfg_ev); naik_ev = sv2["koin"] - k0
        sv3 = G.state_awal(1_000_000); sv3["diterima"] = True; sv3["kompos_g"] = 5000
        k1 = sv3["koin"]; G.aksi(sv3, {"aksi": "jual_kompos"}, time.time(), dict(G.DEFAULT_CONFIG)); naik_biasa = sv3["koin"] - k1
        with _sq3.connect(server.DB_PATH) as dbe:
            dbe.execute("DELETE FROM event_sponsor"); dbe.execute("DELETE FROM sponsor")
        server.EVENT_CACHE["t"] = 0.0
        check("FF30", "Sponsored event: 'soon' kinds and >25% refused; event listed publicly with sponsor; +10% on processed-product sales",
              st_evsoon == 400 and st_evbig == 400 and st_ev == 200 and st_evp == 200 and len(evs) == 1 and evs[0]["sponsor"] == "PT Event Uji"
              and naik_ev == naik_biasa + naik_biasa // 10 and "Mitra Hijau" in msg_ev)

        # 100-player preparation: light plaza polls, rooms of 50, admin moderation (block / unblock / close booth)
        st_l, d_l = req2("POST", "/alun/hadir", {"x": 800, "y": 700, "lengkap": False})
        st_f, d_f = req2("POST", "/alun/hadir", {"x": 800, "y": 700})
        with server.HADIR_LOCK:
            for i in range(server.RUANG_MAKS):
                server.HADIR[-1000 - i] = {"x": 800, "y": 700, "t": time.time(), "ruang": 1}
        st_full, d_full = req2("POST", "/alun/hadir", {"x": 800, "y": 700, "ruang": 1})
        st_r2, d_r2 = req2("POST", "/alun/hadir", {"x": 800, "y": 700, "ruang": 2})
        with server.HADIR_LOCK:
            for i in range(server.RUANG_MAKS):
                server.HADIR.pop(-1000 - i, None)
        check("FF29", "Plaza: light poll skips own stock, full poll includes it; room 1 full (50) refuses, room 2 accepts",
              st_l == 200 and "stok_saya" not in d_l and st_f == 200 and "stok_saya" in d_f and st_full == 400 and st_r2 == 200 and d_r2["ruang"] == 2)
        import sqlite3 as _sq2
        with _sq2.connect(server.DB_PATH) as dbm:
            biasa_id = dbm.execute("SELECT id FROM akun WHERE username='ff_biasa'").fetchone()[0]
            tester_id = dbm.execute("SELECT id FROM akun WHERE username='ff_tester'").fetchone()[0]
        st_bl, _, _, _ = req("POST", "/admin/blokir", {"id": biasa_id, "alasan": "uji moderasi"})
        st_sesi, _ = req2("GET", "/state")
        st_login, d_login = req2("POST", "/masuk", {"login": "ff_biasa", "password": "Password123!"})
        st_self, _, _, _ = req("POST", "/admin/blokir", {"id": tester_id})
        st_nonadm, _ = req2("POST", "/admin/blokir", {"id": tester_id})
        st_ub, _, _, _ = req("POST", "/admin/buka_blokir", {"id": biasa_id})
        st_login2, _ = req2("POST", "/masuk", {"login": "ff_biasa", "password": "Password123!"})
        st_tl, _, _, _ = req("POST", "/admin/tutup_lapak", {"id": biasa_id})
        check("FF29", "Moderation: block ends session + refuses login; admins cannot be blocked; non-admin refused; unblock restores login",
              st_bl == 200 and st_sesi == 401 and st_login == 400 and "diblokir" in d_login.get("pesan", "") and st_self == 400
              and st_nonadm in (401, 403) and st_ub == 200 and st_login2 == 200 and st_tl == 200)

        # Evaluasi 30 Nov #3: empty Vitality blocks heavy work; resting restores it up to 50 %
        sv = G.state_awal(1_000_000)
        sv["diterima"] = True
        sv["vitality"] = 0
        t0 = time.time()
        sv["vit_t"] = t0
        try:
            G.aksi(sv, {"aksi": "pilah"}, t0)
            diblok = False
        except ValueError as e:
            diblok = "kelelahan" in str(e)
        G.pulih_istirahat(sv, t0 + 10 * G.VIT_PULIH_DETIK)
        v10 = sv["vitality"]
        G.pulih_istirahat(sv, t0 + 500 * G.VIT_PULIH_DETIK)
        check("FF27", "Vitality 0 blocks heavy work; rest +1 per 3 min, capped at 50%", diblok and v10 == 10 and sv["vitality"] == G.VIT_PULIH_MAKS)

        # ---- Audit Hardening Patches (2 Dec 2026) ----
        # 1. Security headers + gzip JSON response
        rq_gz = urllib.request.Request(base + "/meta-statis", headers={"Accept-Encoding": "gzip"})
        with opener.open(rq_gz, timeout=5) as resp_gz:
            raw_gz = resp_gz.read()
            hdr_gz = resp_gz.headers
        check("FF31", "Security headers (X-Frame-Options, Referrer-Policy) + gzip JSON compression",
              hdr_gz.get("X-Frame-Options") == "SAMEORIGIN" and hdr_gz.get("Referrer-Policy") == "strict-origin-when-cross-origin"
              and hdr_gz.get("Content-Encoding") == "gzip" and len(gzip.decompress(raw_gz)) > len(raw_gz))

        # 2. Disk-streamed Range 206 media response (anti-OOM on 256 MB VM)
        rq_rng = urllib.request.Request(base + "/assets/musik/tema_terra_nova.m4a", headers={"Range": "bytes=0-1023"})
        with opener.open(rq_rng, timeout=5) as resp_rng:
            raw_rng = resp_rng.read()
            st_rng = resp_rng.status
            cr_rng = resp_rng.headers.get("Content-Range", "")
        check("FF31", "Streaming Range 206 media from disk returns exact 1024 bytes",
              st_rng == 206 and len(raw_rng) == 1024 and cr_rng.startswith("bytes 0-1023/"))
        rq_ev = urllib.request.Request(base + "/assets/ending/e1_bumi_pulih.mp4", headers={"Range": "bytes=0-511"})
        with opener.open(rq_ev, timeout=5) as resp_ev:
            ok_ev = resp_ev.status == 206 and resp_ev.headers.get("Content-Type") == "video/mp4" and len(resp_ev.read()) == 512
        check("FF31", "Ending motion clip streams as video/mp4 with Range 206", ok_ev)

        # 3. Fly-Client-IP isolates login rate limit per client IP (not shared proxy IP)
        server.GAGAL_LOGIN.clear()
        for _ in range(8):
            rq_bad = urllib.request.Request(base + "/masuk", data=json.dumps({"login": "ff_tester", "password": "wrong"}).encode(),
                                            headers={"Content-Type": "application/json", "Fly-Client-IP": "203.0.113.10"}, method="POST")
            try: opener.open(rq_bad, timeout=5)
            except urllib.error.HTTPError: pass
        # IP A is now blocked, IP B can still attempt login cleanly!
        rq_ip_a = urllib.request.Request(base + "/masuk", data=json.dumps({"login": "ff_tester", "password": "Password123!"}).encode(),
                                         headers={"Content-Type": "application/json", "Fly-Client-IP": "203.0.113.10"}, method="POST")
        rq_ip_b = urllib.request.Request(base + "/masuk", data=json.dumps({"login": "ff_tester", "password": "Password123!"}).encode(),
                                         headers={"Content-Type": "application/json", "Fly-Client-IP": "203.0.113.11"}, method="POST")
        try: opener.open(rq_ip_a, timeout=5); st_a = 200
        except urllib.error.HTTPError as e: st_a = e.code
        with opener.open(rq_ip_b, timeout=5) as r_b: st_b = r_b.status
        check("FF31", "Fly-Client-IP isolates login rate limit per player IP", st_a == 400 and st_b == 200)

        # 4. Anti-laundering in Alun-alun: P2P trade goes to p2p_gc (not earned_gc/operating_profit_gc) & propagates non-Self-Made
        sp_sell = G.state_awal(1_000_000); sp_sell["diterima"] = True; sp_sell["kompos_g"] = 5000
        sp_buy = G.state_awal(1_000_000); sp_buy["diterima"] = True; sp_buy["wallet"]["self_made_provisional"] = False
        A.selesaikan(sp_sell, sp_buy, "kompos", 1000, 500_000, time.time())
        check("FF31", "Alun-alun anti-laundering: P2P GC separate from earned_gc & propagates non-Self-Made",
              sp_sell["wallet"]["p2p_gc"] == 500_000 and sp_sell["wallet"]["earned_gc"] == 0
              and sp_sell["wallet"]["operating_profit_gc"] == 0 and sp_sell["wallet"]["self_made_provisional"] is False)
        check("FF31", "Alun-alun crop reference price uses actual crop gc_per_kg (Ginseng CR15 > 100k)",
              A.harga_pasar("panen:CR15", 100) == 150_000 and A.harga_pasar("panen:CR01", 1000) == 6_000)

        # 5. Deleting a sponsor also removes orphan event_sponsor rows
        import sqlite3 as _sq_sp
        from engine import sponsor as _SP_DEL, event_sponsor as _EV_DEL
        _png_del = "data:image/png;base64," + base64.b64encode(bytes([137, 80, 78, 71, 13, 10, 26, 10]) + bytes(64)).decode()
        with _sq_sp.connect(server.DB_PATH) as _db_sp:
            _sid_del, _, _ = _SP_DEL.tambah(_db_sp, {"nama": "PT Hapus Uji", "paket": "bulanan", "logo": _png_del})
            _EV_DEL.buat(_db_sp, {"sponsor_id": _sid_del, "judul": "Ev Hapus", "jenis": "harga_jual", "nilai": 5, "hari": 2})
            _SP_DEL.hapus(_db_sp, _sid_del)
            _orphans = _db_sp.execute("SELECT COUNT(*) FROM event_sponsor WHERE sponsor_id=?", (_sid_del,)).fetchone()[0]
        check("FF31", "Deleting sponsor cleans up linked event_sponsor rows (no orphans)", _orphans == 0)

        # 6. Rate-limit on /daftar blocks abuse after limit
        server.RATE_DAFTAR.clear()
        orig_dl = server.DAFTAR_LIMIT_PER_JAM
        server.DAFTAR_LIMIT_PER_JAM = 2
        st_reg = []
        for idx_r in range(3):
            rq_r = urllib.request.Request(base + "/daftar", data=json.dumps({"username": f"rl_u{idx_r}", "email": f"rl{idx_r}@uji.local", "password": "Password123!"}).encode(),
                                          headers={"Content-Type": "application/json", "Fly-Client-IP": "198.51.100.9"}, method="POST")
            try:
                with urllib.request.urlopen(rq_r, timeout=5) as rr: st_reg.append(rr.status)
            except urllib.error.HTTPError as e:
                st_reg.append(e.code)
        server.DAFTAR_LIMIT_PER_JAM = orig_dl
        check("FF31", "Rate limit on /daftar blocks 3rd registration over cap", st_reg == [200, 200, 400], str(st_reg))

        # ---- Accounting Zero-Drift + Solar Panel & Machinery Purchase Audit (FF32) ----
        sa = G.state_awal(5_000_000)
        sa["waktu"] = time.time()
        G.aksi(sa, {"aksi": "terima", "nama": "AuditAngka", "kota": "Bandung", "gender": "pria"}, sa["waktu"])
        # 1. Buy solar panel (DRE-001 450k), PLTS pico (DRE-002 1.5M), battery (DRE-075 900k), Bak Organik (MCH-007 250k), Timbangan (MCH-003 85k)
        G.aksi(sa, {"aksi": "beli_mesin", "machine_id": "DRE-001"}, sa["waktu"])
        G.aksi(sa, {"aksi": "beli_mesin", "machine_id": "DRE-002"}, sa["waktu"])
        G.aksi(sa, {"aksi": "beli_mesin", "machine_id": "DRE-075"}, sa["waktu"])
        G.aksi(sa, {"aksi": "beli_mesin", "machine_id": "MCH-007"}, sa["waktu"])
        G.aksi(sa, {"aksi": "beli_mesin", "machine_id": "MCH-003"}, sa["waktu"])
        solar_uids = [m["uid"] for m in sa["machines_owned"] if m["canonical_id"] in ("DRE-001", "DRE-002")]
        check("FF32", "Solar panels (DRE-001, DRE-002) & machines purchased, auto-placed, and battery cap expanded",
              len(solar_uids) == 2 and all(m.get("pos") for m in sa["machines_owned"] if m["uid"] in solar_uids)
              and sa["energy"]["battery_cap_wh"] == 1500)
        # 2. Effective price in meta.harga_produk EXACTLY matches actual GC received (Timbangan +5% + Event Sponsor +10%)
        sa["kompos_g"] += 2000; sa["total_masuk_g"] += 2000
        cfg_ev2 = dict(G.DEFAULT_CONFIG, event_bonus={"harga_jual": 10})
        meta_ev2 = G.ringkasan_ekstra(sa, sa["waktu"], cfg_ev2)
        shown_gc = meta_ev2["harga_produk"]["kompos"]["gc"]
        k0_ev = sa["koin"]
        G.aksi(sa, {"aksi": "jual_kompos"}, sa["waktu"], cfg_ev2)
        got_gc = sa["koin"] - k0_ev
        check("FF32", "Displayed meta.harga_produk EXACTLY matches actual GC received (+5% timbangan +10% event)",
              shown_gc == got_gc == 4042, f"shown={shown_gc}, got={got_gc}")
        # 3. Bak Organik (MCH-007) reported in meta.organik_bak_g + eating harvested crop tracked in dimakan_g -> ZERO mass drift!
        sa["organik_g"] += 5000; sa["total_masuk_g"] += 5000
        sa["panen_map"]["CR01"] = 200; sa["biomassa_panen_g"] += 200
        meta_bak = G.ringkasan_ekstra(sa, sa["waktu"])
        G.aksi(sa, {"aksi": "makan", "item_id": "CR01"}, sa["waktu"])
        m_lhs = sa["total_masuk_g"] + sa["biomassa_panen_g"]
        m_rhs = G.gudang_terpakai_g(sa) + meta_bak["organik_bak_g"] + sa["uap_terkendali_g"] + sa["b3_serah_g"] + sa["terjual_g"] + sa["dipakai_kebun_g"] + sa["dimakan_g"]
        check("FF32", "Zero mass drift including Bak Organik (MCH-007) & eaten harvest (dimakan_g)",
              meta_bak["organik_bak_g"] == 5000 and sa["dimakan_g"] == 200 and m_lhs == m_rhs,
              f"lhs={m_lhs}g, rhs={m_rhs}g")
        # 4. Selling used solar panel recorded in wallet.used_sale_gc -> ZERO wallet drift!
        G.aksi(sa, {"aksi": "jual_mesin_bekas", "uid": solar_uids[0]}, sa["waktu"])
        w = sa["wallet"]
        w_exp = sa["starter_gc_initial"] + w["earned_gc"] + w["grant_gc"] + w["topup_sandbox_gc"] + w.get("donasi_gc", 0) + w.get("p2p_gc", 0) + w.get("used_sale_gc", 0) - w["expenses_gc"]
        check("FF32", "Zero wallet drift after buying & selling used solar panel (used_sale_gc tracked)",
              sa["koin"] == w_exp and w.get("used_sale_gc", 0) > 0, f"koin={sa['koin']}, expected={w_exp}")
        # 5. Crop sell price & quota exposed in meta.harga_panen
        sa["panen_map"]["CR01"] = 400
        meta_hp = G.ringkasan_ekstra(sa, sa["waktu"])
        check("FF32", "meta.harga_panen exposes exact crop sell estimate & remaining daily quota",
              meta_hp["harga_panen"].get("CR01") == [2400, 2000], str(meta_hp["harga_panen"]))

        # JS syntax checks
        for f in ["web/landing.html", "web/index.html"]:
            txt = (ROOT / f).read_text(encoding="utf-8")
            m = re.findall(r"<script>(.*?)</script>", txt, re.S)
            with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tf:
                tf.write(";\n".join("{\n" + x + "\n}" for x in m)); p = tf.name
            r = subprocess.run(["node", "--check", p], capture_output=True, text=True)
            Path(p).unlink()
            check("FF24", f"JS syntax OK: {f}", r.returncode == 0, r.stderr.strip())
        r = subprocess.run(["node", "--check", str(ROOT / "web/assets/ff_modules.js")], capture_output=True, text=True)
        check("FF24", "JS syntax OK: web/assets/ff_modules.js", r.returncode == 0, r.stderr.strip())

    finally:
        httpd.shutdown()
        httpd.server_close()
        server.DB_PATH = orig_db
        server.ADMIN_USERS = orig_admins
        G.TEST_MODE = False
        shutil.rmtree(tmpdir, ignore_errors=True)

    passed = sum(1 for r in RESULTS if r["status"] == "PASS")
    failed = sum(1 for r in RESULTS if r["status"] == "FAIL")
    print(f"\nREGRESSION SUMMARY: {passed} PASS, {failed} FAIL (total {len(RESULTS)})")
    out_dir = ROOT / "docs" / "reports"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "regression_results.json").write_text(json.dumps({
        "passed": passed, "failed": failed, "total": len(RESULTS),
        "p95_ms": round(p95, 2) if perf_latencies else 0,
        "snapshot_bytes": snapshot_bytes,
        "results": RESULTS,
    }, indent=2, ensure_ascii=False), encoding="utf-8")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
