# Beranda akun dan koleksi formulir R2.1

Koleksi dan ringkasan dibaca dari Form Schema untuk satu entitas dan unit yang dipilih. IAM memeriksa sesi dan `form:create`. RLS membatasi baris ke pemilik dan kolaborator Lihat/Edit yang masih mempunyai akses. Penugasan Penilai mengikuti [kontrak R1.3](form-access-r13.md). Penghitungan dan halaman memakai potongan data yang sama dalam satu statement SQL.

## HTTP privat

Gunakan cookie sesi IAM dan awalan `/api/forms/entities/{entity}/collection?unit={unit}`. Respons mengirim `no-store` dan `noindex`. POST dan PUT memeriksa `Origin` dan mengharuskan JSON.

| Operasi | Perilaku |
| --- | --- |
| POST `/collection` | Badan JSON memuat `q` untuk judul, kode formulir, atau kode dokumen, dengan pencocokan potongan literal hingga 200 karakter. `access` menerima `ALL`, `OWNED`, atau `SHARED`. `status` menerima `ALL`, `DRAFT`, `PUBLISHED`, `CLOSED`, `ARCHIVED`, atau `PENDING`. `updated` menerima `ALL`, `WEEK` (7 hari), atau `MONTH` (30 hari). `sort` menerima `RECENT`, `TITLE`, atau `OLDEST`. |
| GET `/collection/preference` | Mengembalikan `view` milik akun sesi, dengan default `CARD` saat belum ada preferensi. |
| PUT `/collection/preference` | Simpan `view` sebagai `CARD`, `LIST`, atau `TABLE`. Preferensi berlaku untuk akun itu di seluruh ruang kerja dan dimuat lagi setelah login. |

Filter yang kosong menggunakan `ALL` dan pengurutan default `RECENT`. Ganti halaman dengan mengirim ulang filter dan `next_cursor` sebelumnya sebagai `after`. Server mengikat kursor ke akun, lingkup, filter, serta urutan, menggunakan ID sebagai pemutus seri. Halaman memuat maksimal 20 item. Kursor rusak atau yang tidak cocok menghasilkan 400. RLS tetap berlaku tiap permintaan sehingga pencabutan akses langsung memengaruhi hasil dan total. Urutan dapat berubah apabila judul atau waktu perubahan formulir diperbarui di antara permintaan.

Hasil berisi `summary` dengan `visible`, `owned`, `shared`, dan `published` untuk ruang kerja sebelum filter pencarian. `filtered_total` adalah jumlah baris yang memenuhi filter. Item berisi `id`, `title`, `code`, `kind`, `status`, `pending`, `access_role`, dan `updated_at`. Tanggal mengambil perubahan terbaru antara draf dan workflow, ditampilkan dalam WIB oleh klien. Status mengambil keadaan efektif. Filter `PENDING` memilih formulir yang transisinya masih tertunda. Status respons saat ini `responses_status: "UNAVAILABLE"`.

Pencarian dikirim lewat badan POST agar nilai pencarian tidak dicantumkan dalam URL gateway. Ringkasan mengembalikan metadata yang dibutuhkan oleh koleksi dan statistik formulir. Rute lama untuk membuat, membaca dan mengubah draf tetap digunakan oleh penyusun. Kartu Buat Formulir Baru menyimpan formulir privat dengan ID dan kode yang dibuat server, lalu membuka penyusun.

Migrasi 008 menambah tabel preferensi Form Schema dengan RLS per akun. Jenis default `FORM`. R2.2 memperluas koleksi dengan kategori template, folder dan favorit. Mode kuis yang dapat dinilai mengikuti fase penyusun dan penilaian. Statistik respons bergantung pada sumber penerimaan dan analitik. [Kontrak R2.2](form-templates-r22.md) · [Bukti R2.1](../docs/pengembangan/BUKTI-R2.1.md)
