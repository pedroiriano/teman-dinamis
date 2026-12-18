# Kontrak pencarian, lampiran dan hapus formulir kosong

## Pencarian dan tabel

`POST /api/forms/entities/{entity}/collection?unit={unit}` mempertahankan default 20 baris. `limit` menerima 10, 20, 50 atau 100. `sort` menerima tambahan `TITLE_DESC`. Kursor terikat pada pengguna, lingkup, filter, urutan dan ukuran. Pencarian global membaca koleksi serta template dengan sesi dan IAM aktif. Pilihan massal tetap terbatas pada baris halaman aktif dan memakai jalur favorit berizin per formulir. Klik kategori grafik mengirim filter `bucket` berisi `field_id`, `row_id` opsional, dan nilai JSON ke daftar respons pada versi tertentu. Kursor daftar tetap terikat pada filter tersebut.

## Lampiran publik

`POST /api/respond/forms/{id}/attachments/{field_id}` menerima tepat satu bagian multipart `file` dan header `X-Intake-Ticket`. Formulir harus efektif terbit. Permintaan memeriksa versi/hash, scope dan konfigurasi isian, ukuran, nama serta isi berkas. PDF, PNG, JPEG, DOCX dan XLSX mengikuti daftar MIME formulir. Batas efektif adalah yang lebih kecil antara aturan isian dan 25 MiB per berkas. Total lampiran sementara dibatasi 100 MiB per sesi dan 512 MiB per formulir. Preview editor memakai berkas lokal selama tab aktif.

Submission menahan byte pada area karantina request hingga ClamAV mengembalikan `stream: OK`. Berkas tertolak atau kegagalan pemindai tidak disimpan. ClamAV 1.4.6 memakai image resmi dengan digest terpin di Compose, jaringan khusus tanpa port yang dipublikasikan, serta volume signature untuk pembaruan FreshClam. [Dokumentasi protokol ClamAV](https://docs.clamav.net/manual/Usage/ClamdProtocol.html)

Unggah yang berhasil mengembalikan `{id,name,mime,size}`. Berkas yang belum terikat dapat dilepas menggunakan `DELETE /api/respond/forms/{id}/attachments/{asset_id}` bersama tiket asal. Penerimaan respons mengikat referensi sekali pakai ke ledger dalam transaksi yang sama. ID, nama, MIME, ukuran, isian, tiket, formulir, versi dan kedaluwarsa wajib cocok. Lampiran sementara kedaluwarsa bersama tiket dan dibersihkan berkala. File yang sudah terikat diunduh melalui Form Schema pada `GET .../drafts/{draft}/responses/assets/{asset}?unit={unit}` khusus pemilik. Form Schema mengirim `Content-Disposition: attachment`. Unduhan memakai gRPC mTLS dan mensyaratkan respons induk masih ada.

## Hapus formulir tanpa jawaban

`DELETE /api/forms/entities/{entity}/drafts/{draft}?unit={unit}` menerima JSON `{revision}` dan sesi pemilik. Server mengambil kunci draf serta memeriksa revisi. Submission menggunakan kunci transaksi yang sama dengan intake dan aktivasi. Gerbang hanya dapat dihapus bila penghitung masih nol dan ledger serta respons kosong. Kondisi itu ada pada perintah dan kebijakan database restriktif. Terbit, ditutup, atau diarsipkan tetap dapat dihapus jika belum pernah menerima jawaban. Balapan memberi satu pemenang dan tidak menghilangkan respons yang berhasil disimpan.

Submission menyimpan penanda minimal dan menghapus gerbang/versi kosong sebelum Form Schema menghapus draf, versi, revisi dan ACL miliknya. Permintaan lama tertolak. Bila keduanya terpisah oleh gangguan sesudah commit Submission, ulangi penghapusan dari koleksi untuk menuntaskan pembersihan draf. Formulir dengan respons mendapatkan HTTP 409. Template yang pernah disalin tetap mandiri. Migrasi Form 014 dan Submission 004–006 bersifat aditif.
