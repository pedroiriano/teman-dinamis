# Remediasi CSP Teman Dinamis

Tanggal 7 Desember 2026. Lingkup stack lokal `teman-dinamis` pada `127.0.0.1:18080`.

## Temuan dan perbaikan

- ZAP 2.17.0 melaporkan satu jenis temuan Medium `10055-13` pada dua URL. GET `/` memberi HTTP 200 dan GET `/robots.txt` memberi HTTP 404. Pemeriksaan langsung sebelum perbaikan mengonfirmasi bahwa kedua header CSP belum memuat `form-action`.
- Gateway menambahkan `form-action 'self'` pada kebijakan bawaan serta kebijakan khusus halaman peserta, shell tanpa indeks, hasil privat, dan verifikasi. Direktif `frame-ancestors` untuk sematan tetap memakai kebijakan formulir efektif. Header berlaku juga pada respons kesalahan melalui `always`.
- Semantik `/robots.txt` tetap HTTP 404. Perbaikan ini berlaku pada header keamanan, tanpa perubahan kebijakan pengindeksan.

## Bukti verifikasi

| Pemeriksaan | Hasil |
| --- | --- |
| `./scripts/compose.ps1 build gateway` dan `./scripts/compose.ps1 up -d --no-deps --no-build --wait --wait-timeout 60 gateway` | **PASS.** `nginx -t` sukses dan health check gateway lulus. |
| GET `/` dan `/robots.txt` setelah perbaikan | **PASS.** Keduanya memuat `form-action 'self'`. Status tetap 200 dan 404. |
| ZAP 2.17.0, sesi baru Safe, pemindaian pasif dua GET | **PASS.** Scanner `10055` aktif, antrean selesai, **0 alert `10055-13`** untuk dua URL tersebut. |
| `node scripts/smoke-r8-release.cjs --access` dengan Edge | **PASS.** Header diperiksa pada ruang kerja, robots, peserta, sematan, hasil, dan verifikasi. Daftar origin sematan, opt-in indeks, noindex/no-store, reflow 320 px, serta pengiriman peserta hingga tanda terima lulus dengan fixture sintetis. |
| Percobaan awal `node scripts/smoke-ux2.cjs --embed-only` | **GAGAL pada penyiapan fixture.** Publikasi fixture kuis menerima HTTP 403 sebelum uji header. Verifikasi gateway dan sematan dituntaskan memakai fixture R8 yang lulus. |

Hasil penutupan mencakup aturan dan URL yang dilaporkan pada gateway lokal. Rujukan [aturan ZAP 10055-13](https://www.zaproxy.org/docs/alerts/10055-13/) dan [CSP form-action](https://www.w3.org/TR/CSP3/#directive-form-action).
