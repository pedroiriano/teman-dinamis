# Bukti kepemilikan dan izin R1.1

Implementasi diverifikasi pada stack lokal `teman-dinamis` tanggal 16 November 2026 WIB. [Kontrak akses R1.1](../../contracts/form-access-r11.md) · [Fase aktif](FASE.md)

| Elemen | Hasil |
| --- | --- |
| Temuan awal | Form Schema menurunkan `td.manage_all` dari izin penyuntingan administratif IAM. Policy draf kemudian membuka objek lain dalam unit yang sama. Revisi dan versi memakai draf tersebut sebagai dasar pemeriksaan. |
| Perubahan IAM | `form:create` diberikan kepada akun internal dengan penugasan IAM aktif di lingkup yang dipilih. Analis dan verifier ikut memenuhi syarat. Kode kompatibilitas serta role lama dipertahankan. |
| Perubahan Form Schema | Migrasi 005 menggunakan `created_by` sebagai pemilik dan menambah ACL `VIEW` serta `EDIT`. RLS memeriksa scope dan akses objek pada baca, buat dan simpan. Duplikasi, workflow lama dan pembuatan versi memakai pemeriksaan pemilik. |
| Perubahan web | Penyusun mengikuti `form:create`. Draf bersama yang berizin VIEW dapat dibuka dan dipratinjau. Aksi simpan, duplikasi dan publikasi mengikuti lingkup akses. |
| Keputusan implementasi | Pemberian ACL dalam uji dilakukan melalui fixture administratif. API pengelolaan ACL dan penugasan grader masuk R1.3. Izin detail respons dan ekspor ditetapkan dalam kontrak rancangan untuk R4/R6. |

## Verifikasi yang dijalankan

| Verifikasi | Hasil |
| --- | --- |
| `go test ./...` dan `go vet ./...` pada IAM dan Form Schema | PASS dengan akses loopback untuk tes HTTP. Tes Form Schema dalam sandbox awal gagal menghubungi server uji loopback. Eksekusi dengan akses yang sesuai dan tes di builder Docker lulus. |
| `./scripts/compose.ps1 build iam form-schema-service gateway` | PASS. Build dan tes Go kedua layanan serta build React lulus. |
| `./scripts/compose.ps1 run --rm --no-deps form-migrate` dan startup Compose | PASS. Versi migrasi 5 tercatat. Gateway, IAM, Form Schema dan PostgreSQL healthy. |
| `node scripts/smoke-r11-access.cjs` | PASS. Analis membuat draf miliknya. Responden, admin nonpemilik, peer tanpa ACL serta akun lintas lingkup ditolak sesuai aksi. VIEW tidak dapat menyimpan dan EDIT tidak dapat memublikasikan. Editor tidak dapat mengubah status publikasi melalui role database. Pencabutan ACL berlaku pada permintaan berikutnya. Nilai `td.manage_all=true` dari binary lama tidak membuka objek. |
| Smoke browser R1.1 dengan Edge headless dan Playwright | PASS pada 390 × 844. Pembaca membuka draf dalam mode baca saja dan mengaktifkan pratinjau melalui keyboard. |
| `node scripts/smoke-drafts.cjs` dan `node scripts/smoke-schema.cjs` | PASS untuk dua penyimpanan serentak, 409, pagination, 10 tipe, ID stabil, kompatibilitas payload lama, revisi, duplikasi dan RLS. |
| `node scripts/smoke-publication-migration.cjs` dan `node scripts/smoke-publication.cjs` | PASS untuk replay migrasi, pembuatan draf dengan pola lama, lifecycle kompatibilitas, snapshot dan diff, penolakan akses snapshot lintas pemilik serta ACK sintetis. |
| `./scripts/smoke-iam.ps1` | PASS untuk login, MFA, cookie, CSRF, scope, pencabutan, logout dan kedaluwarsa sesi. |
| Preservasi sebelum dan sesudah | Sidik baris draf, versi, revisi dan akun Super Admin sama. ACL sintetis dibersihkan. Volume lokal dipakai sepanjang verifikasi. |

Skrip R1.1 ditambahkan ke workflow CI. Verifikasi pada checkout ini dilakukan secara lokal. Publikasi mandiri oleh pemilik dijadwalkan pada R1.2. Pengujian aktivasi di atas memakai consumer sintetis yang sudah tersedia. Integrasi mesin penerimaan aktual tetap pada R4.1a.
