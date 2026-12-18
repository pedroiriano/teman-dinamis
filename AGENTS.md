# Aturan kerja Teman Dinamis

Gunakan Bahasa Indonesia untuk komunikasi dan teks pengguna. Gunakan bahasa Inggris untuk pengenal teknis. Aturan ini berlaku bagi kontributor manusia dan agen AI di seluruh proyek.

1. **Temukan konteks.** Baca [master blueprint aktif v3.0](Blueprint_Teman_Dinamis_v3_0.docx) dan [panduan implementasi](BLUEPRINT.md), baris fase terkait di [rencana pengembangan](docs/pengembangan/FASE.md), [matriks fitur](docs/pengembangan/MATRIKS-FITUR-V3.md), dan [peta modul](docs/pengembangan/STRUKTUR.md). Gunakan pencarian terarah, lalu baca simbol, pemanggil, kontrak dan pengujian yang relevan. Bedakan kemampuan demo, usulan, keputusan diterima dan implementasi terverifikasi.
2. **Batasi irisan kerja.** Nyatakan perilaku pengguna, data yang terdampak dan kriteria penerimaannya. Ikuti urutan eksplorasi, analisis, rencana, eksekusi, verifikasi, perbaikan. Satu perubahan harus dapat ditinjau dan diuji mandiri. Untuk bug, buktikan gejala, perbaiki akar masalah, dan sertakan uji regresi.
3. **Jaga batas layanan.** Ikuti lima service Go dan satu web-client React. Setiap service memiliki operasi tulis dan migrasi sendiri. Untuk HTTP/gRPC/event, periksa produsen, konsumen, kompatibilitas versi dan replay. Jangan mengimpor internal service lain atau menulis ke skemanya. CSS dan komponen UI mengikuti Bright Botanical Pastel tanpa framework UI eksternal. Gunakan komponen kanonis, registry tipe field dan kontrak yang sudah tersedia. Pertahankan API dan data versi lama. Pisahkan tampilan, validasi domain, otorisasi dan akses data. Beri nama menurut tanggung jawab. Gunakan tipe eksplisit di batas API dan validasi runtime untuk input eksternal. Jangan membawa seed demo atau generator contoh ke jalur produksi.
4. **Komentari keputusan penting di dekat kode.** Tulis alasan, invariant atau kondisi kegagalan pada transaksi submit, pemeriksaan tenant, pembacaan versi historis dan migrasi. Untuk fungsi publik, dokumentasikan input, hasil, serta kegagalan yang perlu ditangani pemanggil. Hindari komentar yang hanya menerjemahkan sintaks. Perbarui komentar saat perilaku berubah.
5. **Jaga keamanan dan integritas.** Bersihkan PII/secret dari prompt, screenshot, log dan bukti. Lindungi setiap operasi privat di server. Gunakan migrasi aditif yang kompatibel dengan versi aplikasi saat rollback. Perubahan izin, kontrak publik, dependensi dan migrasi memerlukan verifikasi terarah sesuai risiko. Tindakan destruktif Git/database, pelemahan izin, rotasi secret, perubahan besar arsitektur dan deployment produksi memerlukan otorisasi eksplisit. Jangan jalankan `npm audit fix --force`.
6. **Verifikasi proporsional.** Jalankan uji terdekat, kemudian modul terdampak. Tambah uji kontrak untuk perubahan API, uji lintas tenant untuk perubahan izin, uji data lama untuk perubahan skema, dan uji keyboard/mobile representatif untuk komponen bersama. Jalankan pemeriksaan keamanan luas satu kali pada revisi final sesuai risiko. Bila protected CI tersedia dan lulus pada revisi yang sama, gunakan hasil tersebut. Jika gagal, perbaiki bagian terkait dan ulangi uji yang membuktikannya.
7. **Serahkan bukti.** Laporkan perubahan, pemeriksaan PASS/FAIL atau belum dijalankan beserta alasan, risiko residual, PR/CI bila ada, dan langkah berikutnya. Cantumkan perintah yang benar-benar dipakai dan identitas revisi jika tersedia. Simpan bukti tanpa data pribadi. Isi [kartu kerja](docs/pengembangan/TEMPLATE-TUGAS.md) untuk pekerjaan lintas modul atau yang perlu diteruskan kontributor lain. Untuk keputusan berisiko yang belum mendapat otorisasi, gunakan `BLOCKED_<ALASAN>` pada langkah terdampak dan tuliskan keputusan yang dibutuhkan.

### Hemat token dan pencegahan bug sejak penulisan kode

Instruksi Owner sejak 16 November 2026: **IMPLEMENT COMPLETELY — VERIFY PROPORTIONALLY — REPORT CONCISELY.** Hemat token pada eksplorasi, pengulangan pengujian dan keluaran; pertahankan requirement, ketepatan, keamanan, integritas data serta kriteria penerimaan.

- **Perkuat kode sejak awal.** Sebelum menyunting, tetapkan perilaku yang diminta Owner, batas fase, kontrak, data lama yang harus dipertahankan dan invariant penting. Gunakan komponen/validator kanonis, tipe eksplisit, validasi input serta penanganan keadaan kosong, gagal, konflik dan konkurensi sesuai risiko. Tinjau pemanggil dan dampak perubahan sebelum menjalankan alat. Jangan menambah fitur atau refactor di luar kebutuhan.
- **Eksplorasi terarah.** Cari simbol/file dahulu, baca hanya rentang yang relevan, dan gunakan bukti sebelumnya yang masih berlaku. Jangan mengulang pembacaan seluruh blueprint, repository, dependency tree atau log tanpa kebutuhan baru.
- **Pengujian minimum yang membuktikan requirement.** Pilih pemeriksaan terdekat sesuai perubahan. Perubahan dokumentasi atau teks kecil tidak memicu full suite, matriks browser, rebuild seluruh stack atau scan keamanan luas. Jalankan build hanya pada bagian yang memang perlu dibangun untuk hasil yang diminta.
- **Jangan mengulang hasil lulus tanpa alasan.** Setelah pemeriksaan relevan PASS, ulangi hanya jika perilaku yang diuji berubah, ada kegagalan, risiko baru atau kriteria penerimaan belum terbukti. Perubahan komentar, dokumentasi atau kosmetik tidak otomatis membatalkan bukti perilaku sebelumnya. Jika gagal, perbaiki akar masalah dan uji ulang area terkait terlebih dahulu.
- **Perluas berdasarkan risiko.** Auth/izin, SQL/migrasi, transaksi, API publik, unggahan, secret dan dependensi tetap memerlukan bukti terarah yang memadai. Pemeriksaan luas dilakukan sekali pada revisi akhir bila diperlukan atau diminta Owner; gunakan protected CI yang sudah lulus pada revisi sama. Jangan mengklaim bebas bug, UAT atau kesiapan produksi dari pemeriksaan terbatas.
- **Keluaran ringkas.** Tool output cukup PASS/FAIL dan baris error relevan; simpan log panjang ke artefak lokal bila diperlukan. Update hanya temuan, keputusan atau kendala yang berarti. Jawaban akhir cukup perubahan utama, verifikasi aktual, batas penting dan langkah berikutnya; tautkan bukti tanpa menyalin isinya.

### Keputusan produk v3 dan batas pekerjaan

- Instruksi pemilik terbaru dan edisi 3.0 mengganti kebijakan review/approve lama. Publikasi menjadi tindakan pemilik akun; jabatan admin tidak otomatis memberi hak menulis/menerbitkan konten lain. Jangan menambah kembali persetujuan manusia sebagai syarat. Penilaian manual kuis dan ACK teknis bukan approval form.
- Ikuti [status fase aktif](docs/pengembangan/FASE.md). R1.1 memakai owner/ACL dan kapabilitas akun internal. R1.2 menerapkan publikasi mandiri. Periksa kontrak dan bukti tiap fase sebelum menyatakan kemampuan aktif.
- Pertahankan 13 kategori UI, ekstensi nominal, dan kompatibilitas profil lama. Gunakan [kontrak kategori R3.2](contracts/schema/r32.md) saat menyunting registry, memetakan ID lama atau memasang validator konsumen.
- Kunci/rubrik kuis tidak dikirim dalam proyeksi peserta. Signature berupa aset visual privat berizin, bukan data URL di schema, thumbnail publik atau prompt AI. Setiap nilai/attempt mengacu versi yang tepat.
- Ikuti status pada matriks; jangan membuat tombol sukses palsu, statistik simulasi atau provider/SSO/AI yang diklaim aktif tanpa integrasi. Dashboard, navbar dan toolbar mengikuti komponen/tokens kanonis.
- Bukti lama/ADR-0004 mencatat implementasi terdahulu; [ADR-0005](docs/arsitektur/ADR-0005-produk-v3-publikasi-pemilik.md) dan fase R0–R8 menjadi acuan rancangan baru. Tidak menghapus bukti lama atau mengulang full suite untuk perubahan dokumentasi.

### Kontrol versi teknologi

Nama proyek Docker Compose adalah `teman-dinamis`. Gunakan `name: teman-dinamis` pada tingkat atas konfigurasi Compose. Selaraskan nilai `COMPOSE_PROJECT_NAME` dan opsi `-p` pada skrip atau CI bila digunakan. Verifikasi nama proyek efektif pada F1.

Jalankan Compose dengan `./scripts/compose.ps1` setelah menyiapkan biner khusus proyek lewat `./scripts/setup-local.ps1`. Dengan begitu, versi yang tercatat untuk F1.2 sesuai dengan biner yang menjalankan stack.

Gunakan tabel **Versi teknologi** di [panduan implementasi](BLUEPRINT.md) saat menulis konfigurasi, CI dan instruksi instalasi. Bedakan versi engine Podman, biner Docker Compose, image Nginx dan server PostgreSQL. Salin versi target dari baris komponennya. Hindari tag mengambang seperti `latest`.

Periksa versi Node.js dari image builder frontend. Catat versi Node.js pada host jika dipakai menjalankan skrip uji. Untuk ClamAV, verifikasi versi `clamd` pada kontainer dan uji jalur pemindaian unggahan.

Pada F1, cocokkan rilis upstream dengan artefak yang tersedia untuk platform tujuan. Catat versi aktual dan digest image yang benar-benar digunakan. Jika berbeda dari target, laporkan selisih sebelum mengganti pin. Saat pemilik mengubah versi, sinkronkan tabel, master Word serta konfigurasi terkait yang sudah ada. Contoh dalam dokumen sumber lama hanya berlaku untuk edisinya.

Contoh komentar pada operasi penerimaan respons:

```ts
// Gunakan versi saat formulir ditampilkan agar perubahan opsi oleh editor
// tidak mengubah makna jawaban yang sedang dikirim responden.
const submittedVersion = request.formVersionId
```
