# Bukti R4.2 — Tanda Tangan dan Aset Media Editor

| Elemen | Hasil |
| --- | --- |
| Tujuan | Peserta menandatangani daftar hadir lewat kanvas atau file PNG. Editor menggunakan unggahan gambar pada blok, pertanyaan, opsi dan header. |
| Pemilik data | Submission menyimpan tanda tangan dan audit unduhan. Form Schema menyimpan gambar dan ikatannya. Gateway dan web-client menghubungkan alur pengguna. |
| Penerimaan | Pemilik menerbitkan formulir yang sudah disimpan. Peserta memperoleh tanda terima server. Hanya versi publik efektif menyajikan media publik. Unduhan tanda tangan memerlukan izin pemilik. |
| Risiko dan kontrol | Validasi berkas aktual, ClamAV, batas ukuran/dimensi, encode ulang, kebutuhan alt text, RLS, revisi immutable dan binding di transaksi submit. |
| Migrasi | Form Schema 015 menambah `editor_media`. Submission 008 menambah audit unduhan `asset_reads`. Data lama dipertahankan. [Kontrak R4.2](../../contracts/form-assets-r42.md) |

## Pemeriksaan lokal

- Build `./scripts/compose.ps1 build gateway form-schema-service submission-engine-service` menjalankan build frontend, uji Go dan pemeriksaan Nginx. Script migrasi dan health check memastikan Form Schema 015 serta Submission 008 aktif.
- Putaran awal gagal lewat runner migrasi karena dua berkas baru belum terdaftar. Setelah keduanya didaftarkan, layanan lokal sehat dan publisher dimuat ulang agar tersambung ke Submission yang baru.
- PASS `node scripts/smoke-r42-assets.cjs`. API membuktikan pemindaian, MIME/ukuran/kosong, lingkup dan pencabutan akses, salinan/template, staging ulang, binding lintas tiket/formulir/versi, replay, waktu penerimaan server, audit unduhan dan perubahan proyeksi efektif. Edge headless menguji lebar 390 dan 430 piksel, unggah gambar melalui keyboard, mouse, simulasi touch/stylus, resize kanvas, hapus, alternatif PNG dan tanda terima.
- PASS `node scripts/smoke-interactions.cjs --api-only` untuk lampiran lama dan unduhan privat, serta regresi penghapusan dan koleksi. Runner membersihkan fixture sesuai lingkup sintetis. Gateway, IAM, PostgreSQL, ClamAV, Form Schema dan Submission sehat. Publisher berjalan dan mengirim ACK aktual.

## Coba manual

1. Di Galeri template, pilih **Daftar hadir kegiatan**. Tambahkan blok **Gambar** dari toolbar penyusun, masukkan teks alternatif, lalu **Unggah gambar** dan terbitkan.
2. Di tautan peserta, isi data kegiatan dan gambar tanda tangan lalu pilih **Gunakan tanda tangan**. Alternatifnya, pilih PNG. Pilih **Kirim jawaban** dan periksa waktu pada tanda terima.
3. Sebagai pemilik, buka respons peserta pada tab **Respons** dan pilih **Unduh tanda tangan**.

Video memakai URL Wikimedia yang diizinkan. Media umpan balik kuis, PDF rekap, retensi data nyata serta pengujian perangkat fisik mengikuti pekerjaan lanjutan. Hasil pengujian lokal tidak mencakup UAT atau CI produksi.
