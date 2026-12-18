# Bukti modul Tautan Formulir

**16 November 2026. Terverifikasi pada stack lokal `teman-dinamis`.** [Kontrak](../../contracts/short-form-links.md)

Pemilik membuka **Tautan Formulir** lewat sidebar atau Ctrl+K, mencari formulir, lalu memilih **Kelola tautan**. Pilihan yang sama tersedia di **Bagikan → Kelola tautan singkat**. Ketik nama atau pilih **Gunakan judul**, simpan, lalu gunakan **Salin tautan singkat**. Contoh hasilnya `http://127.0.0.1:18080/s/survei-layanan`. Untuk formulir ditutup, daftar modul menyediakan filter **Ditutup** agar pemilik tetap bisa melihat atau menonaktifkan alias.

| Pemeriksaan | Hasil |
| --- | --- |
| `scripts/compose.ps1 build gateway form-schema-service submission-engine-service` | PASS. Vite, `nginx -t`, dan uji modul Go Form dan Submission. |
| `node scripts/smoke-short-links.cjs` | PASS. Dua entitas sintetis memperebutkan nama yang sama. Uji meliputi izin, revisi, draf, format, ubah nama, nonaktifkan, tutup/buka, target redirect absolut eksternal yang tertolak, dan header cache/indeks. |
| Browser Edge 390×844 | PASS. Pencarian formulir, penetapan nama dari judul, penyimpanan, navigasi anonim ke formulir dan pengaturan yang sama pada panel Bagikan. |
| Stack dan data | PASS. Submission schema 7. Fixture entitas dan alias sudah bersih. Sidik draf, versi, pemeriksaan Form, dan akun Super Admin sesuai baseline. |

Batas irisan ini adalah satu alamat aktif untuk formulir publik. Alamat lama berhenti berfungsi dan tetap dicadangkan untuk formulir asal. Redirect menuju URL utama sehingga jadwal, kuota dan izin tetap diterapkan. QR, token undangan, SSO dan UAT produksi mengikuti fase terkait.
