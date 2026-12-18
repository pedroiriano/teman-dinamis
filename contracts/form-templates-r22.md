# Galeri template dan organisasi koleksi R2.2

Semua operasi menggunakan cookie IAM dan `form:create` pada entitas/unit aktif. Form Schema mengevaluasi kepemilikan atau ACL draf sebelum menjalankan tindakan pada objek. POST, PUT, dan DELETE memeriksa Origin. Respons privat memakai `no-store` dan `noindex`. [Kontrak koleksi](form-collection-r21.md) · [Batas akses R1.3](form-access-r13.md)

## Template

Gunakan awalan `/api/forms/entities/{entity}` dan parameter `?unit={unit}`.

| Operasi | Perilaku |
| --- | --- |
| POST `/templates/search` | Cari judul/deskripsi dengan `q`, `audience` (`ALL/BUILTIN/PERSONAL/UNIT`), `purpose`, dan `before`. Respons memuat template bawaan pada halaman awal, hingga 20 ringkasan template tersimpan, dan `next_cursor` untuk template tersimpan. |
| GET `/templates/{template}` | Baca struktur untuk pratinjau jika template dapat diakses. |
| POST `/templates/{template}/instantiate` | Buat draf privat milik aktor sesi di lingkup aktif. Judul, deskripsi template, kategori, dan struktur disalin. |
| POST `/drafts/{draft}/templates` | Simpan struktur dari revisi draf milik sendiri. Masukan memuat `title`, `description` opsional, `audience`, serta `revision` asal. Revisi usang menghasilkan 409. |
| PUT / DELETE `/templates/{template}` | Pembuat dapat mengubah nama/deskripsi atau menghapus template miliknya. Mengubah template unit masih memerlukan kapabilitas pengelolaan unit. Template bawaan dikelola oleh definisi produk. |

Template pribadi terlihat untuk akun pembuat pada ruang kerja asal. Template unit terlihat untuk akun internal dengan penugasan pada unit yang tepat. Pembuatan/perubahan template unit memerlukan unit aktif dan izin IAM `rbac:role:assign`. Izin tersebut tidak memberi akses ke draf orang lain. Pembuat dengan akses lingkup yang masih aktif dapat menghapus template yang ia bagikan. Menghapus template mempertahankan draf yang sudah dibuat darinya.

Instansiasi dan duplikasi menghasilkan ID formulir, kode, field, opsi, baris dan kolom baru. Referensi kondisi dipetakan sesuai jenis nilai. Angka, tanggal dan teks literal tetap bermakna sama, termasuk teks yang menyerupai UUID. Template mengambil opsi yang tersimpan dan melepas koneksi sumber opsi. Skor opsi dibersihkan. Template tidak mengambil PIC atau kode dokumen sumber. Payload template/duplikasi tidak memuat riwayat, ACL, folder, favorit, jawaban, nilai peserta, aksi outbox, aset peserta, tanda tangan, atau konfigurasi publikasi sumber.

Template bawaan meliputi formulir kosong, survei layanan, pendaftaran kegiatan, daftar hadir, evaluasi kegiatan, kuis, pendataan, dan pengaduan. Daftar hadir menghasilkan pertanyaan peserta/unit/kegiatan/tanggal/konfirmasi dengan kategori `ATTENDANCE`. Sejak R3.2, instansiasi Daftar Hadir bawaan juga menyertakan tanda tangan wajib. Draf yang dibuat sebelumnya tetap bisa disunting dengan struktur asalnya. Kuis menghasilkan pertanyaan pilihan dan uraian dengan kategori `QUIZ`. Jembatan kategori disimpan sebagai `metadata.purpose` dan dipertahankan ketika klien lama menyimpan draf. Penerimaan aset tanda tangan mengikuti R4.2. Konfigurasi kuis, kunci jawaban, dan penilaian mengikuti fase masing-masing. [Kontrak isian R3.2](schema/r32.md)

## Folder, favorit, dan tindakan formulir

- `GET /folders` mengembalikan folder privat akun pada ruang kerja aktif, maksimum 50 per halaman dengan `after`. `POST /folders` dan `PUT /folders/{folder}` menyimpan `name`. Nama ganda dalam lingkup akun memberi 409. `DELETE /folders/{folder}` melepas lokasi formulir di folder tersebut.
- `PUT /drafts/{draft}/organization` menerima `favorite` boolean dan/atau `folder_id` UUID milik akun. Kirim `folder_id: ""` untuk memindahkan kembali ke **Tanpa folder**. Properti yang dihilangkan tidak berubah. Pemilik dan kolaborator Lihat/Edit dapat mengatur lokasi/favorit pribadinya.
- `POST /collection` menambahkan filter `folder` (kosong, `ROOT`, atau UUID) dan `favorite` boolean. Pencarian ikut memeriksa nama folder privat yang sesuai. Item dapat memuat `favorite`, `folder_id`, `folder_name`, dan revisi draf. Total ringkasan tetap berlingkup akun dan workspace.
- `PUT /drafts/{draft}/title` menerima `title` dan `revision` untuk pemilik atau kolaborator Edit. Perubahan membuat revisi baru secara atomik bersama snapshot dan mempertahankan versi terbit. Revisi usang menghasilkan 409.
- Duplikasi dan simpan template memerlukan pemilik. Arsip di menu konteks memakai alur publikasi R1.2, termasuk status tertunda hingga ACK teknis. [Kontrak publikasi](form-publication-r12.md)

Migrasi 009 menambah folder, organisasi koleksi, dan snapshot template di skema Form Schema dengan RLS. [Bukti R2.2](../docs/pengembangan/BUKTI-R2.2.md)

Migrasi 011 menambahkan kolom layout opsional pada template. Simpan template dan instansiasi memetakan bagian, blok, cabang, gambar, dan operand dengan ID baru. [Kontrak R3.3](form-layout-r33.md)
