# UX1 Penyempurnaan beranda dan penyusun formulir

16 November 2026. Prioritas Owner: fokus pada pengalaman pembuatan formulir yang familier seperti Google Forms, lebih menarik, dan mudah dipahami. **Implementasi UI/UX beranda dan penyusun telah diterapkan lokal.** Identitas tetap Teman Dinamis dengan Bright Botanical Pastel. Ini peningkatan antarmuka dan alur, bukan klaim seluruh fitur Google Forms sudah setara atau UAT pengguna telah selesai.

## Perilaku yang berubah

- Beranda mempunyai pengantar singkat, ringkasan berizin dari server, kartu buat formulir, serta pintasan Survei/Pendaftaran/Daftar Hadir/Kuis yang benar-benar membuka galeri terfilter. Statistik respons yang belum tersedia tetap dinyatakan belum tersedia.
- Koleksi memakai ilustrasi dokumen generik berdasarkan jenis formulir, kartu metadata yang lebih jelas, tombol Kartu/Daftar/Tabel berikon, filter cepat dan pengaturan filter/urut yang dapat dibuka. Ilustrasi bukan thumbnail isi formulir dan tidak mengambil data jawaban. Pagination serta preferensi tetap melalui server.
- Penyusun memakai navbar yang tetap terlihat saat menggulir, status penyimpanan aktual, tab terpusat, kartu judul/deskripsi, kartu pertanyaan, kontrol wajib isi dan toolbar mengambang. Toolbar ponsel memperlihatkan beberapa alat sekaligus dan dapat digeser.
- Panduan empat langkah langsung mengarahkan ke judul, pertanyaan, pratinjau dan publikasi pemilik. Dialog Panduan menjelaskan 13 kategori dengan contoh penggunaan dan membedakan simpan draf dari terbit. Panduan langkah ditampilkan bagi penyunting formulir yang belum diarsipkan.
- Label dan deskripsi pertanyaan dapat disunting langsung. Pilihan jawaban dibuka ketika pengguna mulai menyunting kartu; opsi seluruh formulir tidak dipaksa dirender saat awal. Pengaturan gambar, aturan dan contoh isian dirangkum dalam kontrol tambahan yang dapat dibuka.
- Pratinjau menerima fokus saat dibuka. Tema tetap mengikuti token palet yang dipilih. Tab Respons menerangkan bahwa penerimaan publik sudah tersedia, sementara daftar/analitik/ekspor jawaban belum tersedia; tidak menampilkan angka palsu.

## Implementasi dan batas

Komponen lama tetap dipakai: AccountDashboard, FormCollection, TemplateGallery, DraftEditor, FieldEditor, EditorTabs, LayoutToolbar, FormPreview dan WorkspaceDialog. `Icon.jsx` menjadi ikon UI bersama; `BuilderGuide.jsx` menyediakan panduan dan deskripsi kategori. `styles/workspace.css` memperluas gaya kanonis, diimpor setelah stylesheet dasar. Tidak menambah framework UI, dependensi, skema database, endpoint atau model izin.

Login/MFA, pemilihan entitas/unit, owner/ACL, autosave, undo/redo, konflik revisi, riwayat, snapshot dan publikasi tetap memakai mekanisme yang tersedia. Kontrol berisiko tetap mengikuti canEdit/isOwner/readOnly lama; bantuan bukan sumber izin. Tidak membaca kredensial Super Admin atau mengubah secret, volume dan image layanan backend. Publikasi/penerimaan jawaban aktual tetap mengikuti kontrak R4.1a/R4.1b.

## Verifikasi aktual

| Pemeriksaan terarah | Hasil |
| --- | --- |
| Build frontend produksi melalui gateway | PASS. JSX/CSS diproses Vite; hanya image gateway yang dibangun/dijalankan ulang. |
| Alur browser nyata | PASS. Akun MFA dan draf sintetis, Edge headless, desktop 1440×1000 dan ponsel 390×844. |
| Beranda/template/panduan | PASS. Pintasan Survei menetapkan filter SURVEY; dialog panduan memuat 13 kategori; Escape mengembalikan fokus. Kartu/Daftar/Tabel memakai preferensi server. |
| Menyusun dan menyimpan | PASS. Judul/deskripsi, pilihan tunggal beserta dua opsi, wajib isi dan pertanyaan paragraf disunting. Pengurutan lewat keyboard, undo/redo, autosave dan reload mempertahankan isi serta ID pertanyaan. |
| Pratinjau/tema/navigasi | PASS. Radio dapat dicoba di renderer pratinjau, fokus berpindah ke preview, MINT menghasilkan token warna yang tepat, dan ArrowLeft berpindah tab. |
| Pemeriksaan visual | Navbar desktop awal terjepit dan lebar tombol toolbar ponsel terlalu besar ditemukan melalui screenshot lalu diperbaiki. Kartu template dipastikan tetap grid setelah penerapan gaya tombol bersama. |
| Pemeriksaan layout akhir | PASS. Navbar desktop <230 px, area judul >180 px dan status tidak meluber; navbar ponsel <280 px; minimal tiga alat ponsel langsung terlihat; kartu teks pendek <520 px; tidak ada overflow horizontal pada editor/galeri ponsel. Screenshot desktop dan ponsel diperiksa. |
| Error browser/pembersihan | PASS. Tidak ada pageerror pada runner. Seluruh draf, preferensi, akun dan scope sintetis milik runner dibersihkan pada finally. |

Uji alur fungsi dijalankan sekali dan lulus. Sesudah temuan visual, hanya build frontend dan mode pemeriksaan layout terkait yang diulang, bukan full suite backend/security. Perintah yang dipakai:

```powershell
./scripts/compose.ps1 build gateway
./scripts/compose.ps1 up -d --no-deps --wait --wait-timeout 60 gateway
node scripts/smoke-ux1-browser.cjs
node scripts/smoke-ux1-browser.cjs --layout-only
```

Browser memakai `TD_PLAYWRIGHT` dari runtime Codex dan `TD_BROWSER_EXECUTABLE` Edge lokal. Log ringkas berada di `.local/ux1-build.log`, `.local/ux1-smoke.log` dan `.local/ux1-layout.log`. Screenshot fixture sintetis: `.local/evidence/ux1/` (editor desktop/ponsel, dashboard desktop/ponsel, galeri ponsel).

Tidak menjalankan ulang full suite Go, scan keamanan luas, seluruh kombinasi tipe/perangkat, benchmark 100 pertanyaan atau screen reader nyata. Tidak ada perubahan kontrak backend/dependensi yang memerlukan pengulangan suite tersebut pada irisan ini. Tidak mengklaim UAT, target render terukur baru atau kesiapan produksi. Metadata Git/PR/protected CI tidak tersedia sebagai bukti eksekusi pada pekerjaan ini.

## Cara melihat hasil

Muat ulang `http://127.0.0.1:18080` dengan Ctrl+F5. Setelah masuk, lihat beranda dan pintasan template. Pilih Buat Formulir Baru, isi judul/deskripsi, sunting kartu pertanyaan, pilih jenis jawaban dan tandai wajib sesuai kebutuhan. Gunakan Panduan, toolbar tambah dan Pratinjau sebelum mengatur publikasi. Pratinjau tidak menyimpan respons.

R4.2 tetap siap secara teknis, tetapi prioritas pekerjaan saat ini adalah penyempurnaan pengalaman beranda/penyusun sesuai arahan Owner. Upload/signature privat, identitas token/SSO, penilaian kuis, analitik/ekspor dan integrasi lain tetap mengikuti fase pemiliknya. Antarmuka tidak menyamarkan fitur yang belum terintegrasi. Evaluasi langsung Owner dan UAT pemula diperlukan untuk menyatakan kenyamanan serta kelengkapan hasil sesuai harapan.
