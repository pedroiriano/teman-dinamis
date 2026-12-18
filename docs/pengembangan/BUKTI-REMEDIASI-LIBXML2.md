# Remediasi libxml2 pada PostgreSQL dan ClamAV

24 November 2026 · Docker lokal `teman-dinamis` · `linux/amd64`

Trivy sebelumnya menemukan CVE-2026-86144 pada `libxml2` `2.13.9-r2` di kedua image. PostgreSQL 18.7 dan ClamAV 1.5.4 kini memasang `2.13.9-r3` dari repositori Alpine. Dockerfile masing-masing mensyaratkan minimal revisi tersebut. [Paket Alpine](https://pkgs.alpinelinux.org/packages?arch=x86_64&branch=v3.24&name=libxml2)

| Layanan | High sebelum → sesudah | Critical sesudah | ID image lokal terpasang |
| --- | ---: | ---: | --- |
| PostgreSQL 18.7 | 1 → **0** | **0** | `sha256:c4ecd945303df1b89afb67e4f8edfa1a319ffdd8bf404894b2687b18e09adcae` |
| ClamAV 1.5.4 | 1 → **0** | **0** | `sha256:978e1eeda99bf2d37b5dda573932b76d2808679ee6ca6642149fbdda10c60901` |

Pemindaian mentah memakai Trivy 0.76.2 dan basis advisori yang diperbarui pada **24 November pukul 02.02 WIB**. ID image dari sembilan layanan aktif cocok dengan delapan laporan image unik yang mencatat 0 Critical dan 0 High. [Scan PostgreSQL](../../.local/evidence/teman-dinamis-libxml2-20261124/postgres.trivy.json) · [Scan ClamAV](../../.local/evidence/teman-dinamis-libxml2-20261124/clamav.trivy.json) · [Kecocokan ID runtime](../../.local/evidence/teman-dinamis-libxml2-20261124/running-image-proof.txt)

- `./scripts/compose.ps1 config --quiet` dan `build postgres clamav` lulus. `up -d --no-deps --no-build --wait --wait-timeout 90 postgres clamav` mengganti hanya PostgreSQL dan ClamAV. Compose menunjuk tag PostgreSQL yang sudah ditambal untuk eksekusi migrator berikutnya. [Log build](../../.local/evidence/teman-dinamis-libxml2-20261124/build.log) · [Log pemasangan](../../.local/evidence/teman-dinamis-libxml2-20261124/stack-up.log)
- PostgreSQL kembali sehat dan memakai identitas klaster yang sama. Versi PostgreSQL 18.7, kolasi ICU `en-US`, dan operasi SQL/XML terverifikasi. Volume PostgreSQL Alpine, volume Debian untuk rollback, dan volume signature ClamAV tetap sama. `clamd --version` membuktikan versi 1.5.4. [Verifikasi runtime](../../.local/evidence/teman-dinamis-libxml2-20261124/runtime.txt) · [Volume](../../.local/evidence/teman-dinamis-libxml2-20261124/volumes-after.txt)
- `node scripts/smoke-p3-integrations-analytics-pdp.cjs` lulus. Jalur impor menerima fixture bersih dan menolak EICAR dengan `422 MALWARE_DETECTED`. Jumlah akun, entitas, draf, dan respons kembali ke kondisi awal setelah fixture dibersihkan. [Log smoke test](../../.local/evidence/teman-dinamis-libxml2-20261124/smoke.log)
