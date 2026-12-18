# Bukti R4.3 — Akses Peserta

| Elemen | Lingkup |
| --- | --- |
| Tujuan | Pemilik mengelola undangan dan isian awal. Peserta membuka tautan, mengirim jawaban, mendapat tanda terima, dan menyunting respons bila diizinkan. |
| Layanan | Form Schema memeriksa pemilik dan menyimpan pengaturan versi. Submission mengelola grant, isian awal, email, dan edit. Gateway serta web-client menjaga jalur token dan media. |
| Data baru | Migrasi aditif Submission 009 menambah tabel tautan, ledger edit, serta kolom identitas dan revisi respons. |
| Penerimaan | Satu undangan menghasilkan satu respons saat dua sesi mengirim bersama. Pencabutan berlaku untuk tiket lama. Edit mempertahankan ID dan waktu penerimaan awal. Isian awal tetap dapat diubah. |
| Batas produk | Email diketik peserta tanpa verifikasi. Edit untuk formulir/survei mempertahankan aset terikat. SSO memerlukan provider dan uji pencabutan aktual. Retensi data nyata memerlukan keputusan pemilik. |

[Kontrak R4.3](../../contracts/participant-access-r43.md)

## Cara mencoba

1. Buka **Pengaturan → Publikasi**, pilih **Token**, atur email atau edit respons bila perlu, simpan pengaturan dan terbitkan versi.
2. Buka **Bagikan → Kelola undangan peserta**. Buat undangan, salin tautan atau unduh QR, lalu buka pada tab pengisi. Setiap undangan dapat mengirim satu kali.
3. Setelah kirim, simpan tanda terima dan buka tautan edit pribadi bila tersedia. Pemilik dapat mencabut undangan dari dialog **Bagikan**.
4. Untuk formulir publik, buka **Bagikan → Tautan dengan isian awal**, pilih pertanyaan pilihan, lalu buat tautan. Buka sebagai peserta dan ubah isian sebelum kirim.

## Verifikasi

- Build gateway, Form Schema dan Submission melalui `scripts/compose.ps1` menjalankan build Vite, uji Go dan pemeriksaan konfigurasi Nginx. Migrasi 009 dijalankan melalui runner proyek.
- PASS `node scripts/smoke-r43-participant.cjs`. Uji API mencakup akses anonim/undangan kedaluwarsa, pemilik/unit, dua submit konkuren, revokasi tiket unggah/media/edit, validasi email/isian awal, revisi usang, replay identik dan SSO tertutup. Edge 390×844 membuktikan gambar token terotorisasi, URL jaringan tanpa token, isian awal yang dapat diubah, edit lintas tab, dan QR yang dirender. Fixture sintetis dibersihkan.
- PASS `node scripts/smoke-r42-assets.cjs` dan `node scripts/smoke-short-links.cjs` untuk regresi tanda tangan, media dan tautan singkat.
- PASS `npm audit --omit=dev --package-lock-only` dengan nol advisory pada lockfile runtime. QR memakai `qrcode-generator` 2.0.4. [Dokumentasi paket](https://www.npmjs.com/package/qrcode-generator/v/2.0.4)
- Replay edit sempat berbeda pada pecahan detik. Penyimpanan dan respons diubah memakai presisi mikrodetik PostgreSQL, lalu uji ulang mengembalikan hasil identik.

Status lokal PUBLIC/TOKEN lulus. SSO `BLOCKED_IDP`. R4.4 dapat dimulai untuk alur yang telah terverifikasi. Bukti ini merupakan pengujian lokal dengan fixture sintetis.
