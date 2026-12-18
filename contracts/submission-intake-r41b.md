# Kontrak penerimaan jawaban R4.1b

Bagian batas kemampuan di bawah mencatat irisan awal R4.1b. Kontrak jalur lampiran/tanda tangan aktif tercatat pada [R4.2](form-assets-r42.md).

Status: diimplementasikan dan diuji lokal pada 16 November 2026. Pemilik operasi tulis: Submission Engine. Rujukan: [aktivasi R4.1a](form-activation-r41a.md), [kategori R3.2](schema/r32.md), [layout R3.3](form-layout-r33.md), dan [bukti R4.1b](../docs/pengembangan/BUKTI-R4.1b.md).

## Akses dan snapshot

Halaman `/f/{form_id}` dibuka tanpa sesi IAM. Jalur awal ini hanya menerima formulir dengan versi efektif `PUBLISHED` dan mode `PUBLIC`. Kepemilikan, hak publikasi mandiri, dan ACK teknis tetap mengikuti R1/R4.1a. Mengetahui ID formulir privat tidak memberikan akses. TOKEN/SSO belum tersedia pada jalur ini; formulirnya mendapat 404 saat dimuat. Tidak ada direktori formulir publik.

`GET /api/respond/forms/{form_id}` menghasilkan `form_id`, `version`, `version_hash`, `ticket`, `ticket_expires_at`, `form`, dan `capabilities`. Form memuat judul, deskripsi, field, JSON Schema 2020-12, layout dan mode peserta. Snapshot bersumber dari consumer yang telah commit; draf tidak dibaca. Metadata internal, penugasan IAM, skor opsi, kunci, rubrik dan konfigurasi grading tidak diekspor. Kapabilitas uploads/signature/grading bernilai false.

Tiket adalah bearer terenkripsi AES-256-GCM dengan nonce acak dan associated data `td.intake.v1`. Isinya mengikat ID sesi, formulir, versi/hash, entitas, unit, dan kedaluwarsa 24 jam. Secret khusus intake dibuat sekali oleh setup, hanya dipasang pada Submission. Kunci aktivasi tidak dipakai sebagai kunci intake. Tiket tidak masuk URL, log, cookie atau localStorage. TLS/HTTPS di luar stack loopback mengikuti R8; tiket pengembangan ini bukan identitas responden dan bukan token undangan R4.3.

Bootstrap memakai fungsi `submission.public_scope(uuid)` berizin EXECUTE khusus runtime. Fungsi SECURITY DEFINER, search_path tetap, hanya mengembalikan scope untuk mode PUBLIC; tidak mengembalikan snapshot atau grading. Semua pembacaan/penulisan berikutnya memakai FORCE RLS dan scope hasil fungsi atau tiket terautentikasi. Body/query responden tidak boleh menetapkan scope.

## Pengiriman dan hasil

`POST /api/respond/forms/{form_id}/responses` menerima JSON berikut; nilai contoh bukan tiket yang dapat digunakan:

```json
{
  "ticket": "opaque-encrypted-ticket",
  "request_id": "10000000-0000-4000-8000-000000000001",
  "version": 1,
  "version_hash": "64-lowercase-hex-characters",
  "answers": { "stable-field-id": "0012345678901234" }
}
```

UUID URL/request harus kanonis lowercase. Properti body yang tidak dikenal ditolak. Angka dibaca dengan `UseNumber`; teks seperti NIK tetap string dan mempertahankan nol depan. Batas body 256 KiB, timeout transaksi 4 detik, rate gateway 8 request/detik/IP dengan burst 24. POST harus membawa Origin aplikasi yang tepat; browser menggunakan `credentials: omit`. Ini pembatasan permintaan browser, bukan autentikasi peserta atau perlindungan bot lengkap.

Respons awal HTTP 201, replay sah HTTP 200. Keduanya mengembalikan objek `receipt` yang sama: `id`, `form_id`, `version`, `received_at` dan `retry_until`. Waktu berasal dari server UTC; UI menampilkan WIB dan menyediakan unduhan JSON. ID receipt tidak memberikan hak membaca jawaban. Tidak ada endpoint daftar/baca jawaban publik. Verifikasi identitas dan akses receipt lintas sesi/perangkat mengikuti R4.3.

| HTTP / kode | Makna |
| --- | --- |
| 400 INVALID_REQUEST | Bentuk JSON, request_id atau properti tidak sesuai kontrak. |
| 403 INVALID_TICKET / ORIGIN | Tiket diubah, berasal dari formulir lain, atau Origin tidak sah. |
| 404 NOT_FOUND | Tidak tersedia pada scope atau jalur publik. |
| 403 NOT_STARTED / ACCESS_MODE_UNAVAILABLE | Belum jadwalnya atau mode akses tidak terintegrasi. |
| 409 VERSION_CHANGED | Versi/hash tiket, body dan gerbang tidak sama. Tidak menyimpan respons baru. |
| 409 IDEMPOTENCY_CONFLICT | Request ID sudah dipakai untuk tiket/payload berbeda. |
| 409 QUOTA_FULL | Kuota formulir telah habis. |
| 410 CLOSED / ENDED | Formulir ditutup/diarsipkan atau jadwal berakhir. |
| 410 TICKET_EXPIRED / RETRY_EXPIRED | Tiket pengiriman baru / masa pengambilan ulang receipt berakhir. |
| 422 VALIDATION / ASSET_UNAVAILABLE | Jawaban tidak memenuhi kontrak; `fields` memakai ID stabil jika dapat ditentukan. |
| 413 / 429 | Body melewati batas / pembatasan laju gateway. |
| 503 UNAVAILABLE atau gangguan jaringan/502 gateway | Hasil belum dapat dipastikan klien. Retry memakai tiket, ID dan payload yang sama. |

## Transaksi, kuota dan idempotensi

1. Verifikasi tiket dan ikat URL ke formulir. Set scope lokal transaksi dari tiket.
2. Ambil advisory transaction lock `hashtextextended(form_id,4101)` yang juga dipakai aktivasi/tutup/buka/arsip. Bentuk ID kanonis mencegah alias kunci.
3. Cari ledger global `(form_id,request_id)` sebelum memeriksa kondisi yang berubah. Cocokkan fingerprint tiket dan hash payload; cek retry window. Replay tidak memerlukan tiket yang masih berlaku untuk submit baru, tetapi autentikasi kriptografisnya harus sah.
4. Untuk intent baru: cek masa tiket, versi/hash efektif, status, mode PUBLIC, jadwal `[starts_at,ends_at)`, kuota, JSON Schema dan profil domain v1/v2/v3. Tidak menerima jawaban dari bagian tersembunyi atau ID asing.
5. Insert respons dan ledger/receipt, tambah `accepted_count`, lalu insert `response.accepted.v1` ke outbox dalam satu transaksi. Respons HTTP sukses baru dikirim setelah commit. Kesalahan membatalkan seluruh perubahan.

Kuota adalah total jawaban yang diterima **per formulir sepanjang hidupnya**, bukan per versi. Publish versi baru, tutup/buka dan replay tidak mereset penghitung. Kuota null berarti tidak dibatasi. Konfigurasi kuota lebih rendah dari total yang sudah diterima menolak intent baru; receipt lama tetap dapat diambil ulang.

Hash payload memakai encoding JSON Go terurut atas versi, hash versi dan answers; urutan properti objek tidak berpengaruh, urutan array berpengaruh. Representasi numerik seperti `1` dan `1.0` tidak dijanjikan ekuivalen. Tiket baru adalah intent berbeda meskipun versi dan jawaban sama; mengganti tiket pada request ID lama memberi 409. UI membekukan intent saat hasil ambigu dan mencegah kiriman paralel dari klik berulang. Setelah error definitif, isian tetap di memori dan dapat diperbaiki dengan ID baru.

`contracts/form` adalah implementasi Go kanonis untuk tipe field/layout, compiler dan validator jawaban. Form Schema mempertahankan alias/wrapper kompatibel. Kedua layanan tidak mengimpor internal layanan lain. Loader skema menolak referensi eksternal. JSON Schema memeriksa bentuk; profil domain memeriksa kalender, jumlah kata, keunikan kolom, kondisi, branching dan perbandingan. Kalkulasi mengikuti fungsi aman kanonis. Nilai kalkulasi dari browser tidak dipercaya sebagai jawaban field baru.

Lampiran/signature hanya berupa konfigurasi di snapshot. Referensi aset nonkosong atau marker pratinjau ditolak, termasuk bila bentuk JSON tampak valid. Isian aset wajib menghalangi pengiriman sampai integrasi R4.2 tersedia. Renderer peserta menunjukkan batas ini secara jelas; tidak menjalankan capture pratinjau sebagai unggahan palsu. Penilaian kuis belum dieksekusi.

## Penyimpanan, partisi dan retensi

Migrasi aditif `submission/002_intake.sql` menambah penghitung gerbang, `responses`, `intake_ledger`, `response_outbox` dan routing publik. Snapshot versi tetap immutable dan FK respons mengacu versi yang dipakai. FORCE RLS berlaku pada tabel runtime baru; runtime tidak mendapat DDL, UPDATE respons/ledger, akses langsung ke tabel partisi, atau hak ke skema layanan lain.

Respons dipartisi bulanan UTC menurut `received_at` server. Migrator menyiapkan bulan sebelumnya, saat ini dan berikutnya; partisi DEFAULT menampung periode lain tanpa pemberian DDL ke runtime. Ledger tidak dipartisi, sehingga periode baru tidak membuka request ID lama. Outbox menyimpan response ID, form/version/hash dan waktu; jawaban tidak disalin ke event. Dispatcher/konsumen event mengikuti R4.4.

Parameter lokal untuk fixture: tiket submit 24 jam dan pengambilan ulang receipt 30×24 jam setelah commit. Setelah window habis, key tetap menjadi tombstone dan menghasilkan 410, tanpa respons atau slot baru. Tidak ada job yang menghapus jawaban, receipt atau ledger pada fase ini. [Laporan retensi](../scripts/report-submission-retention.ps1) hanya menghitung metadata partisi, key expired dan DEFAULT, tanpa menampilkan jawaban.

Sebelum data nyata, pemilik harus menetapkan tujuan, identitas, klasifikasi, masa simpan respons/receipt/hash, retry window, backup/restore dan prosedur penghapusan. Operator menyiapkan partisi lanjutan dan memindahkan isi DEFAULT secara terkontrol bila diperlukan; jangan menjalankan DROP/DELETE dari laporan ini. Penghapusan partisi kelak harus menjaga tombstone sepanjang masa retry yang dijanjikan. Nilai lokal di atas bukan persetujuan retensi produksi.

## Batas frontend dan keamanan

Renderer yang sama melayani pratinjau dan responden, termasuk bagian, pengacakan stabil selama tab terbuka, gambar opsi, kondisi dan navigasi keyboard. Error tidak menghapus isian. Gangguan ambigu mengunci editor isian dan menawarkan retry intent yang sama. Versi/tiket kedaluwarsa menawarkan tautan tab baru, sehingga isian lama tetap tersedia untuk ditinjau. Menutup atau memuat ulang tab belum menyimpan progres; pemulihan aman mengikuti R7.3.

API tetap `no-store` dan `X-Robots-Tag: noindex, nofollow, noarchive`. Sejak R8.1, `/f/{id}` tanpa query memuat HTML awal dan canonical dari origin yang dikonfigurasi jika versi efektif memakai PUBLIC, masih terbuka, dan `indexable: true`. Sitemap membaca kondisi efektif yang sama dan hanya mengeluarkan URL publik, maksimal 50.000 entri. Halaman indeks dan sitemap memakai `no-store` agar status dicari ulang pada setiap permintaan. Mode terbatas, URL dengan query, atau kegagalan resolver indeks memakai shell generik `noindex`/`no-store`. Tiket dan jawaban tetap di badan permintaan atau fragmen klien. Access log gateway mencatat waktu, metode, status dan durasi tanpa IP maupun jalur. [Bukti R8](../docs/pengembangan/BUKTI-R8.md)
