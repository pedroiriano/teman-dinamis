# Kontrak pengelolaan tautan singkat

Pemilik memilih satu nama aktif per formulir publik yang telah terbit. Menu **Tautan Formulir** berada di sidebar dan Ctrl+K. Panel **Bagikan** menggunakan pengaturan yang sama. Alamat berbentuk `/s/{nama}`. Nama memakai 3–48 karakter ASCII, yaitu huruf kecil, angka dan tanda hubung tunggal di antara kelompok karakter.

API privat `GET|PUT|DELETE /api/forms/entities/{entity}/drafts/{draft}/short-link?unit={unit}` memakai IAM dan pembuktian kepemilikan objek. GET menampilkan `slug`, `revision`, `can_edit` dan `status`. PUT menerima `{slug,revision}` dan DELETE `{revision}`. Revisi awal bernilai 0. HTTP 409 membedakan `NAME_TAKEN`, `REVISION_CONFLICT` dan `LINK_NOT_PUBLIC`. Kanal gRPC yang sudah memakai mTLS menerima `LINK_GET`, `LINK_SET` dan `LINK_DISABLE` khusus pemilik.

Submission Engine memiliki registri nama global dan status alias. Pembuatan, perubahan serta penonaktifan memakai kunci yang sama dengan siklus publikasi dan penghapusan. Nama lama berhenti berfungsi ketika diganti atau dinonaktifkan. Nama itu tetap dicadangkan untuk formulir asal sehingga alamat yang pernah dibagikan tidak membuka formulir lain. Pemilik dapat memakai kembali nama yang sebelumnya dicadangkan untuk formulir tersebut.

Pengunjung `GET|HEAD /s/{nama}` menerima HTTP 302 ke `/f/{uuid}` hanya jika versi efektif berstatus terbit dan memakai akses publik. Redirect memakai target lokal dan membuang query masuk. Respons memakai `no-store` dan `noindex`. Versi tertutup, arsip, mode terbatas atau nama tidak aktif tidak meneruskan pengunjung. Formulir tujuan menerapkan jadwal, kuota, serta aturan akses. Tautan utama dan kode embed tetap memakai URL formulir yang sudah berjalan. Migrasi Submission 007 aditif dan memakai RLS pada kedua tabel.
