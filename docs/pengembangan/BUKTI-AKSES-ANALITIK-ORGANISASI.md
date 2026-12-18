# Bukti Fase 2 — Akses Sistem/Organisasi dan analitik hierarkis

| Elemen | Hasil |
| --- | --- |
| Tujuan | Tambah akun dengan Akses Organisasi sebagai pilihan awal. Akses Sistem dipilih secara eksplisit oleh administrator berwenang. Daftar pengawasan dan analitik mengambil cakupan organisasi dari IAM. |
| Lingkup | IAM 007, Analytics 002, UI Kelola pengguna dan Beranda. [Kontrak IAM](../../contracts/iam-http.md) · [Kontrak Form Schema](../../contracts/form-access-r13.md) |
| Penerimaan | Anggota langsung mendapat lingkup tepat. Pengelola Dinas membaca cabangnya, Pengelola Bidang membaca subcabangnya, dan pengelola tingkat bawah tidak dapat mengakses cabang sejajar atau induk, termasuk melalui permintaan langsung. |
| Perlindungan | Cakupan analitik dibatasi oleh RLS, daftar unit IAM dan izin `analytics:account:view`. Pembacaan isi draf, respons, dan ekspor tetap memakai otorisasi objek. Admin lingkup terbatas tidak dapat memberikan Akses Sistem atau mengatur kredensial akun sistem. |

## Hasil verifikasi lokal

| Pemeriksaan | Hasil |
| --- | --- |
| Build `iam`, `analytics-aggregation-service`, `gateway`. Migrasi melalui `iam-migrate` dan `analytics-migrate`. | PASS. IAM versi skema 7, Analytics versi skema 2 dan HTTP lokal 200. |
| `node scripts/smoke-organization-forms.cjs` | PASS. Akun bawaan Anggota ditugaskan tepat pada Tim. Pengelola Dinas, Bidang, dan Tim masing-masing melihat 38, 18, dan 7 respons sintetis. Total, tren, rincian unit dan rincian formulir cocok. Permintaan ke induk, cabang sejajar serta entitas lain ditolak. Edge 390 px membuka rincian analitik dan panel Tambah pengguna lewat keyboard. |
| `node scripts/smoke-system-access.cjs` dan `node scripts/smoke-system-access.cjs --operator` | PASS pada image IAM akhir. Uji HTTP IAM pada PostgreSQL sementara membuktikan penetapan awal melalui API yang berwenang dan jalur operator, termasuk MFA, entitas baru, dan isolasi admin lingkup terbatas. |
| `node scripts/smoke-rbac-management.cjs` dan `node scripts/smoke-p3-integrations-analytics-pdp.cjs` | PASS. Regresi pengelolaan akun, peran, unit, dan agregasi non-PII dari pengiriman aktual. Uji P3 dijalankan kembali setelah pembatasan login mereda. |

## Ringkasan formulir organisasi pada Beranda

9 Desember 2026. Pemeriksaan baca-saja pada Podman memverifikasi bahwa Bidang Aplikasi Informatika merupakan anak aktif dari Dinas Komunikasi dan Informatika dan dua formulir di Bidang termasuk cakupan cabang Dinas. Ringkasan koleksi pribadi sebelumnya hanya menghitung formulir pada unit pilihan.

Beranda kini menampilkan hingga tiga **Formulir terbaru organisasi** dari halaman pertama endpoint pengawasan yang sudah dilindungi IAM. Daftar lengkap membuka cabang unit aktif jika pengguna memiliki izin pada unit tersebut. Pengguna dengan izin entitas masih dapat memilih seluruh entitas. Ringkasan koleksi, pemilik draf, dan akses respons tetap mengikuti kontraknya masing-masing.

**PASS** build dan healthcheck gateway Podman. `node scripts/smoke-organization-forms.cjs` membuktikan Beranda Dinas menampilkan draf yang dibuat Super Admin di Bidang, koleksi pribadi Dinas tetap terpisah, dan cabang sejajar serta tingkat induk tetap terlindungi bagi pengelola bawahan. Navigasi cabang, pencarian, pratinjau, dan reflow Edge 390 px lulus dengan fixture sintetis.

## Perbaikan filter cabang, penugasan peran, dan hitungan Beranda

9 Desember 2026 · Podman lokal `teman-dinamis`.

| Pemeriksaan | Perubahan dan bukti |
| --- | --- |
| Filter **Unit dan turunannya** | Penyaringan dipindah dari pencocokan ID baris ke irisan subpohon IAM. **PASS** `node scripts/smoke-organization-forms.cjs` untuk hasil lintas halaman, kursor per filter, cakupan unit, isolasi entitas, dan filter di Edge 390 px. |
| **Ubah peran** di Tata Kelola | Label lingkup kini diimpor dari modul bersama. `PUT /rbac/assignments` menyimpan penggantian satu penugasan dan audit dalam satu transaksi. **PASS** `node scripts/smoke-rbac-management.cjs` untuk perubahan Kepala Bidang → Sekretaris Dinas → Kepala Dinas di Edge 390 px, penolakan lintas cabang/entitas, konflik tujuan duplikat, penolakan peran admin inti, dan audit. |
| **Koleksi saya** di Beranda | Ringkasan memakai agregat pemilik dan ACL dalam cakupan yang diizinkan IAM. Migrasi aditif Form Schema 020 membatasi peran laporan ke kolom agregat dan ACL aktor sesi. **PASS** uji organisasi untuk hitungan kepemilikan pada Dinas dan Bidang, pemberian/pencabutan ACL, penolakan lintas lingkup, serta angka 1 pada Beranda Dinas dengan fixture. |
| Data aktual | Transaksi baca-saja PostgreSQL mendapatkan 2 formulir pada cabang Dinas dan 2 pada cabang Bidang. Keduanya berada langsung di Bidang. Masing-masing cabang memuat 1 formulir milik akun administrator dalam skenario laporan. |
| Penerapan lokal | **PASS** build IAM dan Form Schema beserta `go test ./...`, build UI, `nginx -t`, `./scripts/compose-podman.ps1 run --rm --no-deps -T form-migrate`, serta healthcheck IAM, Form Schema, dan gateway. Mutasi penugasan hanya dilakukan pada fixture sintetis yang dibersihkan. |

Kontrak terkait [IAM](../../contracts/iam-http.md) dan [Form Schema](../../contracts/form-access-r13.md).

## Cara mencoba

1. Buka **Tata Kelola → Pengguna**, lalu pilih **Tambah pengguna**. Gunakan **Akses Organisasi** dan pilih unit bila akses ingin dibatasi. Peran **Anggota** ditetapkan otomatis.
2. Masuk sebagai Manajer Unit. Pilih Dinas, Bidang, atau Tim yang ditugaskan, lalu buka **Beranda → Analitik organisasi → Rincian respons per unit**. Buka **Formulir → Formulir organisasi** untuk daftar dalam lingkup pengawasan.
3. Pada stack lokal belum ada akun global yang ditetapkan. Bila pemilik telah menunjuk akun Super Admin pertama, operator dapat menjalankan berikut dengan ID akun yang disetujui. Penetapan ini tidak dijalankan terhadap akun nyata saat pengujian.

```powershell
@{ BootstrapSystemAccountID = $tdSystemAccountId } | ConvertTo-Json -Compress | ./scripts/compose.ps1 run --rm -T --no-deps iam-admin
```
