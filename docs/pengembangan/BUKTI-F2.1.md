# Bukti penyusun draf F2.1

**Status implementasi dan pengujian lokal selesai pada 15 November 2026 WIB.** Stack `teman-dinamis` menyediakan daftar, pembuatan, penyuntingan, simpan dan pratinjau draf dengan satu field `text_short`. F2.2 dapat dimulai dengan kontrak tipe dan renderer yang sudah tersedia. [Langkah mencoba secara manual](../../README.md#menyusun-draf-f21)

## Perubahan yang diverifikasi

Form Schema berjalan di port internal 8082 melalui gateway. Layanan memakai role `form_runtime` dan migrasi dalam skema `form_schema`. Sesi serta penugasan diperiksa melalui endpoint internal IAM dengan secret antarlayanan. Endpoint internal tersebut ditutup di gateway. Akun runtime Form Schema tidak diberi akses ke tabel IAM. [Kontrak HTTP](../../contracts/form-schema-http.md) · [Keputusan integrasi](../arsitektur/ADR-0002-kontrak-draf-IAM.md)

ID formulir dan field ditetapkan server. Update mempertahankan ID, lingkup, serta pemilik. Pemeriksaan revisi dan perubahan berlangsung dalam satu transaksi dengan kunci baris. Role runtime hanya dapat memperbarui kolom isi draf serta revisi. Konteks RLS berakhir bersama transaksi.

Klien menggunakan renderer teks pendek yang dapat dipakai ulang. URL hash mempertahankan pilihan scope dan draf saat halaman dimuat ulang. Editor menampilkan status tersimpan, perubahan lokal dan konflik. Pada HTTP 409, nilai lokal dipertahankan dan pemuatan versi terbaru memerlukan konfirmasi pengguna.

## Pemeriksaan dan hasil

| Pemeriksaan | Hasil aktual |
| --- | --- |
| Build dan migrasi lokal | **PASS** `./scripts/setup-local.ps1`, `./scripts/compose.ps1 config --quiet`, dan `up --build --detach --wait`. Migrasi Form Schema diterapkan pada volume yang sudah ada. IAM dan Form Schema masing-masing memakai kredensialnya. |
| `node scripts/smoke-drafts.cjs` | **PASS** buat dan baca draf persisten, konflik dua update konkuren (satu 200 dan satu 409), ID field stabil, nilai wajib terjaga, penolakan penggantian ID field dan field JSON asing, batas pemilik Form Creator, entitas/unit salah, CSRF, kursor dua halaman, pencabutan izin, dan data bertahan setelah restart Form Schema. |
| RLS melalui role aplikasi | **PASS** jumlah draf 0 tanpa konteks, 22 pada konteks fixture yang sah, dan 0 setelah commit pada koneksi yang sama. Role runtime tidak memiliki hak mengubah pemilik draf atau membaca akun IAM. |
| Edge headless | **PASS** perjalanan buat draf lewat keyboard pada lebar 390 px. Muat ulang mempertahankan draf. Dua tab editor membuktikan konflik tanpa hilangnya judul dan label lokal. Pratinjau mempertahankan ID input setelah label/wajib diubah. Pengujian juga memakai viewport desktop 1365 px dan logout. |
| Tes Go terdekat | **PASS** tes modul IAM dan Form Schema, verifikasi checksum modul serta `go vet ./...`. Tes Form Schema mencakup validasi isi, ID field tetap, field asing, dan penolakan akses bila IAM gagal atau jawaban IAM tidak sah. |
| Keamanan dan regresi akhir | **PASS** `govulncheck` pada modul IAM dan Form Schema melaporkan `No vulnerabilities found.` pada saat pemeriksaan. Setelah build akhir, `smoke-drafts.cjs`, `smoke-local.ps1`, dan `smoke-iam.ps1` lulus. IAM, Form Schema, PostgreSQL, serta gateway sehat dan kedua job migrasi selesai dengan kode 0. |

Semua fixture pengujian draf memakai akun, entitas dan data sintetis sementara yang dibersihkan sesudah pengujian. Uji browser mengonfirmasi jumlah penugasan Super Admin yang sudah ada tetap sama. Volume PostgreSQL dan secret akun yang ada dipertahankan.

## Cakupan fase berikutnya

F2.2 melengkapi registry sepuluh tipe, aturan kondisional dan compiler skema. F2.3 melengkapi persetujuan dan versi terbit. Alur penerimaan jawaban masuk F3. Form Creator pada F2.1 hanya mengelola draf miliknya. Penugasan formulir kepada pengguna lain memerlukan kontrak serta operasi tersendiri ketika fitur tersebut dibangun.

Workflow CI sudah memuat uji draf melalui skrip yang sama. Eksekusi CI jarak jauh masih memerlukan checkout dengan remote. Kesiapan yang dibuktikan pada fase ini mencakup lingkungan lokal.
