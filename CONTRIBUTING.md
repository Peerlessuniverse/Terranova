# Berkontribusi ke Terra Granuma

Terima kasih sudah ingin membantu! Proyek ini adalah game edukasi, jadi kontribusi berupa materi belajar yang akurat sama berharganya dengan kode.

## Cara mulai

1. Fork repositori ini, lalu buat branch baru dari `main` (misalnya `perbaiki-kios-pasar`).
2. Jalankan game secara lokal (lihat bagian *Menjalankan di komputer sendiri* di [README.md](README.md)).
3. Buat perubahanmu, lalu periksa:
   - `cd cloudflare && npm run types && npx tsc --noEmit` lolos tanpa error;
   - game terbuka di browser tanpa error di konsol, dan fitur yang kamu ubah sudah dicoba.
4. Kirim pull request ke `main` dengan penjelasan singkat: apa yang berubah, kenapa, dan cara mengujinya. Sertakan tangkapan layar untuk perubahan tampilan.

## Panduan singkat

- **Bahasa:** teks di dalam game memakai Bahasa Indonesia yang baku dan ramah untuk pelajar. Komentar kode boleh Bahasa Indonesia atau Inggris.
- **Aturan game ada di server** (`cloudflare/src/engine/`). Klien hanya menampilkan dan mengirim aksi; jangan memindahkan perhitungan saldo, hadiah, atau stok ke klien.
- **Akurasi edukasi:** fakta tentang sampah, daur ulang, B3, dan energi sebaiknya disertai sumber di deskripsi pull request.
- **Data pemain:** jangan menambahkan pengumpulan data pribadi baru tanpa diskusi lewat issue terlebih dahulu.
- **Aset baru** yang kamu kirim akan dirilis di bawah CC BY-NC 4.0 (lihat [LICENSE-ASSETS.md](LICENSE-ASSETS.md)). Pastikan kamu berhak atas aset itu.
- **Jangan pernah meng-commit** kunci API, `.dev.vars`, berkas database (`*.sqlite3`), atau data pemain.

## Melaporkan bug dan ide

Buka [issue baru](https://github.com/Peerlessuniverse/Terranova/issues) berisi langkah untuk memunculkan bug, apa yang diharapkan, dan apa yang terjadi (sertakan browser dan perangkat). Untuk celah keamanan, ikuti [SECURITY.md](SECURITY.md).

## Lisensi kontribusi

Dengan mengirim pull request, kamu setuju kodemu dirilis di bawah AGPL-3.0 dan asetmu di bawah CC BY-NC 4.0, sama seperti proyek ini.
