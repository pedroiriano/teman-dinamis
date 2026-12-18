# Bukti penyusun, tema, dan pemulihan revisi R3.1

Verifikasi pada 16 November 2026 WIB menggunakan stack lokal `teman-dinamis` melalui wrapper Compose proyek. [Kontrak R3.1](../../contracts/form-editor-r31.md) · [Fase aktif](FASE.md)

## Kartu kerja

| Elemen | Implementasi |
| --- | --- |
| Kartu dan navigasi | Label, deskripsi, jenis, pilihan, dan wajib isi diedit dari kartu pertanyaan. Pergantian jenis meminta ID baru dan menolak perpindahan ketika masih ada referensi masuk. Tab Pertanyaan/Respons/Pengaturan tersimpan di hash agar konteks bertahan saat reload. Tab Respons menjelaskan kesiapan integrasi. |
| Navbar | Judul, status simpan, folder/favorit privat, Urungkan/Ulangi, pratinjau, tema dan Terbitkan. Menu Opsi lain membuka riwayat, kolaborator, dan duplikasi sesuai izin. |
| Tema | Tiga palet, dua tipografi, dan dua gaya header dari token yang ditetapkan. Penyusun dan pratinjau memakai token yang sama. Metadata lama dan klien field tunggal tetap dapat digunakan. |
| Autosave | Debounce 850 ms, satu mutasi berjalan, maksimal satu retry untuk jaringan/5xx. Respons lama memperbarui revisi basis dan hanya menormalkan isi bila input yang dikirim masih menjadi dokumen aktif. Konflik menghentikan antrean, dan edit lokal tetap dapat diunduh. Undo/redo bekerja pada dokumen kerja hingga 60 langkah. |
| Riwayat | Daftar berhalaman dan pratinjau snapshot. Pemulihan menulis revisi baru dengan CAS dan audit sumber/aktor. Migrasi 010 menambah kolom opsional pada snapshot revisi. Operasi memakai hak Edit atau pemilik dan menolak draf arsip. |

## Verifikasi aktual

| Perintah atau skenario | Hasil |
| --- | --- |
| `./scripts/compose.ps1 build form-schema-service`, `build gateway`, dan `up -d --no-build --wait` | PASS. Tes Go builder, build React, migrasi skema 9 → 10 dan startup layanan lokal. |
| `node scripts/smoke-r31-revisions.cjs` | PASS. Token tema invalid serta perubahan jenis dengan ID lama ditolak. Dua editor menghasilkan 200/409. Klien field tunggal mempertahankan tema dan deskripsi. Paging, audit restore, pembatasan View/Edit/admin dan lintas unit/entitas, penolakan arsip, serta snapshot versi terbit lulus. |
| `node scripts/smoke-r31-browser.cjs` | PASS di Edge headless 390 × 844. Antrean autosave mempertahankan edit yang masuk selama request berjalan. Satu kegagalan 503 memicu satu retry. Dua tab membuktikan konflik mempertahankan input lokal. Undo/redo tersimpan, tema dan tab bertahan setelah reload, folder/favorit dapat diatur, dan pemulihan membuat revisi baru. Pratinjau historis memakai tema milik snapshot. Tangkapan sintetis tersedia di `.local/r31-editor-mobile.png` dan `.local/r31-editor-desktop.png`. |
| `node scripts/smoke-publication-browser.cjs` dan `node scripts/smoke-r13-browser.cjs` | PASS. Navigasi baru tetap dapat membuka panel publikasi dan kolaborator. Konflik pengaturan dan ACK sintetis lulus. Kelola akses Lihat/Edit/Penilai dapat digunakan dengan keyboard. |
| `node scripts/smoke-schema-browser.cjs` | PASS pada build akhir. Sepuluh tipe, konfigurasi dan kondisi, identitas DOM, keyboard, matriks, reload, konflik 409, dan reset pratinjau lulus. Pengukuran render dicatat di bawah. |
| Replay `./scripts/compose.ps1 run --rm --no-deps form-migrate` dan sidik data lama | PASS. Versi 010 tercatat sekali. Sidik konten draf, revisi historis, ACL, versi, workflow, command, preferensi, dan akun Super Admin cocok dengan baseline. Fixture akun tersisa 0. |

## Pengukuran render

Edge headless 157.0.4341.60 pada Windows, Intel Core i7-1165G7, 8 logical CPU, RAM 16 GiB, viewport 390 × 844. Batas pengukuran klik membuka ulang pratinjau hingga frame berikutnya dan pembacaan tata letak. Dua pembukaan pemanasan dikeluarkan dari sepuluh sampel. Skenario memakai profil tipe, opsi dan matriks dari [bukti F2.2](BUKTI-F2.2.md).

| Pertanyaan / terlihat | Median | p95 / maksimum |
| --- | --- | --- |
| 10 / 9 | 16,85 ms | 17,4 ms |
| 100 / 90 | 22,5 ms | 35,1 ms |

## Cara mencoba

Buka draf yang dapat diedit. Ubah label atau deskripsi dan tunggu status **Tersimpan**. Gunakan **Urungkan/Ulangi**, atau pilih **Opsi lain → Riwayat revisi → Pulihkan revisi**. **Tema** membuka pengaturan palet, huruf, dan header. **Pratinjau** menampilkan formulir dengan tema yang dipilih.

## Handoff

**R3.1 lulus lokal dan R3.2 siap dimulai.** Gateway, IAM, Form Schema, dan PostgreSQL healthy setelah build akhir. Uji API R3.1 ditambahkan ke workflow CI. Protected CI belum dijalankan. Tab Respons menunggu integrasi penerimaan dan analitik.

## Perbaikan pengetikan saat autosave

- Sebelum perbaikan, menjeda pengetikan setelah spasi pada label `Apa itu ` mengubah isi input menjadi `Apa itu` dan memindahkan kursor dari posisi 8 ke 7. Respons simpan mengganti dokumen kerja dengan hasil normalisasi server.
- Penyusun menunggu jeda 1,5 detik dan memakai salinan payload yang telah diterima sebagai pembanding edit. Respons simpan memperbarui revisi server. Teks di editor, fokus dan posisi kursor tetap selama menyunting.
- **PASS** build gateway dan `node scripts/smoke-editor-autosave.cjs` pada Edge lokal. Uji membuktikan spasi dan kursor bertahan, edit saat permintaan berjalan masuk ke revisi berikutnya, hasil tetap ada setelah muat ulang, dan HTTP 409 mempertahankan perubahan lokal. Draf sintetis dibersihkan.
