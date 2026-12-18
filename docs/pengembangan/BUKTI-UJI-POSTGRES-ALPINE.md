# Uji PostgreSQL 18.7 Alpine untuk staging

20 November 2026 · Docker lokal · `linux/amd64`

| Image | High | Critical | Temuan |
| --- | ---: | ---: | --- |
| PostgreSQL 18.7 Debian yang aktif | 115 | 1 mentah, 0 setelah OpenVEX spesifik image | [Bukti baseline](BUKTI-REMEDIASI-HIGH.md) |
| `postgres:18.7-alpine3.24` resmi | 26 | 1 mentah | Seluruh temuan tercatat pada pustaka standar Go 1.24.6 di `/usr/local/bin/gosu`. Paket OS Alpine 3.24.4 mencatat 0 High dan 0 Critical. [Scan mentah](../../.local/evidence/postgres-18.7-alpine324/trivy.json) |

Kandidat resmi yang diuji memakai `postgres@sha256:ff64c9e3bdf8e2120107d3559de8db314e8305f7e38c5105903c6295876738ff`. Trivy 0.76.2 memakai basis advisori yang sama dengan baseline dan mencocokkan ID image. Pemindai mengaitkan Critical CVE-2025-68121 dengan versi Go pada binari `gosu`. Jangkauan jalur kode TLS pada binari itu belum diuji. [Identitas image](../../.local/evidence/postgres-18.7-alpine324/image.txt) · [Advisori Go](https://pkg.go.dev/vuln/GO-2026-4337)

## Kompatibilitas terisolasi

- Startup PostgreSQL 18.7 sebagai pengguna `postgres`, kueri SQL/XML, dan lima skrip migrasi kanonis lulus pada Alpine.
- `pg_dump -Fc` dari Debian dan `pg_restore --exit-on-error --single-transaction` ke basis data baru Alpine lulus. Sidik draf dan respons sintetis, indeks, role, dan kebijakan RLS cocok. Role runtime yang sudah dibuat oleh migrator dapat melihat respons di lingkupnya dan mendapat nol baris di luar lingkup.
- Klaster sumber memakai glibc `en_US.utf8`, sedangkan klaster Alpine diuji dengan ICU `en-US`. Hasil urutan 12 contoh teks cocok, termasuk huruf besar, aksen, dan angka. Kesetaraan kolasi di luar sampel dan alur API/web di staging masih perlu dibuktikan. [Log uji](../../.local/evidence/postgres-18.7-alpine324/compatibility.log)
- Dua instans memakai volume sementara, tanpa jaringan eksternal, dan sudah dibersihkan. ID kontainer aktif, ID image, volume serta status sehat sama sebelum dan sesudah. [Identitas aktif sebelum](../../.local/evidence/postgres-18.7-alpine324/live-before.txt) · [Identitas aktif sesudah](../../.local/evidence/postgres-18.7-alpine324/live-after.txt)

## Verifikasi independen image Alpine Trial

Ketiga image dipindai ulang dari Docker lokal dengan Trivy 0.76.2, basis advisori yang sama, dan tanpa OpenVEX. Basis advisori tercatat diperbarui pada 19 November 2026 pukul 19.04 UTC. ID pada laporan cocok dengan masing-masing image `linux/amd64`. [Identitas image](../../.local/evidence/r8-postgres-alpine-verifikasi/images.json) · [Ringkasan pemindaian](../../.local/evidence/r8-postgres-alpine-verifikasi/summary.json)

| Kandidat | Paket OS terdeteksi | High mentah | Critical mentah |
| --- | ---: | ---: | ---: |
| `teman-dinamis-postgres:18.7-hardened` · Debian | 141 | 115 | 1 |
| `postgres:18.7-alpine3.24` · Alpine resmi | 53 | 26 | 1 |
| `teman-dinamis-postgres:18.7-alpine-trial` · Alpine dengan `su-exec` 0.3-r0 | 54 | **0** | **0** |

Alpine Trial diuji pada ID `sha256:4b71cb8e31bc87edfd3b626b55ca0e8829feb76dff999d7941f9215eb5b648b7`. `gosu` sudah dikeluarkan dari filesystem runtime. Entrypoint memakai `su-exec` dan startup berhasil dengan PID 1 berjalan sebagai pengguna `postgres`. [Pemindaian mentah Alpine Trial](../../.local/evidence/r8-postgres-alpine-verifikasi/alpine-trial.trivy.json) · [Pemeriksaan entrypoint](../../.local/evidence/r8-postgres-alpine-verifikasi/runtime-package.txt)

Lima migrator dan pemulihan dari Debian ke Alpine Trial lulus pada kontainer terisolasi. Sidik data draf dan respons, indeks, role, dan kebijakan RLS cocok. Uji runtime menolak pembacaan lintas entitas, dan urutan 12 contoh teks cocok pada ICU `en-US`. Kontainer uji dibersihkan. Database aktif tetap sehat, dengan ID kontainer, ID image dan volume yang sama. [Log kompatibilitas](../../.local/evidence/r8-postgres-alpine-verifikasi/compatibility.log) · [Identitas database aktif setelah uji](../../.local/evidence/r8-postgres-alpine-verifikasi/live-after.txt)

**Alpine Trial siap diuji di staging.** Hasil keamanan dan kompatibilitas ini berlaku pada image yang diperiksa. Pengujian aplikasi penuh, beban, pemulihan lingkungan tujuan, protected CI, dan UAT masih mengikuti gerbang R8. Produksi tetap **NO-GO**.

## Uji seluruh stack lokal

Stack paralel `teman-dinamis-alpine-local` berjalan di `http://127.0.0.1:18081` melalui Docker Compose 5.7.1. Overlay lokal memakai jaringan dan secret uji sendiri serta volume baru `teman-dinamis-alpine-local_postgres_data`. Server dan kelima migrator memakai image Alpine Trial yang diperiksa di atas. PostgreSQL 18.7 menginisialisasi basis data dengan ICU `en-US`. Sembilan layanan berjalan dan kelima migrator keluar dengan kode 0. [Status layanan](../../.local/evidence/r8-alpine-stack/services.json) · [Versi dan kolasi](../../.local/evidence/r8-alpine-stack/db-fresh.txt) · [Identitas image](../../.local/evidence/r8-alpine-stack/image-proof.txt)

| Skenario | Hasil |
| --- | --- |
| Login | Pemilik lulus login MFA di browser dan membuka beranda. Admin dan penilai lulus login MFA melalui API. |
| Penerbitan | Kuis dan daftar hadir berstatus `PUBLISHED` efektif setelah ACK layanan. |
| Respons | Empat respons kuis dan satu respons daftar hadir bertanda tangan mendapat HTTP 201. Pemilihan PNG melalui keyboard lulus pada lebar 320 px. |
| Analitik | Layanan analitik mengembalikan tepat empat respons kuis untuk admin entitas tanpa isi jawaban. Statistik kuis cocok dengan fixture dan pembatasan akses penilai/admin lulus. |
| Pemulihan | Pemulihan ke kontainer terisolasi dari image Alpine Trial yang sama lulus dalam 3,11 detik. Sidik respons, ledger, nilai, aset tanda tangan dan outbox cocok. |

Pengujian memakai salinan smoke test R6 yang diarahkan ke port dan project uji. Pemeriksaan akhir mencocokkan ID gateway dan Alpine Trial dengan pemindaian mentah **0 High dan 0 Critical**, membuktikan fixture dihapus, serta mencocokkan ID kontainer, image, dan volume stack Debian sebelum dan sesudah. Stack paralel tetap berjalan. [Log alur lengkap](../../.local/evidence/r8-alpine-stack/e2e.log) · [Pemeriksaan akhir](../../.local/evidence/r8-alpine-stack/postflight.txt)

**Keputusan untuk database lokal aktif.** Kandidat lulus uji aplikasi dengan data sintetis dan layak dijadwalkan untuk peralihan. Sebelum pengalihan, buktikan pemulihan cadangan data aktif ke volume Alpine baru dan cocokkan data, role serta kolasi. Pertahankan volume Debian untuk rollback, dengan penghentian penulisan saat mengambil cadangan final dan validasi sebelum membuka trafik. Uji ini memakai data sintetis dan keputusan produksi tetap **NO-GO**.
