# Bukti beranda akun dan koleksi formulir R2.1

Verifikasi pada 16 November 2026 WIB menggunakan stack lokal `teman-dinamis` melalui wrapper Compose proyek. [Kontrak koleksi](../../contracts/form-collection-r21.md) · [Fase aktif](FASE.md)

## Kartu kerja

| Elemen | Implementasi |
| --- | --- |
| Alur pengguna | Setelah login, pengguna memilih ruang kerja di bawah navbar bermerek dan menu akun. Ringkasan formulir berdampingan dengan Buat Formulir Baru pada layar lebar. Kartu menyimpan draf privat dan membuka penyusun. |
| Form Schema | API koleksi memberi proyeksi ringkas dan total dari statement yang sama setelah RLS. Pencarian judul/kode berjalan di server melalui POST. Filter mencakup akses, status, waktu perubahan, dan ruang kerja. Urutan judul/waktu memakai ID sebagai pemutus seri. Maksimal 20 formulir dikirim per halaman. |
| Preferensi | Migrasi aditif 008 menambahkan preferensi ke skema Form Schema. RLS membatasi akses tulis/baca ke akun sesi. Pilihan Kartu/Daftar/Tabel digunakan di setiap ruang kerja dan dimuat kembali setelah login. |
| Kompatibilitas | Penyusun tetap memakai kontrak draf lama. Status beranda berasal dari status efektif workflow, dengan label tersendiri untuk transisi tertunda. Statistik respons mengikuti kesiapan layanan penerimaan dan analitik. Galeri template, folder, serta favorit masuk R2.2. |

## Verifikasi aktual

| Perintah atau skenario | Hasil |
| --- | --- |
| `./scripts/compose.ps1 build form-schema-service gateway` dan `up -d --no-build --wait` | PASS. Tes Go di builder, build React, migrasi skema 7 → 8, dan startup layanan lokal. |
| `node scripts/smoke-r21-collection.cjs` | PASS. Tiga urutan keyset melewati 24 item dengan nilai seri tanpa duplikat atau lompatan. Judul/kode, status efektif/tertunda, batas 20, status dependensi, filter waktu dan akses diuji. KPI/list mematuhi pemilik, ACL, pencabutan pada sesi aktif, batas unit/entitas, dan penolakan admin nonpemilik. Penilai saja tidak masuk koleksi. Preferensi terisolasi per akun. Kontrak draf lama tetap dapat dibaca. |
| `node scripts/smoke-r21-browser.cjs` | PASS pada build akhir. Edge headless 390 × 844. Kartu, Daftar dan Tabel berisi ID yang sama, lalu navigasi halaman mengembalikan hasil yang tepat. Simulasi 503 dapat dicoba ulang. Pergantian unit memuat data yang sesuai. Formulir baru tersimpan setelah reload, fokus keyboard berpindah ke penyusun atau hasil halaman, dan preferensi Tabel bertahan setelah keluar dan login MFA lagi. Tangkapan data sintetis pada 390 × 844 dan 1440 × 960 disimpan sebagai `.local/r21-dashboard-mobile.png` dan `.local/r21-dashboard-desktop.png`. |
| `node scripts/smoke-r13-browser.cjs` dan `node scripts/smoke-publication-browser.cjs` | PASS pada perubahan alur masuk penyusun. MFA, akses Lihat/Edit/Penilai, konflik revisi, riwayat snapshot, dan publikasi dengan ACK sintetis teruji. Uji publikasi juga diulang pada build akhir. |
| `node scripts/smoke-schema-browser.cjs` | PASS pada build akhir. Sepuluh tipe, navigasi keyboard, kondisi, matriks, konflik 409, ID DOM dan reset isian pratinjau lulus. Pembukaan ulang pratinjau 10/100 pertanyaan mencapai maksimum 17,8/29,6 ms pada Edge headless 390 × 844. |
| Replay `./scripts/compose.ps1 run --rm --no-deps form-migrate` dan sidik data | PASS. Migrasi 008 tercatat satu kali. Sidik draf, ACL, versi, workflow, command, dan akun Super Admin cocok dengan baseline. Fixture akun dan preferensi yatim tersisa 0. Gateway, IAM, Form Schema, dan PostgreSQL healthy. |

Pengukuran awal pembukaan pratinjau 100 pertanyaan melewati 50 ms. Perbaikan memakai kembali kontrol yang sudah dibuat, mengosongkan jawaban saat ditutup, dan menonaktifkan panel tertutup dari fokus. Metode uji tetap klik hingga frame berikutnya dan pembacaan tata letak. Dua pembukaan pemanasan dikeluarkan dari sepuluh sampel. Angka ini mengukur buka ulang pada perangkat uji.

## Cara mencoba

Masuk di `http://127.0.0.1:18080`, pilih entitas dan unit, lalu gunakan **Buat Formulir Baru**. Untuk membuka formulir yang ada, cari judul atau kode pada **Koleksi formulir**. Ganti mode menjadi **Kartu**, **Daftar**, atau **Tabel** dan coba berpindah halaman.

## Handoff

**R2.1 lulus lokal dan R2.2 siap dimulai.** Uji API R2.1 ditambahkan ke workflow CI. Protected CI belum dijalankan. Galeri template, folder, favorit dan menu konteks mengikuti R2.2. Statistik respons mengikuti integrasi penerimaan dan analitik.
