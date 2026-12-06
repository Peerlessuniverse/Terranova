# Kebijakan Keamanan

Terra Granuma menyimpan akun pemain (nama pengguna, email, dan hash kata sandi), jadi laporan celah keamanan kami tanggapi dengan serius.

## Melaporkan celah

**Jangan membuka issue publik** untuk celah keamanan. Laporkan secara privat lewat
**[GitHub → tab Security → Report a vulnerability](https://github.com/Peerlessuniverse/Terranova/security/advisories/new)**.

Sertakan:

- jenis celah dan bagian yang terdampak (rute, berkas, atau fitur);
- langkah untuk mereproduksinya;
- dampak yang mungkin terjadi.

Kami berusaha membalas dalam 7 hari dan akan memberi kabar sampai celahnya diperbaiki. Pelapor akan disebut di catatan rilis bila bersedia.

## Batasan pengujian

- Uji hanya pada salinan lokal (`npx wrangler dev`), bukan pada server produksi terragranuma.sampahku.com.
- Jangan mengakses, mengubah, atau menghapus data pemain lain, dan jangan melakukan uji beban atau DoS ke server produksi.
