# Bukti galeri template dan organisasi koleksi R2.2

Verifikasi pada 16 November 2026 WIB menggunakan stack lokal `teman-dinamis` dan wrapper Compose proyek. [Kontrak R2.2](../../contracts/form-templates-r22.md) · [Fase aktif](FASE.md)

## Kartu kerja

| Elemen | Implementasi |
| --- | --- |
| Galeri | Delapan template produk dengan pratinjau struktur, pencarian, dan filter sumber/kategori. Template daftar hadir dan kuis dapat dibuat sebagai draf berstruktur. Metadata kategori tetap tersimpan ketika pemanggil lama menyuntingnya. |
| Hak akses | Template pribadi terlihat untuk pembuat pada ruang kerja asal. Template unit memakai unit tepat dan izin IAM `rbac:role:assign` untuk pembuatan/perubahan. Hanya pemilik draf yang dapat menjadikan drafnya template. |
| Struktur salinan | Instansiasi/duplikasi membuat formulir privat, kode/ID baru dan penomoran revisi baru. ID pertanyaan, opsi dan kisi dipetakan ulang beserta kondisi yang terkait. Skor opsi dan sumber opsi internal dibersihkan. Snapshot template mengambil pertanyaan tanpa PIC, kode dokumen atau pengaturan publikasi sumber. |
| Folder dan favorit | Migrasi aditif 009 menambah metadata organisasi dan template pada Form Schema. Folder/favorit bersifat privat per akun dalam ruang kerja. Menghapus folder memindahkan item ke Tanpa folder. Pencarian/kapasitas halaman koleksi tetap dijalankan server. |
| Menu konteks | Lihat/Edit dapat mengatur organisasi pribadi. Edit dan pemilik dapat mengganti judul dengan pemeriksaan revisi. Duplikasi, simpan template dan arsip mengikuti izin pemilik. Permintaan arsip mengikuti ACK teknis R1.2. |

## Verifikasi aktual

| Perintah | Hasil |
| --- | --- |
| `./scripts/compose.ps1 build form-schema-service`, `build gateway`, dan `up -d --no-build --wait` | PASS. Tes Go builder, build React, dan startup lokal dengan migrasi 009. |
| `node scripts/smoke-r22-collection.cjs` | PASS. Delapan pilihan galeri. Daftar hadir/kuis terinstansiasi dengan ID berbeda dan kategori persisten. Template pribadi/unit terisolasi lintas akun, unit, dan entitas. Duplikasi/instansiasi memetakan referensi, menghilangkan skor dan membuat versi/ACL kosong. Favorit dan folder dapat diubah serentak tanpa saling menimpa. Penghapusan folder mempertahankan draf dan favorit. |
| `node scripts/smoke-r22-browser.cjs` | PASS di Edge headless 390 × 844. Galeri, pratinjau daftar hadir/kuis, folder, favorit, penggantian judul, template unit, duplikasi, dan arsip tertunda teruji lewat keyboard. Tangkapan sintetis tersedia di `.local/r22-gallery-mobile.png` dan `.local/r22-gallery-desktop.png`. |
| `node scripts/smoke-r21-collection.cjs`, `node scripts/smoke-r21-browser.cjs`, dan `node scripts/smoke-schema.cjs` | PASS. Regresi pagination berizin, preferensi setelah login ulang, pembuatan draf, serta kompatibilitas sepuluh tipe dan duplikasi. |
| Replay `./scripts/compose.ps1 run --rm --no-deps form-migrate` dan pemeriksaan sidik | PASS. Migrasi 009 tercatat satu kali. Sidik draf, ACL, versi, workflow, command, preferensi dan akun Super Admin cocok dengan baseline. Fixture akun, template tersimpan, folder, dan organisasi dibersihkan. Gateway, IAM, PostgreSQL dan Form Schema healthy. |

## Cara mencoba

Buka beranda pada unit yang diizinkan, klik **Pilih Template**, lalu pilih **Daftar hadir kegiatan** atau **Kuis pengetahuan**. Periksa strukturnya dan klik **Gunakan template**. Kembali ke koleksi untuk memakai **Kelola folder** dan menu **Tindakan** di formulir baru.

## Handoff

**R2.2 lulus lokal dan R3.1 siap dimulai.** Uji API R2.2 ditambahkan ke workflow CI. Protected CI belum dijalankan. Isian tanda tangan masuk R3.2 dan R4.2. Konfigurasi kuis masuk R3.4, serta penilaian aktual masuk R5.
