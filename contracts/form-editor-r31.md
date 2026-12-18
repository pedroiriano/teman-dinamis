# Penyusun, tema, dan riwayat revisi R3.1

Penyusun memakai cookie sesi IAM, kapabilitas `form:create`, dan pemeriksaan entitas/unit serta objek melalui RLS. Pemilik dan kolaborator Edit dapat menyunting atau memulihkan draf. Kolaborator Lihat dapat membaca draf dan riwayat selama penugasan aktif.

## Konten dan autosave

- `PUT /api/forms/entities/{entity}/drafts/{id}?unit={unit}` tetap menerima kontrak draf sebelumnya, dengan `revision` asal sebagai CAS. `fields[].description` opsional hingga 1.000 karakter. Label, deskripsi, konfigurasi opsi, dan pengurutan mempertahankan ID. Perubahan jenis memakai ID baru. Penyusun meminta penyesuaian kondisi yang merujuk pertanyaan sebelum jenisnya diganti.
- `metadata.theme` opsional dengan `palette` (`LAVENDER/MINT/PEACH`), `font` (`SANS/SERIF`), dan `header` (`PLAIN/BANNER`). Token yang sama dipakai di pratinjau. Klien lama yang menghilangkan tema mempertahankan tema tersimpan. Untuk kembali ke tampilan awal, gunakan token `LAVENDER/SANS/PLAIN`.
- Autosave aktif secara default setelah jeda perubahan 1,5 detik. Maksimal satu mutasi draf berjalan. Respons simpan memperbarui revisi dan salinan kanonis server, sedangkan penyusun mempertahankan teks dan posisi kursor. Perubahan saat permintaan berjalan dikirim dengan revisi baru setelah respons diterima. Gangguan jaringan dan HTTP 5xx dicoba ulang sekali dengan payload dan revisi yang sama. Jika CAS menghasilkan 409, autosave berhenti sampai pengguna memilih pemulihan konflik. File unduhan berisi edit lokal dan revisi asal.
- Undo/redo menyimpan paling banyak 60 langkah dokumen di memori tab. Pengetikan berurutan pada kontrol yang sama dikelompokkan. Undo/redo mengubah draf kerja dan mengikuti siklus autosave biasa. Pilihan simpan otomatis/manual tersimpan selama sesi tab. Isi draf lokal hanya disimpan di memori dan dapat diunduh oleh pengguna.
- Tab Pertanyaan, Respons, dan Pengaturan mempertahankan konteks entitas, unit, dan formulir pada hash. Tab Respons menyatakan integrasi penerimaan belum terhubung. Navbar Terbitkan membuka pengaturan publikasi R1.2. Favorit dan lokasi pribadi memakai kontrak R2.2.

## Riwayat dan pemulihan

Gunakan awalan `/api/forms/entities/{entity}/drafts/{id}` dengan `?unit={unit}`.

| Operasi | Hasil |
| --- | --- |
| GET `/revisions` | Daftar snapshot berurutan terbaru, maksimal 20 item. Kursor `before` menerapkan batas eksklusif. Item berisi `revision`, `title`, `saved_at`, serta `restored_from` jika relevan. |
| GET `/revisions/{revision}` | Snapshot yang sudah ada untuk pembacaan/pratinjau. |
| POST `/revisions/{source}/restore` | Menggunakan badan JSON `{"revision": N}` dengan revisi draf aktif sebagai CAS. Revisi sumber lama melahirkan draf revisi baru. Snapshot sumber, ACL, organisasi, versi terbit dan command aktivasi terdahulu tetap tersimpan. Draf yang diarsipkan tidak dapat dipulihkan. |
| GET `/organization` | Mengembalikan `folder_id`, `folder_name`, dan `favorite` khusus akun sesi setelah akses draf diperiksa. |

Restore mengikuti urutan kunci draf → workflow. Opsi berasal dari snapshot yang diminta dan dikompilasi ulang berdasarkan struktur saat ini. Server menulis konten, token revisi, dan snapshot yang mencatat aktor/sumber dalam transaksi yang sama. Migrasi 010 menambah dua kolom opsional pada riwayat. Versi lama tidak memerlukan penulisan ulang. Hak versi dan publikasi mengikuti [kontrak R1.2](form-publication-r12.md).

[Bukti R3.1](../docs/pengembangan/BUKTI-R3.1.md)
