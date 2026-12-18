# Pengelolaan akses kolaborator dan penilai R1.3

Pemilik dibuktikan melalui sesi IAM, kapabilitas `form:create` pada lingkup permintaan, dan kesesuaian `created_by` pada formulir. Form Schema menegakkan entitas/unit yang tepat lewat RLS. Pemeriksaan peran, grant, dan sesi berjalan pada setiap permintaan, termasuk saat sesi masih aktif setelah pencabutan. [Dasar izin R1.1](form-access-r11.md) · [Publikasi oleh pemilik R1.2](form-publication-r12.md)

| Tindakan | Pemilik | Lihat | Edit | Penilai saja |
| --- | --- | --- | --- | --- |
| Baca draf, revisi, versi, dan diff | Ya | Ya | Ya | Tidak |
| Simpan draf | Ya | Tidak | Ya | Tidak |
| Duplikasi, kelola akses, dan publikasi | Ya | Tidak | Tidak | Tidak |
| Baca penugasan Penilai sendiri | — | Jika ditugaskan juga | Jika ditugaskan juga | Ya |

Grant Penilai hanya memberikan relasi untuk otorisasi kuis R5. Akses respons, ekspor, rubrik, kunci, dan penulisan nilai mengikuti kebijakan tindakan pada fase pemilik fitur masing-masing. Penugasan IAM yang hanya berupa responden tidak memenuhi syarat untuk grant ini.

## Daftar formulir organisasi

`GET /api/forms/entities/{entity}/organization-forms?unit={unit}&q={judul}&status={status}&after={kursor}` memakai izin `form:oversight:list`. Administrator Sistem, Pengelola Entitas, dan Manajer Unit memperoleh izin sesuai lingkup penugasan IAM. Lingkup entitas hanya tersedia bagi penugasan tingkat entitas yang berizin. Pada unit aktif, IAM menetapkan unit dan turunannya untuk peran bawaan yang berwenang. Peran kustom mencakup unit aktif terpilih yang lolos pemeriksaan IAM. Penelusuran cabang yang sama digunakan oleh [analitik organisasi](iam-http.md#analitik-organisasi) dengan izin analitiknya sendiri.

Respons `items` memuat `id`, `unit_id`, judul, status efektif dan waktu pembaruan. Daftar memakai 20 baris dan `next_cursor` yang terikat pada akun, lingkup serta filter. Proyeksi basis data memakai peran baca khusus dengan izin kolom terbatas. Pembacaan dan penyuntingan objek, versi, kunci kuis, serta respons mengikuti kontrol akses per formulir.

Parameter opsional `filter_unit` menerima ID unit sebagai akar cabang. IAM menghitung irisan cabang terpilih dan cakupan pengawasan yang telah diotorisasi. Form Schema menerapkan hasilnya sebelum paginasi serta mengikat kursor pada filter tersebut. `filter_unit=__entity__` memilih formulir tingkat entitas bagi pemegang izin entitas. Parameter `unit` tetap menentukan lingkup otorisasi permintaan.

`GET /api/forms/entities/{entity}/organization-forms/{draft}?unit={unit}` memerlukan izin daftar dan `form:oversight:preview`. Administrator Sistem, Pemilik Entitas, dan Manajer Unit memperoleh kedua izin tersebut sesuai penugasan. Peran kustom memilih izin pratinjau secara eksplisit. IAM menetapkan cabang dengan aturan yang sama seperti daftar. Permintaan ditolak 403 jika lingkup atau izin ditolak, dan 404 jika formulir berada di luar unit yang diizinkan.

Pratinjau baca-saja memakai `no-store` dan mengembalikan ID, judul, serta pertanyaan dengan label, deskripsi, jenis, tanda wajib dan label pilihan. Izin membuka penyusun, mengubah atau menerbitkan formulir, serta mengakses kunci kuis, lampiran privat dan jawaban tetap mengikuti kontrak tindakan masing-masing.

Pada halaman **Formulir organisasi**, pemegang izin tingkat entitas melihat seluruh unit aktif dalam entitas yang dipilih dan dapat membatasi tampilan ke cabang unit aktif. Administrator dengan Akses Sistem dapat mengganti entitas sesuai cakupan IAM. Penugasan Administrator Sistem yang terikat entitas tetap terbatas pada entitas tersebut.

Beranda memakai `GET /api/forms/entities/{entity}/collection/branch-summary?unit={unit}` untuk menghitung `visible`, `owned`, `shared` dan `published` dari seluruh unit yang dikembalikan IAM. `includes_descendants` menandai cakupan yang mencakup unit turunan dari unit pilihan. Endpoint memerlukan `form:create` dan `form:oversight:list`, lalu menghitung hanya formulir milik atau yang dibagikan kepada akun sesi. Pengguna yang ditolak karena cakupan memakai ringkasan dari koleksi unit tepat. Daftar yang dapat disunting memakai `POST /collection` dengan lingkup unit tepat.

R3.4 menyediakan konfigurasi kuis privat khusus pemilik. Grant Edit dan Penilai tetap memakai batas tindakan tersebut. [Kontrak pengaturan kuis](form-quiz-r34.md)

## HTTP privat

Gunakan cookie sesi IAM dan awalan `/api/forms/entities/{entity}/drafts/{id}` dengan `?unit={unit}`. Respons memakai `no-store` dan `noindex`. PUT serta POST memakai JSON dan pemeriksaan `Origin` Form Schema.

| Metode dan akhiran | Hasil |
| --- | --- |
| GET `/access` | Daftar grant pemilik berisi `id`, `access_role`, `grader`, `revision`, `eligible`, dan `email` jika masih layak di IAM. Halaman sampai 20 item dengan kursor `after` dan `next_cursor`. Grant yang tidak efektif akibat IAM tetap dapat dicabut. |
| POST `/access/candidates` | Cari potongan email literal lewat `q` pada badan JSON, tanpa membedakan huruf besar/kecil, 3–100 karakter. `after` opsional memperhalaman hasil. Hanya akun internal aktif yang memiliki penugasan pada unit tersebut atau entitas induknya. Lingkup tanpa unit hanya menerima penugasan tingkat entitas. Mengembalikan `id`, `email` dan kursor. Akun pemilik dikecualikan. |
| GET `/access/{subject}` | Keadaan dan revisi grant untuk seorang kandidat yang layak, termasuk akun yang belum diberi grant atau pernah dicabut. |
| PUT `/access/{subject}` | Simpan keadaan yang diinginkan melalui `access_role` (`NONE`, `VIEW`, `EDIT`), `grader` (boolean), dan `revision` (nonnegatif). Respons berisi ID, kedua pilihan, dan revisi hasil. |
| GET `/grading-access` | `200 {"assigned":true}` untuk penugasan Penilai milik aktor sesi pada objek dan lingkup tersebut. Relasi yang tidak ditemukan menghasilkan 404. Isi formulir, grant orang lain, dan data kuis tidak ikut dikirim. |

Pencarian menempatkan kata kunci email dalam badan agar alamat tidak tercatat dalam URL gateway. Daftar menggunakan kursor akun. Jalur privat menghasilkan 401 untuk sesi tidak sah, 403 untuk lingkup atau Origin yang ditolak, dan 404 untuk objek/grant yang tidak terlihat. PUT menolak bentuk input invalid dengan 400/415, role atau target yang tidak layak dengan 422, dan perubahan dari revisi lama dengan 409.

## Konsistensi dan kompatibilitas

- ACL `VIEW`/`EDIT` lama tetap di `form_schema.draft_acl`. Penilai disimpan di `form_schema.grader_assignments` dengan lingkup tersendiri. Duplikasi formulir tidak menyalin grant.
- Tanpa riwayat mutasi, revisi grant bernilai 0. Perubahan berjalan dengan kunci draf dan pencocokan revisi. Pengulangan dengan keadaan yang sudah tercapai mengembalikan keadaan saat ini tanpa audit ganda. Perubahan dari revisi usang mendapat 409 jika keadaan yang diminta berbeda.
- Perubahan grant dan jurnal `form_schema.access_events` commit bersama. Jurnal merekam formulir, target, aktor, revisi, lingkup, waktu, dan nilai sebelum/sesudah untuk kedua jenis akses. Runtime dapat menambah catatan dan pemilik dapat membaca dalam scope SQL yang sesuai. Runtime tidak dapat menyunting jurnal.
- Form Schema memeriksa kandidat lewat direktori internal IAM setelah memeriksa pemilik. Form Schema tidak membaca atau menulis tabel IAM. Email akun yang kehilangan kelayakan tidak lagi dikirim ke panel. Pemilik masih dapat mencabut grant yang sudah tersimpan, termasuk pada formulir yang diarsipkan.
- R5 memeriksa relasi Penilai pada setiap operasi menggunakan identitas sesi, entitas/unit dan ID formulir yang terkait dengan attempt. R5 juga harus memeriksa akses attempt dan tindakan penilaian. Otorisasi pemilik R5 tetap dibuktikan secara terpisah.

[Bukti R1.3](../docs/pengembangan/BUKTI-R1.3.md)
