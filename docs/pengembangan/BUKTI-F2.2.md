# Bukti F2.2 · Sepuluh tipe dan validasi skema

**Selesai dan terverifikasi lokal pada 15 November 2026 WIB. F2.3 siap dimulai untuk pengembangan lokal.** Draf multi-pertanyaan, sepuluh tipe, validasi skema, kondisi, metadata, urutan keyboard, duplikasi dan pratinjau tersedia pada stack `teman-dinamis`. [Cara mencoba](../../README.md#menyusun-sepuluh-tipe-f22)

## Perubahan dan kompatibilitas

- Registry tunggal: [registry.json](../../services/form-schema-service/internal/schema/registry.json), di-embed Go dan diimpor React. [Kontrak tipe dan profil validasi](../../contracts/schema/README.md).
- Migrasi aditif 002 menambah JSONB dan snapshot revisi pada skema Form Schema. ID lama tidak diganti; default/skema snapshot legacy dilengkapi saat baca. Job migrasi dapat diulang dan mencatat versi 1 serta 2.
- API lama `field` tetap bekerja. API baru memakai `fields`; update legacy mempertahankan pertanyaan lain, metadata, konfigurasi yang tidak dikirim dan kondisi F2.2. Identitas tipe lama tidak ditukar. [Kontrak HTTP](../../contracts/form-schema-http.md).
- Simpan mengunci draf dan memeriksa revisi sebelum perubahan; draf dan snapshot di-commit bersamaan. Runtime tidak memiliki UPDATE/DELETE riwayat atau hak memindahkan pemilik/lingkup.
- Duplikasi membaca revisi tersimpan yang diizinkan, membuat identitas baru, memetakan kondisi dan menetapkan pemilik aktor. Tidak membaca tabel respons. Opsi API pada salinan menjadi snapshot mandiri.
- Renderer bersama digunakan penyusun dan pratinjau. Detail konfigurasi/sampel dirender saat dibuka. Preview membuang jawaban tersembunyi; field wajib mengikuti kondisi. ID DOM sampel dan preview dibedakan.
- Konfigurasi sumber API hanya menerima kunci yang didaftarkan operator untuk entitas/unit persis. HTTPS, timeout, batas payload dan larangan redirect diterapkan. Sumber tidak tersedia tidak menimpa draf.

[Keputusan arsitektur](../arsitektur/ADR-0003-skema-multi-field-dan-snapshot.md) · [Kartu kerja/handoff](TUGAS-F2.2.md)

## Lingkungan dan identitas hasil

Host Windows, target container `linux/amd64`. Verifikasi baca-saja aktual:

| Komponen | Bukti aktual |
| --- | --- |
| Docker Engine Server | `docker version --format '{{.Server.Version}} {{.Server.Os}}/{{.Server.Arch}}'` → **29.9.3 linux/amd64**; bukan versi Desktop. |
| Compose khusus proyek | `./scripts/compose.ps1 version --short` → **5.7.1**; konfigurasi efektif `teman-dinamis`. |
| Nginx berjalan | `./scripts/compose.ps1 exec -T gateway nginx -v` → **1.31.8**. |
| PostgreSQL berjalan | `SHOW server_version` melalui container → **18.7 (Debian 18.7-1.pgdg13+2)**. |
| Build Go/React | Dockerfile Go **1.27.4**, modul `go 1.27.4`; React **19.3.0** dari lockfile, dibangun dengan `npm ci`. Tidak ada perubahan target teknologi. |
| Volume existing | `teman-dinamis_postgres_data`, waktu pembuatan **2026-11-15T06:37:47Z**, tetap digunakan. |
| Kesehatan akhir | IAM, PostgreSQL, Form Schema dan gateway **healthy**. Migrasi Form Schema tercatat 1 dan 2. |

Image yang benar-benar berjalan sesudah build akhir:

```text
form-schema-service sha256:c9393e6b1adcf855cc277bb8c4675201c8f303dd05e3c6e4e065cd8ef57ae354
gateway             sha256:1f6d7f1d50cda093d76fd2771cad854ba20f4a351ef0336299807f57c930603e
```

Workspace belum merupakan checkout Git dengan remote; tidak ada SHA commit, PR atau hasil CI jarak jauh yang dapat diklaim. [Manifest SHA-256 sumber/bukti](bukti-f22/sumber.sha256) mengidentifikasi berkas penyerahan lokal. Workflow CI ditambah uji F2.2 melalui skrip yang sama; eksekusi remote belum dilakukan.

## Pengujian aktual

| Perintah/skenario | Hasil |
| --- | --- |
| `go test ./...` di Form Schema dengan `GOTOOLCHAIN=go1.27.4` | **PASS**. Sebelas suite portabel, **35 contoh jawaban**, ditambah variasi format, kalender, kondisi, matriks opsional, whitespace Unicode, kompatibilitas dan sumber API. Compiler dibandingkan dengan JSON Schema tersimpan pada fixture. |
| `go vet ./...`, `go mod verify` | **PASS**; checksum modul terverifikasi. |
| `go run golang.org/x/vuln/cmd/govulncheck@latest ./...` | **PASS**, `No vulnerabilities found.` pada pemeriksaan sumber final. Ini pemeriksaan Go, bukan klaim hasil pemindaian seluruh infrastruktur. |
| `./scripts/compose.ps1 config --quiet`, `build form-schema-service gateway`, `up --detach --wait --wait-timeout 180` | **PASS**. Build turut menjalankan tes Go dan build React. Migrasi berjalan pada volume existing. |
| `node scripts/smoke-drafts.cjs` | **PASS** regresi F2.1: create/edit/reload, ID tetap, satu 200/satu 409, CSRF, tenant/unit/pemilik, pagination 20+2, RLS reset, pencabutan izin dan persistensi setelah restart. |
| `node scripts/smoke-schema.cjs` | **PASS** pada image server final. Baris bentuk legacy/config kosong dapat dibaca dan disunting; sepuluh tipe tersimpan/reload; label/opsi/urutan tidak mengganti ID; revisi 1 tetap sama setelah revisi 2; duplikasi/remapping; snapshot privat; sumber API tidak terdaftar dan skema/siklus/referensi salah ditolak; 409 dan persistensi setelah restart. |
| Batas akses baru | **PASS** GET draf, duplikasi dan GET revisi ditolak untuk pemilik lain dan unit salah (404), entitas tanpa penugasan (403). RLS riwayat tanpa konteks menghasilkan 0; hak UPDATE/DELETE riwayat tidak diberikan. Pembaruan kondisi lewat pemanggil legacy terjaga. |
| `./scripts/smoke-local.ps1` | **PASS** nama proyek, versi Compose/PostgreSQL/Nginx, gateway, React, migrasi, batas izin dan data setelah restart PostgreSQL/IAM/gateway. |
| `./scripts/smoke-iam.ps1` | **PASS** login, MFA, cookie, CSRF, entitas/unit, RLS, pencabutan izin, logout dan kedaluwarsa sesi. Kode/kontrak IAM tidak diubah. |
| `node scripts/smoke-schema-browser.cjs` dengan Playwright dan Edge | **PASS**, viewport **390 × 844**. Login MFA sintetis; membuat dan menyusun sepuluh tipe; konfigurasi/metadata; reload; keyboard tambah/hapus/naik/turun dengan fokus tetap; kondisi equals/not_empty termasuk whitespace Unicode; matriks lewat keyboard; unggah nonaktif; tanpa overflow horizontal atau ID DOM ganda; dua tab 409 mempertahankan judul/label lokal dan menyediakan unduhan. Flag pencarian false tetap false; daftar MIME dapat diketik dengan koma. Tidak ada exception browser. |

Uji API membandingkan fingerprint seluruh draf existing sebelum/sesudah fixture dan jumlah penugasan Super Admin. **PASS**, data existing dan penugasan tersebut tetap. Fixture memakai UUID/email/kata sandi/TOTP sintetis dan dihapus dalam `finally`, termasuk snapshot melalui FK milik fixture. Tidak mencetak kredensial/kunci MFA, tidak membaca berkas kredensial Super Admin, tidak menghapus volume.

Pengujian sumber API menggunakan server TLS sintetis di unit test: sumber sah, unit salah, URL bebas/HTTP, redirect dan opsi tanpa ID. Tidak ada endpoint organisasi nyata yang dikonfigurasi atau dihubungi.

## Pengukuran target render

Edge headless **157.0.4341.60**, Windows, Intel Core i7-1165G7 2,80 GHz, 8 logical CPU, RAM 16 GiB; viewport 390 × 844, tanpa throttling CPU. Dua pembukaan pemanasan dan sepuluh sampel untuk setiap ukuran.

Batas operasi: **klik membuka pratinjau → requestAnimationFrame berikutnya → pembacaan getBoundingClientRect**. Termasuk commit React dan layout; pengambilan skema, HTTP, login dan proses paint GPU berada di luar batas. Satu dari sepuluh pertanyaan tersembunyi oleh kondisi yang belum aktif. Tiap pilihan berisi dua opsi, tiap matriks satu baris/dua kolom, rating 1–5. Pengukuran bukan jaminan bagi semua perangkat atau matriks maksimum.

| Ukuran skema | Field terlihat | Median | p95 / maksimum | Target <50 ms |
| --- | --- | --- | --- | --- |
| 10 pertanyaan, 10 tipe | 9 | **16,9 ms** | **17,7 ms** | **PASS** |
| 100 pertanyaan, 10 tipe ×10 | 90 | **18,7 ms** | **30,0 ms** | **PASS** |

Pada sepuluh sampel, p95 nearest-rank sama dengan maksimum. [Sampel mentah dan perangkat](bukti-f22/render.json) · [Tangkapan preview ponsel sintetis](bukti-f22/pratinjau-ponsel.png)

## Pekerjaan berikutnya

**F2.3 siap dimulai secara lokal.** Masukannya: skema tervalidasi, ID stabil, revision/snapshot, fixture dan batas izin yang sudah terbukti. Bangun draf → peninjauan → persetujuan → versi terbit, mode akses, jadwal/kuota, tutup/buka, arsip dan kontrak aktivasi dengan perilaku timeout/ACK. Snapshot revisi draf saat ini belum merupakan versi terbit.

Penerimaan jawaban, pemrosesan desimal tersimpan, otorisasi referensi berkas, unggah, karantina, pemindaian dan penyimpanan tetap F3. JSON Schema standar perlu dijalankan bersama profil domain; referensi file pada fixture belum membuktikan berkas aman. Integrasi sumber API organisasi nyata menunggu registrasi operator sesuai lingkup. UAT, kapasitas lintas perangkat dan pengerasan produksi mengikuti fase terkait.
