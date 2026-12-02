"""Alun-alun Bersama (Evaluasi setelah deploy 2 #3 + deploy 3 #8-12): shared map where all players meet.

Players see each other (character name above the head) and can only interact by trading. A player opens a booth
(toko) with a name of their choice at their spot on the plaza and lists goods in it; the booth stays open while they
are offline. Visitors enter the booth and check out one or more items. Only goods that the market does NOT sell can be
traded (player-made products and harvests), prices are free (0 = gift) and always in Gaia Coin (GC), the only
currency. Stock is checked again at checkout inside one database transaction that updates both players, so goods and
coins are never duplicated or lost.
"""
from .gameplay import HARGA_PRODUK_REALISTIS, KREASI, gudang_terpakai_g, kap_gudang, update_wealth_and_milestones, perlu, get_crop

# products that the market only BUYS (never sells) + harvested crops ("panen:CR01")
PRODUK = {k: v[0] for k, v in HARGA_PRODUK_REALISTIS.items()}
REF_GC_PER_KG = {k: v[2] * 1000 / v[1] for k, v in HARGA_PRODUK_REALISTIS.items()}
NAMA_PRODUK = {"kompos": "Kompos", "pelet": "Pelet plastik", "pot": "Pot daur ulang", "kertas": "Kertas terpilah", "logam": "Logam & kaca"}
GRAM_MIN, GRAM_MAKS, HARGA_MAKS, LAPAK_MAKS = 100, 25000, 10_000_000, 6
HADIR_DETIK = 15          # a player counts as present for 15 s after the last position update
NAMA_TOKO_MAKS = 24


def _panen_id(barang):
    return barang[6:] if barang.startswith("panen:") else None


def _kreasi_id(barang):   # deploy 4 #8: products of the Transformasi Sampah kiosk, traded per piece
    k = barang[7:] if barang.startswith("kreasi:") else None
    return k if k in KREASI else None


def nama_barang(barang):
    kid = _kreasi_id(barang)
    if kid:
        return KREASI[kid]["nama"]
    cid = _panen_id(barang)
    if cid:
        c = get_crop(cid)
        return f"Sayur {c['nama']}" if c else "Hasil panen"
    return NAMA_PRODUK.get(barang, barang)


def stok(s, barang):
    kid = _kreasi_id(barang)
    if kid:
        return s.get("kreasi", {}).get(kid, 0) * KREASI[kid]["berat_g"]
    cid = _panen_id(barang)
    return s.get("panen_map", {}).get(cid, 0) if cid else s.get(PRODUK.get(barang, ""), 0)


def ubah_stok(s, barang, delta):
    kid = _kreasi_id(barang)
    if kid:
        s.setdefault("kreasi", {})[kid] = s["kreasi"].get(kid, 0) + delta // KREASI[kid]["berat_g"]
        return
    cid = _panen_id(barang)
    if cid:
        s.setdefault("panen_map", {})[cid] = s["panen_map"].get(cid, 0) + delta
    else:
        s[PRODUK[barang]] += delta


def barang_sah(barang):
    cid = _panen_id(barang)
    return (cid is not None and get_crop(cid) is not None) or barang in PRODUK or _kreasi_id(barang) is not None


def harga_pasar(barang, gram):
    """Reference shown next to an offer (the seller still picks any price)."""
    kid = _kreasi_id(barang)
    if kid:
        return KREASI[kid]["ref"] * (gram // KREASI[kid]["berat_g"])
    cid = _panen_id(barang)
    if cid:
        crop = get_crop(cid)
        per_kg = crop["gc_per_kg"] if crop else 4800
    else:
        per_kg = REF_GC_PER_KG.get(barang, 0)
    return int(round(per_kg * gram / 1000))


def cek_tawaran(s, barang, gram, harga):
    perlu(barang_sah(barang), "Barang ini tidak bisa dijual di lapak (yang dijual di Pasar tidak boleh).")
    kid = _kreasi_id(barang)
    if kid:
        b = KREASI[kid]["berat_g"]
        perlu(isinstance(gram, int) and gram >= b and gram % b == 0 and gram // b <= 10, "Jumlah barang kreasi 1–10 buah.")
    else:
        perlu(isinstance(gram, int) and GRAM_MIN <= gram <= GRAM_MAKS and gram % 100 == 0, "Jumlah harus 100 g – 25 kg (kelipatan 100 g).")
    perlu(isinstance(harga, int) and 0 <= harga <= HARGA_MAKS, f"Harga 0 (gratis) sampai {HARGA_MAKS:,} GC.".replace(",", "."))
    perlu(stok(s, barang) >= gram, f"Stok {nama_barang(barang).lower()} di gudangmu kurang.")


def bersih_nama_toko(nama):
    nama = " ".join(str(nama or "").split())[:NAMA_TOKO_MAKS]
    return "".join(ch for ch in nama if ch.isprintable() and ch not in "<>\"'`") or "Lapak Hijau"


def selesaikan(penjual, pembeli, barang, gram, harga, kini):
    """Move goods seller -> buyer and coins (GC only) buyer -> seller. Raises ValueError (nothing changed)."""
    perlu(stok(penjual, barang) >= gram, "Stok penjual sudah habis; barang ini ditutup.")
    perlu(pembeli["koin"] >= harga, "Saldo Gaia Coin-mu belum cukup.")
    perlu(kap_gudang(pembeli) - gudang_terpakai_g(pembeli) >= gram, "Gudangmu tidak cukup untuk barang ini.")
    ubah_stok(penjual, barang, -gram)
    penjual["terjual_g"] += gram                  # leaves the seller's mass ledger as a sale
    penjual["koin"] += harga
    # Anti-laundering (GME v1.0): perdagangan antar-pemain dicatat terpisah di p2p_gc agar tidak mencuci
    # modal akun tumbal/donasi menjadi earned_gc, operating_profit_gc, atau status Self-Made.
    penjual["wallet"]["p2p_gc"] = penjual["wallet"].get("p2p_gc", 0) + harga
    if harga > 0 and not pembeli["wallet"].get("self_made_provisional", True):
        penjual["wallet"]["self_made_provisional"] = False
    st = penjual["stat"]; st["jual_antar_pemain"] = st.get("jual_antar_pemain", 0) + 1
    ubah_stok(pembeli, barang, gram)
    pembeli["total_masuk_g"] += gram              # enters the buyer's mass ledger as incoming material
    pembeli["koin"] -= harga
    pembeli["wallet"]["expenses_gc"] = pembeli["wallet"].get("expenses_gc", 0) + harga
    st = pembeli["stat"]; st["beli_antar_pemain"] = st.get("beli_antar_pemain", 0) + 1
    update_wealth_and_milestones(penjual, kini)
    update_wealth_and_milestones(pembeli, kini)


def barang_milik(s):
    """What this player could put in a booth right now (goods the market does not sell)."""
    out = [{"barang": k, "nama": NAMA_PRODUK[k], "gram": s.get(v, 0)} for k, v in PRODUK.items()]
    for cid, g in sorted(s.get("panen_map", {}).items()):
        if g > 0 and get_crop(cid):
            out.append({"barang": f"panen:{cid}", "nama": nama_barang(f"panen:{cid}"), "gram": g})
    for kid, n in sorted(s.get("kreasi", {}).items()):
        if n > 0 and kid in KREASI:
            out.append({"barang": f"kreasi:{kid}", "nama": KREASI[kid]["nama"], "gram": n * KREASI[kid]["berat_g"], "buah": n, "berat_g": KREASI[kid]["berat_g"]})
    return out


def profil_publik(s):
    """What other players may see: character, city, tier and progress (never username, e-mail or balance)."""
    st = s.get("stat", {})
    return {
        "nama": s.get("nama", "Penjaga Bumi"), "kota": s.get("kota", ""), "gender": s.get("gender", "pria"),
        "avatar": s.get("avatar", {}), "tier": s.get("tier", "Awaken"), "poin": s.get("poin", 0),
        "papan_lambang": s.get("papan_lambang", "daun"),
        "pungut": st.get("pungut", 0), "tier_naik": len(s.get("gt_claimed", [])), "misi": len(s.get("pr_claimed", [])),
        "quote": (s.get("public_profile") or {}).get("quote", "") if (s.get("public_profile") or {}).get("opt_in") else "",
    }
