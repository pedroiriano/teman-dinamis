# Bukti R3.2 — 13 kategori isian dan profil validasi

Stack lokal `teman-dinamis` diperbarui melalui wrapper Compose proyek. Gateway, IAM, Form Schema dan PostgreSQL berstatus healthy.

## Perubahan dan kompatibilitas

- Pemilih menyediakan 13 kategori utama plus Nominal uang sebagai ekstensi. Registry yang sama mengarahkan konfigurasi Go dan React. Skala linear menerima awal 0/1 dan akhir 2–10. Rating mendukung 3–10 dan pilihan angka, bintang, hati atau jempol. Kisi kotak centang memakai array ID kolom unik per baris. Kisi pilihan tunggal dapat menerapkan batas satu pilihan per kolom.
- Durasi memakai detik bulat, menerima nilai di atas 24 jam, dan memakai ID field baru saat beralih dari atau ke mode kalender. Jam lama memakai `HH:mm`. Perubahan label, konfigurasi atau posisi mempertahankan ID terkait.
- Tanda tangan dapat digambar atau dipilih sebagai PNG pada pratinjau, jika metodenya diaktifkan. Pratinjau menggunakan penanda sementara dan menghapus gambar saat ditutup. Skema jawaban mendeskripsikan referensi UUID `asset_id`. Template Daftar Hadir bawaan menambahkan pertanyaan tanda tangan wajib pada draf baru.
- Perilaku baru memakai Draft 2020-12 dengan `x-schema-version: 2` dan profil `teman-dinamis/2`. Fixture F2.2 tetap menghasilkan artefak profil v1 yang sama. Fixture R3.2 memuat tujuh suite dan 37 contoh jawaban, termasuk pembuktian aturan lintas baris di validator domain.
- Penyimpanan memakai kolom JSON yang sudah ada. Skema basis data tetap versi 10. Digest draf, ACL, versi, revisi, alur publikasi, outbox, audit, preferensi koleksi dan data akun yang diperiksa cocok sebelum dan sesudah uji. Akun fixture dibersihkan.

[Kontrak kategori dan bentuk jawaban](../../contracts/schema/r32.md) · [Registry kanonis](../../services/form-schema-service/internal/schema/registry.json) · [Fixture portabel](../../services/form-schema-service/internal/schema/testdata/r32.json)

## Hasil verifikasi lokal

| Perintah | Hasil |
| --- | --- |
| `go test ./internal/forms -run 'TestPortableFixtures\|TestR32PortableFixtures\|TestInvalidR32Config\|TestR32ProfileMismatch' -count=1` | PASS. Kompilasi dibandingkan dengan fixture v1/v2. Jawaban valid, batas, invalid, profil yang salah dan pembatasan konfigurasi diuji. |
| `go test ./... -count=1` pada Form Schema, Go 1.27.4 | PASS dengan akses loopback lokal. Percobaan di sandbox menghasilkan 503 dari akses terhadap server sintetis IAM/sumber opsi. Pengulangan dengan loopback diizinkan lulus tanpa perubahan kode. |
| `./scripts/compose.ps1 build form-schema-service gateway` dan startup layanan | PASS. Build Go/React dan startup lokal. |
| `node scripts/smoke-r32-schema.cjs` | PASS. Simpan/muat semua tipe, profil proyeksi, duplikasi dan referensi, pemulihan revisi lama, template Daftar Hadir, akses lintas lingkup, serta snapshot terbit lama. Publikasi fixture mengikuti outbox tertunda. |
| `node scripts/smoke-r32-browser.cjs` | PASS. Edge headless 390 × 844. Pemilih 13 kategori dan ekstensi, konfigurasi dan reload, skala nol lewat keyboard, kisi wajib/opsional, durasi, rating, gambar, penolakan PNG palsu, pemilihan PNG, reset, serta isolasi data pratinjau. |
| `node scripts/smoke-schema.cjs` dan `node scripts/smoke-schema-browser.cjs` | PASS. Pemanggil draf lama, sepuluh tipe, kondisi, konflik 409, keyboard, serta render pada pengukuran ulang. Sampel awal menyentuh batas 50 ms. |
| `node scripts/smoke-r22-browser.cjs` | PASS. Galeri, template daftar hadir/kuis, folder, favorit, judul, instansiasi template unit, duplikasi dan arsip tertunda. |
| `./scripts/compose.ps1 exec -T postgres psql …` dan `./scripts/compose.ps1 ps` | PASS. Digest data lama identik, akun sintetis bersih, empat layanan healthy. |

Pengujian browser memakai Edge 157.0.4341.60 pada Windows dengan i7-1165G7, delapan CPU logis dan RAM 16 GiB. Operasi yang diukur adalah pembukaan ulang pratinjau dari klik sampai frame berikutnya dan pembacaan tata letak. HTTP dan login berada di luar pengukuran. Dua sampel pemanasan dikeluarkan, lalu sepuluh sampel diukur per ukuran pada profil F2.2 dengan kondisi dan matriks.

| Pertanyaan / terlihat | Median | p95 / maksimum |
| --- | --- | --- |
| 10 / 9 | 33,8 ms | 36,6 ms |
| 100 / 90 | 33,4 ms | 33,8 ms |

Pada pengukuran awal, satu sampel 100 pertanyaan mencapai 50 ms. Pengukuran ulang memenuhi target di bawah 50 ms pada profil lokal ini. Tautan dokumen, format Go dan sintaks skrip smoke lulus. Pemeriksaan API R3.2 ditambahkan ke workflow. Protected CI belum dijalankan. Workspace lokal tidak memiliki metadata Git untuk mencatat SHA.

## Cara mencoba

Buka Teman Dinamis di `http://127.0.0.1:18080`, lalu buka draf milik sendiri. Di tab **Pertanyaan**, pilih kategori, tekan **Tambah pertanyaan**, dan sesuaikan **Konfigurasi dan aturan**. Untuk durasi, pilih **Waktu atau durasi**, lalu pilih mode **Durasi**. Gunakan **Galeri template → Daftar Hadir** untuk membuat draf baru dengan tanda tangan. Tunggu **Tersimpan**, muat ulang, lalu gunakan **Pratinjau** untuk mencoba isian.

## Handoff

**R3.2 terverifikasi lokal. R3.3 siap dimulai** untuk toolbar mengambang, impor, blok konten, bagian dan percabangan. R4.1a memasang dukungan profil pada Submission Engine. R4.2 mengerjakan verifikasi dan penyimpanan aset tanda tangan yang sebenarnya.
