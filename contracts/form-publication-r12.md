# Publikasi mandiri oleh pemilik formulir R1.2

Form Schema memeriksa sesi dan `form:create` yang diberikan IAM pada entitas/unit aktif. Pembacaan workflow dan mutasinya juga memerlukan `created_by` yang sama dengan aktor sesi. Izin administratif dan ACL `VIEW`/`EDIT` mengikuti [matriks R1.1](form-access-r11.md). Riwayat versi dan perbandingan dapat dibaca pemilik serta kolaborator yang memiliki ACL dan penugasan aktif pada lingkup tersebut.

## HTTP dan transisi

Awalan objek `/api/forms/entities/{entity}/drafts/{id}` menerima `?unit={unit}` dan cookie IAM. Endpoint privat memakai `no-store` dan `noindex`. Sesi tidak sah menghasilkan 401, lingkup atau kapabilitas ditolak menghasilkan 403, dan objek yang tidak dapat diakses menghasilkan 404.

| Rute | Hasil |
| --- | --- |
| GET `/workflow` | Revisi workflow, status/versi yang diminta dan efektif, urutan, `pending`, ringkasan pengiriman, dan `owner_confirmation_required` untuk perintah historis yang ditahan. Field review lama tetap dapat dibaca sebagai riwayat. `can_approve` bernilai `false`. |
| POST `/workflow/configure` | Pemilik menyimpan `settings` untuk publikasi berikutnya. Versi yang sudah dibuat tetap memakai pengaturan pada snapshot-nya. |
| POST `/workflow/publish` | Membuat snapshot immutable dari draf tersimpan dan meminta status `PUBLISHED`. Jadwal belum boleh berakhir. Perintah terverifikasi yang sedang tertunda harus selesai atau didahului lewat tindakan yang sah. |
| POST `/workflow/close` | Meminta `CLOSED` dari status `PUBLISHED`. Bisa mendahului perintah terbit yang masih tertunda. |
| POST `/workflow/reopen` | Meminta `PUBLISHED` dari `CLOSED` efektif, memakai snapshot versi tersebut selama jadwalnya masih berlaku. |
| POST `/workflow/archive` | Meminta `ARCHIVED` dan mendahului perintah tertunda. Arsip mengakhiri penyuntingan, dengan riwayat tetap tersedia. |
| POST `/workflow/request-review`, `/workflow/approve`, `/workflow/return` | 410 untuk permintaan dengan struktur valid dari pemilik. Pemeriksaan lingkup dan objek tetap berlaku. |
| GET `/versions`, `/versions/{number}`, `/compare?from={n}&to={m}` | Riwayat maksimal 20 versi per halaman, snapshot tetap, serta diff metadata, field, opsi, aturan, urutan, dan pengaturan. Kursor `before` diteruskan seperti pada kontrak sebelumnya. |

Mutasi mengirim `revision` workflow, `draft_revision`, `request_id` UUID, dan `reason` opsional. Revisi usang atau konflik keadaan menghasilkan 409. ID permintaan yang sama dengan aktor dan payload identik mengembalikan respons tersimpan setelah izin terkini diperiksa. Pemakaian ulang ID untuk payload berbeda menghasilkan 409. Browser menyimpan perubahan lokal saat terjadi konflik dan memakai kembali ID permintaan yang sama saat mencoba ulang setelah ketidakpastian jaringan.

`settings` menerima mode `PUBLIC`, `TOKEN`, atau `SSO`, zona IANA, waktu opsional RFC 3339, kuota opsional 1–1.000.000.000, dan `sso_provider` opsional pada mode `SSO`. Awal harus lebih dulu dari akhir. `indexable` default `false` dan hanya dapat dinyalakan pada mode `PUBLIC`. Mode, kuota, dan indeks tersimpan di snapshot untuk integrasi penerimaan R4.1a. `review_required: false` diterima bersama `settings` untuk pemanggil lama. Permintaan mengaktifkan kembali persetujuan menghasilkan 422.

## Snapshot, antrean, dan audit

Transaksi publikasi menyimpan versi, status yang diminta, audit aktor, dan command dengan urutan monoton. Snapshot dan audit historis tetap tersedia. Status efektif berubah setelah ACK teknis yang sah. Server menolak ACK jika lease kedaluwarsa, command sudah didahului, atau identitasnya berbeda. [Kontrak ACK dan retry](form-activation.md)

Migrasi 006 menandai command `PENDING` lama sebagai terotorisasi hanya jika catatan audit membuktikan tindakan pemilik dengan lingkup, korelasi, aksi, dan urutan yang sesuai. Command yang tidak terbukti tetap tercatat dan lease-nya dibatalkan. UI menjelaskan bahwa diperlukan tindakan pemilik. Pemilik memilih tindakan baru berdasarkan status efektif, dan command baru menandai command lama `SUPERSEDED`. Tutup atau arsip memakai versi efektif saat menggantikan command yang ditahan.

Penulis lama yang tidak mengisi `owner_authorized` menghasilkan nilai `false`. Pengiriman dan ACK memeriksa penanda tersebut. Pembuktian R1.2 menggunakan consumer sintetis pada entitas fixture. Jalur penerimaan aktual, token, SSO responden, dan pengindeksan menunggu integrasi fase berikutnya. [Bukti lokal R1.2](../docs/pengembangan/BUKTI-R1.2.md)
