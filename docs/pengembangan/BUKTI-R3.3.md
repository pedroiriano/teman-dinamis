# Bukti R3.3 — Toolbar, impor, dan tata letak bercabang

| Elemen | Ringkasan kerja |
| --- | --- |
| Tujuan dan lingkup | Penyusun dan pratinjau memakai bagian, blok, gambar, opsi acak, percabangan, validasi antarpertanyaan, dan perhitungan dasar. Form Schema memiliki struktur, validasi dan proyeksi. Gateway membatasi sumber gambar/video. |
| Penerimaan | Pemilik menyusun lalu memuat ulang draf. Pengguna berizin mengimpor pertanyaan dengan UUID baru. Pratinjau memvalidasi jalur yang dipilih. Duplikasi, template, riwayat dan publikasi mempertahankan rujukan yang sesuai. |
| Risiko dan kontrol | IAM/RLS memeriksa kedua objek impor. CAS menjaga revisi. Profil v3 memvalidasi bentuk serta jalur. URL media diperiksa di server dan browser. Perhitungan memakai empat operasi numerik tetap. Migrasi 011 menambah kolom template opsional. |
| Rencana dan pelaksanaan | Tambah kontrak layout, validasi, pemetaan ID dan proyeksi. Hubungkan penyusun dan pratinjau. Lakukan uji Go, API, browser dan preservasi data. |

## Verifikasi lokal

| Perintah | Hasil |
| --- | --- |
| `go test ./... -count=1` pada Form Schema | PASS pada Go 1.27.4. Uji meliputi profil v1/v2, profil v3, cabang dan kondisi, pertanyaan wajib, injeksi jawaban pada bagian yang dilewati, validasi antarfield, pembagian nol, referensi dan media invalid. |
| `./scripts/compose.ps1 build form-schema-service gateway`, `./scripts/compose.ps1 up -d --wait --wait-timeout 90 form-schema-service gateway` | PASS pada stack `teman-dinamis`. Migrasi Form Schema 011 terkonfirmasi di PostgreSQL. |
| `node scripts/smoke-r33-layout.cjs` | PASS. RLS sumber dan tujuan, pencocokan revisi, pemetaan field/opsi, duplikasi, template, struktur historis, versi terbit immutable dan proyeksi v3 tertunda sampai ACK. |
| `node scripts/smoke-r33-browser.cjs` | PASS pada Edge headless. Pada 390 × 844, impor dan pengurutan keyboard, simpan dan reload, teks biasa dan media, validasi numerik, hasil kalkulasi, cabang cepat/lengkap, kembali, serta urutan opsi stabil. Drag/drop dengan pointer lulus pada 1280 × 1300. Gambar memakai fixture lokal, dan video diperiksa sampai elemen serta kontrolnya. |
| `node scripts/smoke-r32-schema.cjs` dan `node scripts/smoke-schema-browser.cjs` | PASS. Kompatibilitas profil v1/v2, tipe lama, kondisi, ID, konflik 409, keyboard dan kinerja pratinjau. |
| Digest baca-saja PostgreSQL dan `./scripts/compose.ps1 ps` | PASS pada pengulangan API terisolasi. Digest draf, ACL, versi, revisi, workflow, outbox, audit, preferensi, template dan akun Super Admin identik. Akun dan entitas fixture bersih. Empat layanan healthy. |

Pada pengukuran awal lintas pekerjaan, digest workflow, outbox, audit dan preferensi berubah. Audit menunjukkan aksi arsip dari akun operasional selama rentang itu. Rekam jejak tersebut dipertahankan, dan pengulangan API terisolasi setelahnya menghasilkan digest identik.

Pengukuran render memakai Edge 157.0.4341.60, Windows dengan i7-1165G7, delapan CPU logis dan RAM 16 GiB, viewport 390 × 844. Operasi meliputi klik membuka ulang pratinjau, frame berikutnya, dan pembacaan tata letak. HTTP dan login berada di luar pengukuran. Dua sampel pemanasan dikeluarkan dan sepuluh sampel dicatat untuk setiap ukuran profil F2.2.

| Pertanyaan / terlihat | Median | p95 / maksimum |
| --- | --- | --- |
| 10 / 9 | 16,90 ms | 19,90 ms |
| 100 / 90 | 16,95 ms | 18,70 ms |

## Cara mencoba

1. Buka draf di `http://127.0.0.1:18080`. Gunakan toolbar pada tab **Pertanyaan** untuk menambahkan blok, bagian, atau mengimpor pilihan dari formulir yang dapat dibaca.
2. Pilih **Tambah di bagian ini** untuk menentukan lokasi penambahan. Atur **Percabangan bagian** pada bagian yang mempunyai pertanyaan pilihan tunggal. Opsi tujuan mencakup bagian setelahnya dan **Selesai**.
3. Gunakan **Validasi antarpertanyaan** untuk membandingkan dua isian angka. Tambahkan **Perhitungan** untuk menampilkan hasil operasi dari kedua operand. Simpan dan buka **Pratinjau** untuk mencoba beberapa jalur.

## Handoff

**R3.3 terverifikasi lokal dan R3.4 siap dimulai.** Media R3.3 memakai URL statis dari Wikimedia. R4.2 menangani aset privat. R4.1a/R4.1b mengintegrasikan profil v3 dengan penerimaan aktual. R5.2 menyimpan urutan acak attempt di server. Uji API ditambahkan ke workflow lokal. Protected CI belum dijalankan. Workspace lokal tidak memiliki metadata Git untuk mencatat SHA.

[Kontrak tata letak R3.3](../../contracts/form-layout-r33.md) · [Kartu tugas](TEMPLATE-TUGAS.md)
