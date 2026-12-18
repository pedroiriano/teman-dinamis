# Bukti publikasi mandiri R1.2

Verifikasi lokal pada 16 November 2026 WIB, proyek Compose `teman-dinamis`. Docker Engine Server 29.9.3, Compose 5.7.1, PostgreSQL 18.7, Nginx 1.31.8, Go builder 1.27.4, React 19.3, dan Node host 24.11.1. [Kontrak publikasi mandiri](../../contracts/form-publication-r12.md) · [Fase aktif](FASE.md)

## Perubahan dan keputusan

| Bagian | Hasil |
| --- | --- |
| Form Schema | IAM memeriksa sesi, penugasan, dan `form:create` pada lingkup aktif. Form Schema mengunci draf, membuktikan pemilik dengan `created_by`, dan memeriksa dua revisi. Konfigurasi, publikasi, tutup, buka kembali, dan arsip tersedia pada jalur pemilik. Mutasi review lama mengembalikan 410 untuk pemilik. |
| Migrasi 006 | Penanda `owner_authorized` default `false`. Audit aktor asli, lingkup, korelasi, aksi, dan urutan menjadi syarat untuk mengakui command historis. Lease command yang ditahan dibatalkan. Pemilik dapat mengganti intent yang ditahan lewat tindakan eksplisit yang sah pada status efektif. |
| Transaksi dan kontrak | Snapshot immutable, target workflow, outbox serta audit ditulis atomik. Retry memakai command ID yang sama dan ACK diverifikasi terhadap urutan terkini. Riwayat peninjauan masih bisa dibaca. Consumer sintetis hanya menjangkau entitas fixture. |
| Web | Panel Publikasi menampilkan aksi pemilik, settings, status efektif, transisi tertunda, riwayat dan perbandingan versi. Perubahan pengaturan lokal dipertahankan saat HTTP 409. Browser memakai kembali ID permintaan setelah gangguan jaringan jika tindakan dan inputnya sama. |

## Verifikasi yang dijalankan

| Verifikasi | Hasil aktual |
| --- | --- |
| `./scripts/compose.ps1 build form-schema-service gateway` | PASS. Tes Go di builder, build server, dan build React berhasil. |
| `node scripts/smoke-owner-legacy.cjs --apply-migration` | Migrasi skema 5 → 6 tercatat. Asersi sebelum restart lulus untuk audit owner, pembatalan lease lama, dan claim yang melewati command nonpemilik. Pembacaan HTTP pertama gagal saat pergantian gateway. Skrip kini mencoba ulang pembacaan setelah restart. |
| `node scripts/smoke-owner-legacy.cjs` | PASS sesudah gateway healthy. Writer lama menghasilkan command ditahan. Pemilik menggantinya dengan command berurutan baru. Audit dan metadata persetujuan sintetis historis tetap terbaca. |
| `node scripts/smoke-publication.cjs` | PASS. Pembuat biasa menerbitkan langsung. Admin nonpemilik, editor, serta akses lintas entitas/unit ditolak. CAS draf/workflow, HTTP 410 untuk jalur lama, idempotensi, audit pemilik, jadwal/kuota, dua snapshot dan perbandingan versi teruji. Outbox dan status efektif bertahan saat restart. Consumer sintetis membuktikan retry serta penolakan ACK salah lingkup, salah identitas, duplikat, lease kedaluwarsa, dan urutan lama termasuk setelah ditutup. |
| `node scripts/smoke-publication-browser.cjs` | PASS di Edge headless melalui Playwright, 390 × 844. Login MFA, pemilihan unit, akses keyboard, konflik pengaturan 409 dengan input lokal tetap tersedia, reload saat tertunda, snapshot dan diff, tutup/buka/arsip teruji. Screenshot panel dengan data sintetis ada di `.local/r12-publication-mobile.png`. |
| `node scripts/smoke-r11-access.cjs` dan `node scripts/smoke-schema.cjs` | PASS. RLS/ACL, penolakan publikasi oleh editor, revisi, duplikasi, sepuluh tipe, dan kompatibilitas draf lama. |
| `node scripts/smoke-publication-migration.cjs` dan `node scripts/test-publication-time.mjs` | PASS. Replay migrasi, writer draf lama, konversi zona IANA dan gap DST. |
| Perbandingan data lama dan kesehatan | Sidik baris draf, versi, workflow dan jurnal workflow cocok sebelum/sesudah. Fixture dihapus dan jumlah penugasan Super Admin tetap. Satu command tertunda lama cocok dengan audit pemilik dan dibiarkan dalam antrean. Gateway, IAM, Form Schema dan PostgreSQL healthy. |

## Handoff

**R1.2 lulus lokal dan R1.3 siap dimulai.** R1.3 menambahkan pengelolaan kolaborator dan penilai dengan pencabutan akses. Workflow CI lokal mencakup uji R1.2. Protected CI belum berjalan pada checkout ini.

Untuk mencoba, masuk sebagai pemilik draf, simpan draf, buka **Publikasi** → **Pengaturan publikasi**, simpan, lalu klik **Terbitkan versi**. Stack biasa menampilkan **Transisi tertunda** sampai layanan penerimaan memberi ACK teknis. R4.1a memasang consumer Submission Engine aktual. Mode token, SSO, dan pengindeksan masih berupa konfigurasi pada irisan ini.
