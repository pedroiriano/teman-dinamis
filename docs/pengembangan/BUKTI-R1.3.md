# Bukti pengelolaan akses kolaborator dan penilai R1.3

Verifikasi 16 November 2026 WIB pada stack lokal `teman-dinamis`. R1.3 memakai build dan konfigurasi teknologi lokal proyek. [Kontrak R1.3](../../contracts/form-access-r13.md) · [Fase aktif](FASE.md)

## Kartu kerja

| Elemen | Implementasi |
| --- | --- |
| Tujuan | Pemilik memberi, mengubah, serta mencabut Lihat/Edit dan penugasan Penilai dari draf tersimpan. Relasi berlaku per formulir dan sesuai penugasan IAM aktif. |
| IAM | Migrasi 003 menyediakan direktori internal berhalaman yang hanya mengirim ID dan email akun yang memenuhi syarat pada lingkup permintaan. Cookie sesi dan bearer layanan diperlukan. Gateway memblokir akses langsung. |
| Form Schema | Migrasi 007 mempertahankan ACL lama, menambah relasi Penilai dan jurnal perubahan, serta membatasi penulisan grant lewat RLS pemilik. Semua mutasi dari API mengunci draf dan menyimpan perubahan beserta audit dalam satu transaksi. Revisi grant melindungi dari perubahan usang. |
| Web | Panel Kelola akses memakai komponen/form dan gaya pastel proyek. Pemilik mencari akun, mengatur kolaborasi dan Penilai, melihat grant, serta mencabut masing-masing akses. Jika IAM tidak lagi mengizinkan akun, panel menyembunyikan email dan tetap menyediakan pencabutan. |
| Batas integrasi | Endpoint `grading-access` hanya memeriksa relasi Penilai untuk aktor sesi. Kontrak R5 masih membutuhkan pemeriksaan attempt, rubrik, izin nilai, dan akses jawaban. |

## Verifikasi aktual

| Perintah atau skenario | Hasil |
| --- | --- |
| `./scripts/compose.ps1 build iam form-schema-service gateway` | PASS. Tes Go di builder, build IAM dan Form Schema, serta build React. |
| `node scripts/smoke-r13-access.cjs --upgrade` | PASS pada tahap migrasi. Akun dan ACL VIEW dari IAM 2/Form Schema 6 masih dapat membaca draf dengan sesi yang sama setelah IAM 3/Form Schema 7. Skenario berikutnya diulang dengan fixture simpan yang mempertahankan ID field lama. |
| `node scripts/smoke-r13-access.cjs` | PASS. Pencarian dan target diisolasi oleh lingkup. VIEW, EDIT dan Penilai diperiksa pada tindakan masing-masing. Perubahan serentak dari revisi sama memberi 200 dan 409. Retry tidak menggandakan audit. Pencabutan berlaku pada sesi aktif. Duplikasi kosong dari grant. RLS menolak mutasi grant serta pembacaan audit oleh admin nonpemilik. |
| `node scripts/smoke-r13-browser.cjs` | PASS. Edge headless dan Playwright, viewport 390 × 844. Membuka panel via keyboard, mencari, memilih dan fokus ke kontrol peran, memberi Lihat, mengubah ke Edit/Penilai, lalu mencabut kedua jenis akses secara independen. Browser membuktikan email pencarian dikirim dalam badan POST tanpa parameter email di URL. Tidak ada overflow horizontal atau galat JavaScript. Screenshot sintetis tersedia di `.local/r13-access-mobile.png`. |
| `node scripts/smoke-r11-access.cjs` | PASS. Regresi akses draf, revisi dan versi. Asersi RLS menguji penolakan penulisan grant oleh admin nonpemilik dan cakupan pemilik. |
| `node scripts/smoke-publication.cjs` | PASS. Publikasi pemilik, penolakan nonpemilik, CAS, dua snapshot immutable, outbox/restart serta pending hingga ACK diuji dengan consumer sintetis. |
| Replay job `iam-migrate` dan `form-migrate` | PASS. Versi IAM 3 dan Form Schema 7 masing-masing tercatat satu kali. Sidik draf, ACL, versi, workflow, command, dan akun Super Admin cocok dengan baseline. Fixture akun tersisa 0. |

## Cara mencoba

Masuk sebagai pemilik, buka draf tersimpan, lalu pilih **Kelola akses**. Cari akun melalui email, pilih **Lihat** atau **Edit**, tentukan **Penilai** jika diperlukan, lalu **Simpan akses**. Untuk mencabut, pilih akun pada **Akses yang diberikan**, set **Tanpa kolaborasi** atau hapus centang **Penilai**, kemudian simpan.

## Handoff

**Gerbang R1 lulus lokal dan R2.1 siap dimulai.** Gateway, IAM, Form Schema, dan PostgreSQL berstatus healthy setelah verifikasi final. Workflow CI memuat uji API R1.3. Protected CI belum dijalankan pada checkout ini. Operasi penilaian tetap mengikuti R5 dan penerimaan respons aktual mengikuti R4.1a.
