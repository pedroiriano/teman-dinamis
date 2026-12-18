# Bukti penyesuaian kontrol ruang kerja Teman Dinamis

**16 November 2026. Diterapkan dan diverifikasi pada stack lokal `teman-dinamis`.** [Kartu kerja](KARTU-KONTROL-RUANG-KERJA.md) · [Kontrak](../../contracts/workspace-interactions.md)

- **Pencarian dan tabel.** Ctrl+K membuka pencarian halaman, formulir dan template sesuai lingkup aktif. Koleksi, galeri dan pencarian respons bereaksi saat mengetik. Mode Tabel menyediakan filter, pengurutan, ukuran halaman 10/20/50/100, hitungan hasil, pagination server serta seleksi untuk favorit massal. Layar kecil menggulir tabel di dalam komponennya.
- **Kontrol bersama.** Scrollbar tipis mengikuti token tema. Accordion eksklusif dalam satu kelompok. Menu menutup saat klik/fokus di luar atau Escape. Dialog mengaburkan dan mengunci halaman, menutup dari backdrop dan memulihkan fokus. Grafik menampilkan tooltip dan klik/Enter membuka jawaban individual yang cocok. Combo dengan lebih dari lima pilihan dapat dicari dan mendukung keyboard serta pilihan jamak.
- **Lampiran.** Dropzone menerima seret dan lepas atau pilihan berkas, menampilkan limit, progres dan hasil pemindaian. Berkas bersih bisa diikat ke respons sesuai tiket yang sama. Pemilik dapat mengunduh lampiran yang telah terikat. Kapasitas efektif 25 MiB per berkas atau batas isian yang lebih kecil. R4.2 berlanjut untuk tanda tangan dan aset editor.
- **Hapus formulir.** Pemilik mengetik `HAPUS` untuk menegaskan penghapusan dari menu formulir. Draf dan versi yang pernah terbit dapat dihapus jika belum pernah menerima jawaban. Balapan penghapusan dan pengiriman dilindungi kunci bersama serta pemeriksaan ledger/riwayat di database.

| Verifikasi | Hasil aktual |
| --- | --- |
| `scripts/compose.ps1 build gateway form-schema-service submission-engine-service` | PASS pada build akhir. Go Form dan Submission, uji jawaban pemindai bersih/deteksi/gagal/terputus, Vite dan `nginx -t`. |
| `node scripts/smoke-interactions.cjs` | Pemeriksaan API PASS pada build akhir. Cakupan mencakup revisi, penolakan kolaborator dan lintas unit, hapus draf/versi kosong, perlindungan formulir berespons, balapan, tiket, MIME, binding sekali pakai, unduh privat, filter kategori dan pagination. |
| `node scripts/smoke-interactions.cjs --ui-only` | PASS pada build akhir. Edge desktop 1440×1000 dan ponsel 390×844. Ctrl+K dan pembukaan halaman/konten, pemilihan template, tabel dan favorit massal, konfirmasi hapus, accordion/dropdown/modal, tooltip dan detail grafik, combo keyboard dan unggah seret-lepas hingga tanda terima. |
| Stack dan cleanup | PASS. Form schema 14, Submission schema 6, ClamAV 1.4.6 sehat. Layanan inti serta publisher sehat. Fixture dan lampiran pengujian dibersihkan. Sidik secret dan baris Super Admin sesuai baseline. Penanda hapus dari akun aktif dipertahankan. |

Uji balapan awal menemukan policy lama yang menggabungkan izin hapus dengan OR. Migrasi 006 menambahkan kondisi restriktif dan SQL penghapusan mengulang syarat tanpa respons. Skenario kemudian lulus dengan dua hasil yang sah: submit berhasil dan hapus ditolak, atau penghapusan menang dan tiket lama ditolak. Browser diuji dengan data sintetis. Bukti visual ada pada `.local/evidence/interactions`. Status CI/UAT produksi belum dinilai.

## Perbaikan posisi pop-up dan toolbar penyusun

Menu Opsi lain pada build sebelumnya terbukti melewati tepi kanan pada 1280×720. Menu penyusun, pertanyaan, akun, tabel, combo dan tooltip kini memakai perhitungan posisi bersama. Panel berpindah ke atas jika ruang di bawah tidak cukup, bergeser mendatar ke dalam viewport, dan dapat digulir jika tingginya melebihi ruang sekitar pemicu. Perhitungan mengikuti perubahan ukuran serta gulir. Escape tetap menutup menu dan mengembalikan fokus.

Toolbar aksi memakai satu baris. Urungkan hingga Opsi lain tampil sebagai ikon dengan tooltip saat hover atau fokus. Simpan perubahan dan Terbitkan tetap berlabel. Pada ponsel, area ikon dapat digeser mendatar saat ruang tidak cukup dan tombol utama tetap terlihat.

- PASS `scripts/compose.ps1 build gateway` untuk Vite dan `nginx -t`. Gateway saja yang dibuat ulang.
- PASS `node scripts/smoke-popup-toolbar.cjs` di Edge 1280×720 dan 390×844. Terbukti satu baris, tooltip, perpindahan ke atas, panel di dalam viewport, serta navigasi Tab/Escape dan pemulihan fokus. Menu akun, opsi pertanyaan, menu tabel ponsel dan combo diuji dengan data sintetis.
- Tangkapan layar fixture ada pada `.local/evidence/popup-toolbar`.

## Toolbar vertikal penyusun

Pada desktop, tujuh aksi tersusun dalam dua kolom. Posisi sticky mengikuti tinggi toolbar horizontal yang terukur. Pada ponsel, aksi tetap berada di bilah bawah dengan satu baris pada lebar 390 px dan dua baris pada 320 px.

- PASS `scripts/compose.ps1 build gateway` dan `scripts/compose.ps1 up -d --no-deps --wait gateway`.
- PASS `node scripts/smoke-popup-toolbar.cjs --rail-only` di Edge pada 1280×540, 390×844 dan 320×700. Setelah halaman digulir, ketujuh ikon berada di dalam layar, di bawah toolbar horizontal, dan dapat dijangkau pointer. Uji menggunakan fixture sintetis yang dibersihkan setelah selesai.

## Tab dan aksi dalam toolbar penyusun

Saat ruang cukup, Pertanyaan, Respons, dan Pengaturan berada di kiri pada baris yang sama dengan ikon aksi. Ketika kedua kelompok harus berpindah baris, ketiga tab berada dalam satu baris di bawah aksi. Ikon dapat digeser mendatar, dan Simpan serta Terbitkan tetap terlihat.

- PASS build dan health check gateway lokal.
- PASS `node scripts/smoke-popup-toolbar.cjs` di Edge pada 1280×720, 400×504, dan 320×700. Posisi tab dan aksi, urutan fokus dari aksi ke tab pada ponsel, navigasi keyboard antartab, dan menu Opsi lain diperiksa.
