# 🌏 Terra Granuma — Peradaban Bumi Baru

**Game edukasi pengelolaan sampah berbasis browser.** Pemain mengurus lahan kecil di tepi jalan dan sungai: memungut dan memilah sampah, mengolahnya menjadi kompos, pelet plastik, BBM, dan listrik, berkebun, berdagang dengan pemain lain, sampai dipilih Gaia untuk membangun kawasan pabrik sampah yang menerangi rumah warga.

*An open-source educational browser game about waste management (Indonesian language). Code: AGPL-3.0 · Assets: CC BY-NC 4.0.*

▶ **Main sekarang:** <https://terragranuma.sampahku.com> · dibuat oleh [Sampahku.com](https://sampahku.com)

---

## ✨ Fitur utama

- **Siklus nyata pengelolaan sampah:** pungut → pilah 6 fraksi (organik, plastik, kertas, logam/kaca, residu, B3) → olah → jual, dengan neraca massa yang tercatat.
- **Pasar Kota** dengan 9 NPC: pengepul, daur ulang, tani & benih, warung, bengkel alat (beli/sewa), transformasi sampah (kreasi & pirolisis plastik → BBM), toko sirkular (membeli kembali BBM dan produk kreasi), toko energi, dan pojok peneliti.
- **Energi dari sampah:** biogas, genset, surya, angin, mikrohidro, baterai, dan WTE.
- **Karma Bumi**, 9 tingkat dari *Awaken* sampai *God*, 8 lencana bertingkat, misi, dan papan peringkat.
- **Alun-alun bersama:** bertemu dan berdagang dengan pemain lain secara langsung (ruang 50 pemain).
- **Kawasan Pabrik:** wilayah lanjutan dengan truk sampah warga setiap pagi dan listrik WTE untuk 11 rumah.
- Panduan Gaia di dalam game, sinematik pembuka dan penutup, Gaia Radio.

## 🧱 Teknologi

| Bagian | Teknologi |
|---|---|
| Server & API | [Cloudflare Workers](https://developers.cloudflare.com/workers/) (TypeScript), satu berkas entri `cloudflare/src/index.ts` |
| Database | [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite), skema di `cloudflare/migrations/` |
| Logika game | `cloudflare/src/engine/` (deterministik, tanpa dependensi) |
| Klien | HTML + Canvas + JavaScript murni (`web/`), tanpa framework dan tanpa build step |
| Login | Akun + kata sandi (PBKDF2-SHA256) dan Google OAuth (opsional) |

> Folder `engine/` + `server.py` adalah prototipe Python lama (v0.8) yang dipertahankan sebagai referensi. Versi yang berjalan di produksi adalah `cloudflare/`.

## 🚀 Menjalankan di komputer sendiri

Butuh [Node.js](https://nodejs.org/) 18 atau lebih baru. Tidak perlu akun Cloudflare untuk mode lokal.

```bash
git clone https://github.com/Peerlessuniverse/Terranova.git
cd Terranova/cloudflare
npm install
npm run types                                     # buat definisi tipe Worker (untuk pemeriksaan TypeScript)
npm run db:local                                  # buat database D1 lokal dari migrations/
npm run sync                                      # salin web/ ke public/ dan siapkan katalog
npx wrangler dev --var TN_ADMIN_USERS:namamu      # jalankan server lokal
```

Buka <http://127.0.0.1:8787>, daftar akun dengan nama pengguna `namamu`, dan menu **🛠️ Admin** akan muncul untukmu. Setiap kali mengubah berkas di `web/`, jalankan `npm run sync` lagi. Dokumentasi prototipe lama ada di [docs/README_prototipe_v0.8.md](docs/README_prototipe_v0.8.md).

**Login Google (opsional):** buat OAuth Client di Google Cloud Console dengan redirect `http://127.0.0.1:8787/auth/google/callback`, lalu simpan kuncinya di `cloudflare/.dev.vars` (jangan di-commit):

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

**Deploy ke akun Cloudflare sendiri:** buat database D1 (`npx wrangler d1 create <nama>`), ganti `account_id` dan `database_id` di `cloudflare/wrangler.jsonc`, jalankan `npm run db:remote`, lalu `npm run deploy`. Kunci Google diset dengan `npx wrangler secret put GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET`.

## 🗂️ Struktur folder

```
cloudflare/
  src/index.ts          rute HTTP: akun, /state, /aksi, alun-alun, admin, leaderboard
  src/auth.ts           hash kata sandi, sesi, rate limit
  src/engine/           aturan game: gameplay.ts, constants.ts, catalog.ts, alun.ts, sponsor & event
  src/data/             katalog bahan/mesin/benih (dibuat oleh skrip sync)
  migrations/           skema database D1
  scripts/sync-assets.mjs  menyalin web/ ke public/
web/
  index.html            seluruh klien game (canvas + UI)
  landing.html          halaman depan, pendaftaran, dan setup karakter
  assets/               sprite, gambar, musik, efek suara, modul UI (ff_modules.js)
cinematic-web/runtime/  sinematik pembuka (disajikan di /intro/)
docs/                   spesifikasi desain, katalog, dan laporan pengujian
tools/                  skrip pendukung (pembuat aset, simulasi ekonomi, uji beban versi Python)
engine/, server.py      prototipe Python lama (referensi)
```

## 🤝 Berkontribusi

Kontribusi sangat diterima: perbaikan bug, materi edukasi, terjemahan, aksesibilitas, atau fitur baru. Baca [CONTRIBUTING.md](CONTRIBUTING.md) sebelum membuat pull request. Untuk celah keamanan, ikuti [SECURITY.md](SECURITY.md) (jangan dibuka sebagai issue publik).

## 📜 Lisensi

- **Kode** (semua berkas program: `.ts`, `.js`, `.py`, `.html`, `.css`, skrip, dan konfigurasi) dilisensikan di bawah **[GNU AGPL-3.0](LICENSE)**. Kamu bebas memakai, mengubah, dan membagikannya. Jika kamu menjalankan versi yang sudah diubah sebagai layanan online, kode sumber perubahannya wajib dibuka untuk penggunanya dengan lisensi yang sama.
- **Aset** (gambar, sprite, ilustrasi, video, musik, voice-over, dan teks cerita) dilisensikan di bawah **[CC BY-NC 4.0](LICENSE-ASSETS.md)**: boleh dipakai dan diubah untuk keperluan non-komersial dengan menyebut sumbernya. Rincian dan pengecualiannya ada di [LICENSE-ASSETS.md](LICENSE-ASSETS.md).
- **Nama dan logo** "Terra Granuma" dan "Sampahku" adalah identitas proyek dan **tidak** termasuk dalam kedua lisensi di atas. Fork boleh, asalkan memakai nama dan logo sendiri.

© 2026 Sampahku.com dan para kontributor.
