# ADR-0003 · Draf multi-field dan snapshot revisi

**Diterima untuk implementasi F2.2 lokal, 15 November 2026.**

F2.1 menyimpan satu pertanyaan pada kolom relasional. F2.2 memerlukan sepuluh tipe, opsi, matriks dan kondisi tanpa merusak pemanggil lama atau mengambil alih kepemilikan IAM.

Form Schema menambahkan `fields`, `metadata`, `compiled_schema` JSONB serta tabel `draft_revisions` melalui migrasi 002. Kolom F2.1 dipertahankan. Backfill tidak mengganti ID lama. API tetap menerima `field`; representasi lengkap menggunakan `fields`. Konfigurasi dan kondisi yang tidak dikenal klien legacy dipertahankan.

Setiap penyimpanan mengunci baris, membandingkan revisi, memvalidasi dan mengompilasi skema, lalu mengubah draf dan menambah snapshot pada transaksi yang sama. Runtime tidak mempunyai hak mengubah/menghapus snapshot. RLS snapshot mengikuti draf yang terbukti dapat dibaca aktor pada entitas dan unit permintaan.

Registry JSON milik layanan di-embed Go dan diimpor React. Fixture JSON termasuk skema hasil kompilasi ditempatkan bersama testdata agar tersedia pada build Docker layanan; kontrak di `contracts/schema/` menautkan lokasi kanonisnya. Konsumen memanfaatkan JSON, tanpa impor paket internal layanan lain.

Kondisi membentuk graf berarah tanpa siklus. Wajib isi mengikuti kondisi aktif; nilai tersembunyi ditolak validator dan dibuang preview. Metadata PIC tidak mengubah `created_by`. Duplikasi menghasilkan objek milik aktor pada lingkup yang sama dengan ID baru serta remapping referensi; tidak mengakses respons.

JSON Schema 2020-12 mengatur struktur dan batas yang dapat direpresentasikan secara standar. Profil domain berversi melengkapi kalender/zona, kata, whitespace, URL dan referensi berkas. Penanda profil dan fixture menjadi bagian kontrak; keberhasilan validator standar saja belum cukup untuk menerima kiriman.

Snapshot revisi draf bersifat immutable tetapi **bukan versi terbit**. Persetujuan, publikasi dan kontrak aktivasi tetap F2.3; respons serta berkas nyata tetap F3. Tidak ada perubahan target versi teknologi atau keputusan produksi pada ADR ini.
