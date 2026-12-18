# Fase pengembangan Teman Dinamis

**Status per 15 November 2026.** [Verifikasi versi F1.1](../VERIFIKASI-VERSI.md), [validasi lokal F1.2](../BUKTI-F1.2.md), [validasi IAM lokal F1.3](../BUKTI-F1.3.md), [penyusun draf lokal F2.1](../BUKTI-F2.1.md), dan [sepuluh tipe/validasi lokal F2.2](../BUKTI-F2.2.md) selesai. F2.3 siap dimulai secara lokal; F2.3–F5 belum dikerjakan. Eksekusi workflow CI jarak jauh menunggu checkout dengan remote. Lima fase mengacu pada Bab XII [master blueprint](../../../Blueprint_Aplikasi_Formulir_Dinamis_Microservices_v2_1.docx). Estimasi sepuluh minggu dihitung sejak pekerjaan dimulai. Tanggal rilis ditentukan setelah hasil uji dan UAT tersedia.

| Fase | Estimasi | Hasil yang dapat didemonstrasikan | Pemilik utama |
| --- | --- | --- | --- |
| F1 · Fondasi dan IAM | Minggu 1–2 | Pengguna masuk dan memilih entitas sesuai penugasannya. | Platform dan IAM |
| F2 · Penyusun dan skema | Minggu 3–4 | Perancang menyimpan draf, peninjau menyetujui, dan versi formulir dapat dipratinjau. | Form Schema dan UI |
| F3 · Pengisian dan penerimaan | Minggu 5–6 | Responden mengirim formulir dan memperoleh tanda terima yang sama saat mengulang kiriman. | Submission serta Notification/Audit |
| F4 · Verifikasi dan analitik | Minggu 7–8 | Verifier memeriksa respons; analis mencocokkan dasbor dan ekspor pada filter yang sama. | Submission, Analytics dan UI |
| F5 · Pengerasan dan keputusan rilis | Minggu 9–10 | Pemilik layanan menilai kandidat rilis berdasarkan UAT, keamanan, kapasitas dan pemulihan. | QA, operasi dan pemilik produk |

Gunakan satu alur contoh sepanjang fase: instansi memiliki dua unit, perancang membuat survei layanan, pejabat berizin menyetujui versi pertama, responden mengisi, lalu analis membandingkan dua versi. Siapkan organisasi kedua dan satu pengguna dengan peran berbeda pada kedua organisasi. Gunakan data sintetis. Dengan alur ini, fungsi dan isolasi akses dapat diuji sejak irisan pertama.

## F1 · Lingkungan yang dapat diulang dan batas akses

**Masukan:** [versi teknologi](../../../BLUEPRINT.md#versi-teknologi), [struktur proyek](../STRUKTUR.md), serta matriks peran dan izin Bab IV. Pemilik produk menetapkan batas entitas/unit; tim platform menetapkan IdP, lingkungan dan kapasitas awal. Rekam keputusan yang memengaruhi implementasi dalam [ADR](../../arsitektur/TEMPLATE-ADR.md).

| Urutan | Pekerjaan dan pemilik | Bukti selesai |
| --- | --- | --- |
| F1.1 | Platform memeriksa ketersediaan versi Engine, Compose, Nginx, PostgreSQL, Go dan React untuk platform tujuan. Catat target, versi tersedia, cara verifikasi, serta selisih. | Matriks versi dapat ditinjau. Versi aktual diberi bukti ketika runtime tersedia. Bila pin belum tersedia, ajukan pilihan secara eksplisit sebelum menggantinya. |
| F1.2 | Platform menyiapkan lingkungan lokal untuk gateway, IAM, klien dan DB, konfigurasi contoh tanpa secret, migrasi milik IAM, healthcheck, build dan CI untuk komponen yang sudah ada. | Kontributor kedua dapat mengikuti README dari checkout bersih. Nginx memvalidasi konfigurasi, versi/digest aktual tercatat, dan restart mempertahankan data sintetis. |
| F1.3 | IAM mengimplementasikan akun, lima kategori kepemilikan, penugasan tujuh peran, sesi/MFA, evaluasi aksi per objek dan RLS. UI menampilkan pemilih entitas dengan token Bright Botanical Pastel. | Masuk → pilih entitas → baca daftar berizin berhasil. Peran dari A tidak memberi hak di B. Koneksi pool berikutnya tidak mewarisi tenant sebelumnya. |

**Syarat lanjut ke F2:** demonstrasikan alur masuk dan penolakan lintas entitas melalui API serta akun DB aplikasi. Fitur daftar formulir memakai pemilik data Form Schema ketika tersedia. Uji F1 mencakup daftar entitas dan lingkup akses aktual. Skenario: *Isolasi* dan *Pemisahan peran*.

Pada F1.2, tetapkan nama proyek Docker Compose `teman-dinamis` sesuai [blueprint](../../../BLUEPRINT.md). Bukti konfigurasi mencakup nama proyek efektif serta konsistensi skrip dan CI.

## F2 · Draf yang dapat disunting dan versi yang dapat diterbitkan

**Masukan:** konteks akses F1, pemegang izin publikasi, klasifikasi field, kebijakan retensi dan visibilitas. Form Schema memiliki kontrak field dan versi; web-client memiliki interaksi penyusun dan pratinjau.

| Urutan | Pekerjaan dan pemilik | Bukti selesai |
| --- | --- | --- |
| F2.1 | Form Schema dan UI membangun satu irisan teks pendek dari kontrak, migrasi, simpan draf hingga pratinjau. Tetapkan ID field/opsi stabil dan nomor revisi untuk penyimpanan bersyarat. | Draf bertahan setelah muat ulang. Dari dua editor pada revisi sama, satu simpan berhasil dan editor lain mendapat konflik dengan edit lokal tetap tersedia. |
| F2.2 | Lengkapi registry sepuluh tipe dan JSON Schema 2020-12, termasuk matriks dan referensi lampiran. Gunakan renderer bersama, fixture valid/batas/invalid dan aturan kondisional. Tambahkan pengurutan keyboard, duplikasi, metadata pemilik dan pratinjau ponsel. | Sepuluh tipe bisa dirancang dan dipratinjau. Penggantian label/opsi pada draf tidak mengubah versi terdahulu. Ukur target render <50 ms dengan operasi, perangkat dan ukuran skema tercatat. |
| F2.3 | Form Schema menerapkan draf → peninjauan sesuai kebijakan → persetujuan versi, mode publik/token/SSO, jadwal, kuota, tutup/buka dan arsip. Definisikan perintah aktivasi bertanda urut dan balasan mesin submit. | Snapshot terbit tetap dapat dibaca. Tanpa pengakuan mesin submit, UI menunjukkan transisi tertunda. Uji produsen dengan balasan tertunda, duplikat dan kedaluwarsa; integrasi layanan aktual dilanjutkan di F3. |

**Syarat lanjut ke F3:** versi pertama dan kedua dapat dibandingkan, fixture tersedia untuk validator Go, dan kontrak aktivasi memuat perilaku konflik serta timeout. Skenario: *Draf*, *Versi*, *Kontrak sepuluh tipe*, *Persetujuan dan aktivasi*.

## F3 · Pengiriman yang konsisten saat terjadi gangguan

**Masukan:** kontrak versi F2. Pemilik layanan menetapkan jendela retry, jadwal/kuota, batas berkas, retensi dan profil uji beban sebelum implementasi terkait.

| Urutan | Pekerjaan dan pemilik | Bukti selesai |
| --- | --- | --- |
| F3.1 | Submission mengonsumsi perintah versi dan menyimpan gerbang penerimaan efektif. Hubungkan form responden ke skema aktif, validasi server untuk sepuluh tipe dan error per field. Integrasikan persetujuan/penutupan dengan Form Schema. | ACK aktual menyelesaikan transisi. Versi usang ditolak; perintah lama tidak membuka kembali form tertutup. Nilai valid tetap tampil setelah koreksi error di ponsel. |
| F3.2 | Submission menyimpan kunci idempotensi, kuota, respons, tanda terima dan outbox dalam satu transaksi. Pasang partisi berikutnya sebelum batas bulan. | Dua kiriman baru berebut satu slot menghasilkan satu commit. Retry setelah timeout, penutupan, restart atau pergantian bulan mendapat tanda terima semula. Kunci sama dengan payload berbeda mendapat konflik. |
| F3.3 | Submission menyelesaikan penyimpanan privat dan karantina lampiran. Periksa pemilik, jenis aktual, ukuran dan status pemindaian sebelum respons dapat mengikat berkas. | Berkas bersih dapat dikirim. Ketika pemindai gagal atau berkas berasal dari tenant lain, pengiriman dengan referensi itu ditolak. Objek yatim mengikuti retensi. |
| F3.4 | Notification/Audit mengonsumsi outbox dengan deduplikasi, audit, SSE berlingkup entitas dan webhook bertanda tangan. QA menguji perjalanan kirim dengan keyboard dan pembaca layar, lalu menaikkan beban pada profil yang disepakati. | Konsumen yang pulih dapat mengejar event tertinggal. Audit tidak ganda dan notifikasi privat tidak menyeberang tenant. Untuk sasaran ≥10.000 submit/detik, catat payload, durasi, p95/p99, galat serta jumlah commit unik dan tanda terima. |

**Syarat lanjut ke F4:** penerimaan persisten dan kontrak event dapat dibuktikan menggunakan layanan aktual. Catat selisih kapasitas dan tindak lanjutnya sebelum mengambil keputusan rilis. Skenario: *Kirim ulang*, *Siklus dan validasi*, *Kuota dan partisi*, *Berkas privat*, *Konsumen terputus*, *Penggunaan aktual*, serta integrasi skema dan aktivasi dari F2.

## F4 · Hasil yang bisa direkonsiliasi dan diekspor

**Masukan:** respons dua versi, event F3 dan fixture referensi. Pemilik data menetapkan masking, kelompok agregat minimum, izin ekspor dan masa berlaku unduhan.

| Urutan | Pekerjaan dan pemilik | Bukti selesai |
| --- | --- | --- |
| F4.1 | Submission merekam keputusan verifier dan menerbitkan event. Analytics membangun proyeksi berdasarkan entitas/form/versi, menguji proyeksi dengan replay event, dan menyediakan waktu pembaruan. | Perubahan PENDING ke VERIFIED/REJECTED menyimpan pelaku serta alasan. Verifier lintas unit ditolak. Replay dan pemulihan konsumen menghasilkan hitungan referensi yang sama. |
| F4.2 | Analytics dan UI menyajikan dasbor akun serta per formulir, filter, urutan stabil, kursor server, grafik SVG dan tabel setara. Uji cakupan izin untuk daftar, KPI, detail dan aksi massal. | Fixture v1 dengan rating 2 dan 4 menghasilkan dua respons dengan rata-rata 3. Setelah rating 3 di v2, agregat lintas versi menjadi tiga respons dengan rata-rata 3. Pagination dan filter menjaga lingkup yang sama. |
| F4.3 | Analytics membangun ekspor CSV/JSON berdasarkan filter, versi dan waktu batas data. Terapkan masking, penanganan sel formula, audit, waktu kedaluwarsa serta pemeriksaan izin saat unduh. | Jumlah dan label historis cocok dengan tabel pada snapshot yang sama. Berkas yang kedaluwarsa atau akses yang dicabut tidak dapat diunduh. |

**Syarat lanjut ke F5:** analis dapat mengulang rekonsiliasi dari dasbor sampai ekspor, termasuk setelah replay. Skenario: *Rekonsiliasi*, *Verifikasi*, *Job ekspor*, serta pengujian *Isolasi* dan *Konsumen terputus* pada hasil analitik.

## F5 · Pembuktian mutu dan keputusan rilis

**Masukan:** alur F1–F4 terintegrasi, kandidat rilis teridentifikasi, profil trafik, target pemulihan dan pemilik UAT.

| Urutan | Pekerjaan dan pemilik | Bukti selesai |
| --- | --- | --- |
| F5.1 | UI dan platform menguji HTML awal, canonical, sitemap, noindex dan invalidasi cache untuk publik terindeks, tautan publik, token/SSO dan privat. QA menuntaskan alur aksesibel pada ponsel, keyboard dan pembaca layar. | URL yang ditarik atau diprivatkan tidak membocorkan isi melalui cache. Hasil lab LCP, audit aksesibilitas WCAG 2.2 AA dan UAT menunjukkan rute, perangkat serta masalah aktual. |
| F5.2 | Operasi menguji alarm, runbook dan restore terisolasi untuk DB, berkas dan konsumen event. Tim menilai hasil beban F3/F4, latensi API, keamanan dan dependensi pada revisi final. | Catat RPO/RTO aktual, jumlah respons dan pasangan berkas yang pulih. Bandingkan p99 API dan LCP dengan sasaran blueprint pada profil terukur. Siapkan pemantauan uptime bulanan dan metrik lapangan pascarilis. |
| F5.3 | Pemilik produk, QA dan operasi meninjau build, CI, UAT, migrasi, kompatibilitas rollback, hasil keamanan dan risiko terbuka. | Keputusan go/no-go mencantumkan revisi, bukti, risiko, penanggung jawab dan langkah pemulihan. Deployment produksi memerlukan otorisasi eksplisit. |

**Syarat selesai:** kandidat rilis memiliki keputusan yang dapat ditelusuri. Gunakan hasil protected CI pada revisi yang sama dan ulangi uji yang relevan bila ada perubahan atau kegagalan. Skenario: *Pencarian publik*, *Akses dan cache*, *Pemulihan*, serta *Penggunaan aktual* pada alur terintegrasi.

## Cara mengambil dan menyerahkan pekerjaan

1. Pilih langkah paling awal yang prasyaratnya tersedia. Buka [katalog layanan](../../../services/README.md), [kontrak terkait](../../../contracts/README.md) dan [skenario penerimaan](../../../tests/acceptance/SKENARIO.md) yang disebut pada fase tersebut.
2. Untuk tugas lintas layanan atau serah terima, gunakan [kartu tugas](../TEMPLATE-TUGAS.md). Cantumkan langkah, pemilik data, konsumen, kondisi awal, tindakan dan hasil yang diharapkan. Selesaikan keputusan terbuka hanya ketika memengaruhi langkah yang sedang dikerjakan.
3. Simpan bukti aktual pada kartu atau PR: revisi bila tersedia, perintah uji, hasil, status CI, risiko residual dan langkah berikutnya. Jika kriteria gagal, catat gejala, pemilik perbaikan dan uji ulang terdekat. Perbarui status fase sesudah bukti diperiksa.

Platform menggunakan [matriks F1.1](../VERIFIKASI-VERSI.md) untuk menyiapkan lingkungan F1.2. IAM dan pemilik produk menyiapkan contoh penugasan Owner di entitas A dan Verifier di entitas B untuk uji akses F1.3.
