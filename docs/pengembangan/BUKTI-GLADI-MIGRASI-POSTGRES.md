# Gladi pemulihan PostgreSQL Teman Dinamis

23 November 2026 (pembaruan dari gladi awal 20 November 2026) · R8.2 · Docker lokal `linux/amd64`

**Keputusan LULUS untuk kesiapan jadwal peralihan lokal (menunggu otorisasi eksplisit Owner).** Cadangan snapshot data aktif berhasil dipulihkan ke PostgreSQL 18.7 Alpine Trial (`0 Critical / 0 High`), seluruh pemeriksaan integritas lulus, dan seluruh pencarian/pengurutan Unicode (termasuk `I`, `i`, `İ` U+0130, `i` + titik gabung U+0307, aksen NFC/NFD `é`/`é`, dan `ß`) terbukti **identik** antara sumber Debian (`libc en_US.utf8`) dan target Alpine (`ICU en-US`).

## Riwayat remediasi dari gladi awal (20 November 2026)

Pada gladi awal 20 November 2026, keputusan berstatus **GAGAL** karena pencarian substring SQL mentah (`strpos(lower(...), lower('İ')) > 0` dan `ILIKE`) menghasilkan 4 baris di Debian (`lower('İ')` → `69`) vs 0 baris di Alpine (`lower('İ')` → `69cc87`).

Perbaikan yang diterapkan dan diverifikasi pada 23 November 2026:
- **Normalisasi Unicode deterministik lintas kolasi**:
  - `form-schema-service`: migrasi aditif `018_collection_search_unicode.sql` (`form_schema.collection_search_key` berbasis `normalize(..., NFC)`, `pg_catalog.lower(... COLLATE pg_catalog.pg_c_utf8) COLLATE pg_catalog."C"`, dan pelipatan `i\u0307` → `i`) diterapkan konsisten pada `collection.go`, `question_bank.go`, dan `templates.go` (termasuk helper `foldUnicodeSearchKey` untuk preset built-in di memori).
  - `iam-rbac-service`: pengurutan akun (`rbac_users.go`) memakai `lower(... COLLATE pg_catalog.pg_c_utf8) COLLATE "C", a.email COLLATE "C"`, dan pencarian audit RBAC memakai ekspresi normalisasi Unicode deterministik yang identik tanpa bergantung `strings.ToLower` Go.
  - `submission-engine-service`: pencarian respons (`responses.go`) berpindah dari `ILIKE` ke ekspresi normalisasi Unicode deterministik yang sama (sekaligus bebas wildcard `%`/`_`).
- **Uji unit Go**: `go test ./...` lulus pada `form-schema-service` (termasuk `TestFoldUnicodeSearchKeyParity`), `iam-rbac-service`, dan `submission-engine-service`; ketiga kontainer dibangun ulang dan berjalan sehat pada stack aktif.

## Ruang lingkup dan cara uji

- Sumber adalah `teman-dinamis-postgres-1`, PostgreSQL 18.7 Debian (`sha256:b9111306e5573aee3c901a0d40ff8d0c4c1349bff6e895fe588b06877b30e652`), volume `teman-dinamis_postgres_data`, dan basis data UTF-8 dengan `libc en_US.utf8` (versi kolasi tersimpan/aktual `2.41`). Target memakai PostgreSQL 18.7 Alpine Trial (`sha256:4b71cb8e31bc87edfd3b626b55ca0e8829feb76dff999d7941f9215eb5b648b7`, 0 High / 0 Critical) dengan ICU `en-US` (versi kolasi tersimpan/aktual `153.136`). [Bukti kandidat](BUKTI-UJI-POSTGRES-ALPINE.md)
- Sesi sumber mengekspor snapshot dari transaksi `REPEATABLE READ READ ONLY`. `pg_dump -Fc --snapshot=...` dan pembanding data membaca snapshot yang sama. Role global diambil terpisah dengan `pg_dumpall --roles-only`. Dua sequence diperiksa sebelum dan sesudah dump.
- Target memakai volume Docker RAM (`tmpfs`) baru, `--network none`, dan `listen_addresses=''`. Arsip, SQL role, dan verifier hanya diproses di memori. Basis data ICU dibuat sebelum `pg_restore --exit-on-error --single-transaction`.
- Setelah selesai, kontainer dan volume gladi dibersihkan; sembilan kontainer stack aktif, ID image, dan volume Debian aktif terverifikasi identik sebelum dan sesudah gladi.

## Hasil pembandingan (23 November 2026)

| Pemeriksaan | Hasil |
| --- | --- |
| Data aplikasi | **PASS** — Jumlah dan sidik SHA-256 cocok pada **68 tabel fisik**, termasuk 5 akun, 4 draf, 3 respons, dan 0 lampiran respons. |
| Role, ekstensi, fungsi & keamanan | **PASS** — 12 role nonbawaan, 3 keanggotaan role, ekstensi `plpgsql` 1.0, seluruh fungsi (termasuk `form_schema.collection_search_key`), ownership, grants, dan 118 kebijakan RLS cocok. Uji `RLS_runtime` lulus (membaca lingkup sendiri, 0 baris lintas entitas). |
| Indeks dan sequence | **PASS** — 135 indeks cocok dan seluruhnya valid/ready/live. Nilai dan flag `is_called` pada 2 sequence cocok. |
| Constraint slug | **PASS (ekuivalen)** — Seluruh constraint lain cocok byte-per-byte. Satu perbedaan representasi DDL terjadi pada `submission.short_link_names.short_link_names_slug_check` akibat kanonikalisasi AST `BETWEEN ... AND ...` oleh `pg_dump`/`pg_restore` PostgreSQL 18 (pengelompokan `((a AND b) AND c)` menjadi `(a AND b AND c)`). Batas panjang, pola regex, status validasi, dan hasil 8 sampel valid/tidak valid (`slugSamplesMatch: true`) identik. |
| Urutan dan pencarian Unicode | **PASS (12/12 kueri cocok)** — `collection_sort`, `entity_sort`, `unit_sort`, `account_sort`, `collection_search`, `collection_search_U0130`, `collection_search_combining_dot`, `question_bank_search`, `template_search`, `response_search`, `rbac_audit_search`, dan `unicode_probe_matrix` (`I`, `i`, `İ`, `i\u0307`, `é`, `e\u0301`, `ß`, `İstanbul`, `istanbul`, `ISTANBUL`) identik. Kontrol `lower('İ')` mentah masih berbeda (`69` vs `69cc87`), sedangkan `form_schema.collection_search_key('İ')` identik (`69` vs `69`), dengan hasil cocok `[4, 4]` baik untuk `İ` maupun `i` + U+0307. |
| Kebersihan & stack aktif | **PASS** — Kontainer/volume gladi terhapus bersih; 9 layanan aktif dan volume `teman-dinamis_postgres_data` tidak berubah. |

Putaran akhir (`node .local/evidence/r8-gladi-postgres/gladi.cjs`) mencatat **0,833 detik** untuk dump, **0,327 detik** untuk dump role, **0,865 detik** untuk pemulihan role dan pembuatan database, **1,322 detik** untuk `pg_restore`, dan **2,629 detik** untuk pembandingan menyeluruh (arsip 378.604 byte). [Hasil tersaring](../../.local/evidence/r8-gladi-postgres/result.json) · [Skrip gladi](../../.local/evidence/r8-gladi-postgres/gladi.cjs)

## Langkah berikutnya (memerlukan otorisasi Owner)

Gladi migrasi logis dari PostgreSQL 18.7 Debian aktif ke PostgreSQL 18.7 Alpine Trial (`0 Critical / 0 High`) telah **LULUS**. Peralihan PostgreSQL lokal aktif (memperbarui `infra/postgres/Dockerfile`, `compose.yaml`, `BLUEPRINT.md`, serta dump/restore logis ke volume baru sambil mempertahankan volume Debian `teman-dinamis_postgres_data` sebagai cadangan rollback) tetap **menunggu persetujuan eksplisit Owner**.
