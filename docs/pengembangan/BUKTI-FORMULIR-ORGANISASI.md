# Bukti akses formulir organisasi

## Perubahan

Beranda, Koleksi, dan menu **Formulir** menyediakan pintasan **Formulir organisasi** bagi akun yang berizin. Halaman menyediakan judul, unit, status, tanggal pembaruan, pencarian, filter status, dan paginasi server. Akun dengan lingkup entitas dapat memilih **Lingkup entitas** untuk melihat satu entitas. Pada pilihan unit, peran bawaan yang berwenang melihat unit itu beserta turunannya.

[Kontrak izin](../../contracts/form-access-r13.md#daftar-formulir-organisasi) mendokumentasikan kapabilitas IAM `form:oversight:list`, pemeriksaan penugasan aktif, dan proyeksi daftar. Migrasi aditif `017_organization_forms.sql` menambahkan jalur baca dengan RLS dan izin kolom terbatas pada skema Form Schema. Akses isi draf, perubahan, penerbitan, dan respons tetap memakai izin objek masing-masing.

## Verifikasi lokal

| Pemeriksaan | Hasil |
|---|---|
| `./scripts/compose.ps1 build gateway iam form-schema-service` dan start stack dengan `./scripts/compose.ps1 up -d --wait --wait-timeout 160` | PASS. IAM, Form Schema dan gateway sehat setelah migrasi. |
| `./scripts/compose.ps1 build gateway` dan `./scripts/compose.ps1 up -d --no-deps --wait gateway` | PASS. Build akhir memuat perbaikan lebar tabel dan gateway sehat. |
| `node scripts/smoke-organization-forms.cjs` | PASS. Super Admin melihat formulir akun lain. Cakupan turunan, penolakan cabang sejajar/entitas lain, pencarian, filter, paginasi, serta penolakan akses draf dan respons terverifikasi dengan fixture sintetis. |
| Edge, viewport 390 × 844 piksel, dalam skrip yang sama | PASS. Pintasan Beranda dapat dibuka dengan Enter, pencarian menampilkan formulir dari cabang yang tepat, dan halaman muat tanpa gulir horizontal. |

Fixture sintetis dibersihkan setelah pengujian. Pengujian menggunakan stack lokal `teman-dinamis` dan sesi fixture.
