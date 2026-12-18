# Aplikasi web Teman Dinamis

[Panduan identitas Teman Dinamis](../docs/identitas/TEMAN-DINAMIS.md) memuat logo navbar/footer, ikon dan kartu berbagi. Sajikan isi `public/` pada akar situs agar rute `/brand/`, `/favicon.svg` dan `/apple-touch-icon.png` dapat digunakan prototipe.

Folder ini menjadi tempat implementasi klien React dengan komponen HTML semantik, CSS native dan token Bright Botanical Pastel. Titik masuk pengguna mencakup dasbor akun, penyusun, pengisian publik/terbatas dan analitik. Gunakan [prototipe](../aplikasi_formulir_dinamis_analitik_terpadu.tsx) sebagai referensi interaksi dan [master Word](../Blueprint_Aplikasi_Formulir_Dinamis_Microservices_v2_1.docx) sebagai acuan desain.

Klien React dibangun dari lockfile dan disajikan gateway. F1.3 menyediakan alur masuk MFA dan pemilih entitas serta unit berdasarkan penugasan IAM. Ikuti [petunjuk menjalankan stack](../README.md#menjalankan-lingkungan-f12) dan [membuat akun lokal](../README.md#membuat-akun-lokal-f13).

F2.1 menambahkan `pages/DraftWorkspace.jsx` untuk daftar dan editor draf serta `components/FieldRenderer.jsx` untuk isian pratinjau. Adapter `api/http.js` menangani respons API. URL hash menyimpan pilihan entitas, unit dan draf agar halaman dapat dimuat ulang. Otorisasi setiap ID tetap dilakukan server. [Cara mencoba draf](../README.md#menyusun-draf-f21)

F2.2 memisahkan editor ke `pages/DraftEditor.jsx`, konfigurasi ke `components/FieldEditor.jsx` dan pratinjau ke `components/FormPreview.jsx`. Keduanya memakai `FieldRenderer.jsx`. Folder `src/fields/` memuat adapter registry kanonis, pembentukan ID, kondisi, whitespace dan bantuan validasi pratinjau. Konfigurasi/detail isian dimuat saat dibuka untuk membatasi kerja render.

F2.3 menambah `components/PublicationPanel.jsx` untuk peninjauan, status target/efektif, snapshot dan diff versi. Pengaturan lokal ikut menjaga peringatan pindah lingkup. Pilihan entitas/unit yang sama tidak mengosongkan akses, dan jawaban akses yang dibatalkan diabaikan. Prefix input snapshot berbeda dari preview draf agar ID DOM tetap unik. [Cara mencoba publikasi](../README.md#meninjau-dan-menerbitkan-versi-f23).

Jalankan build melalui Docker dari root; builder menyalin registry kanonis dari layanan pemilik. Build lokal membutuhkan `npm ci` terlebih dahulu. Uji browser representatif: tetapkan `TD_PLAYWRIGHT` ke paket Playwright tersedia, opsional `TD_BROWSER_EXECUTABLE` ke browser, lalu jalankan `node scripts/smoke-schema-browser.cjs` dari root. Skrip menggunakan akun sintetis dan membersihkannya, tidak menggunakan kredensial Super Admin.
