# Kepemilikan dan izin formulir R1.1

IAM memeriksa sesi dan penugasan aktif pada entitas serta unit permintaan. `GET /api/iam/entities/{entity}/access` dan respons internal `form-access` menyertakan `form:create` untuk akun internal yang memiliki penugasan yang sesuai. Peran analis dan verifier internal memenuhi syarat ini. Sesi tanpa penugasan yang sesuai atau dengan peran responden saja ditolak oleh Form Schema.

Form Schema memakai `created_by` yang telah tersimpan sebagai identitas pemilik. Pada pembuatan dan duplikasi, nilai itu berasal dari aktor sesi. Runtime tidak memiliki hak memperbarui pemilik. Setiap pembacaan atau perubahan draf memakai entitas dan unit yang tepat, dilanjutkan oleh pemeriksaan owner atau ACL.

| Aksi | Pemilik | ACL VIEW | ACL EDIT | Nonpemilik tanpa ACL |
| --- | --- | --- | --- | --- |
| Daftar, draf, revisi, versi, perbandingan | Ya | Ya | Ya | Tidak |
| Simpan isi draf | Ya | Tidak | Ya | Tidak |
| Duplikasi draf | Ya | Tidak | Tidak | Tidak |
| Baca workflow, atur, terbitkan, tutup, buka kembali, arsip | Ya, sesuai status dan revisi | Tidak | Tidak | Tidak |

Daftar dan detail mengembalikan `access_role` dengan nilai `OWNER`, `VIEW`, atau `EDIT`. Bentuk respons draf yang lain dipertahankan. Status 401 menandakan sesi tidak sah. Status 403 berlaku untuk lingkup IAM atau kapabilitas yang ditolak. Status 404 berlaku ketika objek tersembunyi atau ketika pengguna mencoba tindakan khusus pemilik pada draf orang lain. Penyimpanan dari revisi lama tetap mengembalikan 409.

ACL dasar tersimpan di `form_schema.draft_acl` dan berlaku selama penugasan IAM masih aktif di lingkup formulir. Duplikasi memberi identitas baru tanpa menyalin ACL sumber. Pemilik mengelola Lihat, Edit, serta penugasan Penilai secara independen melalui [kontrak R1.3](form-access-r13.md).

RLS memisahkan pembacaan, pembuatan dan penyuntingan. RLS versi, revisi serta workflow mengikuti draf yang berwenang. Jurnal dan perintah publikasi memakai akses pemilik. Saat editor menyimpan draf, transaksi hanya menaikkan token konkurensi workflow dan waktu pembaruan. Status, versi aktif dan setelan publikasi mengikuti [kontrak publikasi mandiri R1.2](form-publication-r12.md).

Kode kompatibilitas `form:schema:create`, `form:schema:update`, dan `form:publish:approve` masih dapat muncul pada respons IAM. Keputusan Form Schema memakai `form:create` untuk akses penyusun dan pemeriksaan objek untuk akses draf. Policy database mengabaikan `td.manage_all` dari binary lama.

## Kapabilitas terkait dan fase penerapan

| Kode rancangan | Batas akses | Fase |
| --- | --- | --- |
| `form:edit:shared` | Relasi EDIT per draf diperiksa saat menyimpan. Pemilik mengelolanya melalui panel Kelola akses. | R1.1, R1.3 |
| `quiz:grade:assigned` | Relasi Penilai eksplisit per formulir dapat diperiksa pada R1.3. Operasi nilai dan akses rubrik mengikuti kebijakan R5. | R1.3, R5 |
| `form:responses:read`, `form:responses:export` | Pemilik atau grant eksplisit per form dan tindakan. Analitik agregat mengikuti kebijakan dan endpoint tersendiri. | R4, R6 |

R1.1 menyediakan daftar koleksi privat dan kebijakan objek sebagai dasar KPI R2. Analitik respons dan endpoint ekspor belum tersedia pada irisan ini. [Fase pengembangan](../docs/pengembangan/FASE.md)
