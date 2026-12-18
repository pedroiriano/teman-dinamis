# Bukti R4.1b Halaman responden dan penerimaan jawaban

Tanggal verifikasi: 16 November 2026. **R4.1b lulus lokal untuk jalur PUBLIC; R4.2 siap dimulai.** Responden dapat membuka versi efektif, mengisi, mengirim dan menerima receipt dari layanan aktual. Kuota, respons, ledger/receipt dan outbox disimpan atomik. Ini bukti stack pengembangan dengan fixture sintetis, bukan UAT atau kesiapan produksi.

## Lingkup dan keputusan

Mengikuti AGENTS.md, BLUEPRINT.md, master v3, rencana/matriks fase serta kontrak R1, R3 dan R4.1a. [Kartu kerja](KARTU-R4.1b.md) · [Kontrak lengkap](../../contracts/submission-intake-r41b.md).

- Halaman `/f/{form_id}` tidak memerlukan atau meminta sesi IAM. Snapshot berasal dari versi efektif yang telah dipasang consumer R4.1a. Hak pemilik dan alur login/MFA pengelola tetap pada jalur lama.
- Implementasi awal hanya PUBLIC. TOKEN/SSO ditolak pada jalur ini; bukan klaim integrasi R4.3. Kuis dapat menerima isian sesuai skema, tetapi penilaian/release nilai masih R5. Aset lampiran/signature belum diterima sampai R4.2.
- Kuota dihitung sepanjang hidup formulir, tidak reset saat versi baru/tutup/buka. Waktu dan receipt berasal dari server. Deadline akhir bersifat eksklusif.
- Tiket pengiriman terenkripsi berlaku 24 jam. Replay receipt lokal dijanjikan 30×24 jam dari commit. Angka ini parameter pengembangan sintetis; retensi dan retry data nyata belum diputuskan pemilik.
- Ledger tidak dipartisi dan tidak dihapus bersama respons. Key expired menjadi tombstone; retry expired menghasilkan 410, bukan respons baru. Tidak ada penghapusan otomatis data pada fase ini.

## Perubahan dan kompatibilitas

| Area | Hasil |
| --- | --- |
| Kontrak domain bersama | `contracts/form` memiliki tipe field/layout, compiler dan validator jawaban. Form Schema memakai alias/wrapper kompatibel; Submission memakai validator yang sama. Fixture lama tidak diubah. Tidak ada impor internal atau operasi tulis lintas layanan. |
| Intake Submission | GET snapshot peserta dan POST responses. Tiket mengikat form/versi/hash/scope; scope tidak diterima dari payload. Body dibatasi 256 KiB dan decoder menolak properti tidak dikenal. |
| SQL aditif | Migrasi 002 menambah accepted_count, responses bulanan UTC, ledger global, outbox dan fungsi routing PUBLIC terbatas. FORCE RLS dipertahankan. Runtime tidak mendapat DDL, UPDATE jawaban/ledger, akses langsung partisi, atau izin skema lain. |
| Transaksi | Advisory lock per form sama dengan aktivasi. Replay diperiksa sebelum status/jadwal/kuota baru. Satu transaksi menulis respons, ledger/receipt, penghitung dan event. HTTP sukses sesudah commit. |
| UI | Shell responden memakai FlatPreview/SectionPreview/FieldRenderer kanonis. Mempertahankan kondisi, branching, pilihan, error ID stabil, keyboard dan tampilan ponsel. Receipt dapat diunduh sebagai JSON tanpa membuka jawaban. |
| Pemulihan | Isian tetap di memori saat error. Hasil ambigu membekukan ID/payload; retry mengulang intent yang sama. Guard sinkron mencegah kiriman paralel dari klik berulang. Versi/tiket lama menawarkan tab baru tanpa mengganti isian lama. |
| Gateway/setup | Proxy Submission dengan resolver Docker, rate limit dan body limit. Gateway bergantung pada kesiapan Submission. Secret intake dibuat idempoten tanpa mengganti secret lama. Jalur pengelola mempertahankan konfigurasi yang tersedia. |
| Operasional/CI | Laporan retensi hanya membaca metadata. Workflow menambahkan runner API R4.1b setelah aktivasi aktual. Browser dijalankan lokal; langkah CI `--api-only` tidak diklaim menguji browser. |

Tidak ada perubahan target versi teknologi. Versi aktual yang diperiksa: Engine Server **29.9.3**, plugin Compose proyek **5.7.1**, Nginx berjalan **1.31.8**, PostgreSQL server **18.7**, toolchain modul/build Go **1.27.4**, React pin **19.3.0**. Host `go version` di luar modul masih **1.26.5**; pemilihan toolchain modul dan builder memakai 1.27.4. Aplikasi berjalan Linux amd64 melalui Docker Desktop pada host Windows. Ini tidak menyamakan Docker Desktop dengan Engine Server.

## Verifikasi aktual

Build memakai wrapper Compose proyek `teman-dinamis` dan image dasar versi/digest yang telah terkunci. Build dua layanan Go menjalankan `go test ./...`; gateway menjalankan npm ci dan Vite production build di image Node proyek. `go test ./...` pada modul contracts juga lulus.

| Pemeriksaan | Hasil aktual |
| --- | --- |
| Kompatibilitas validator | PASS. Form Schema seluruh modul; Submission menjalankan kembali fixture f22: 11 suite/35 kasus dan r32: 7 suite/37 kasus. Kasus valid/batas/invalid memakai implementasi domain bersama. |
| Server authority | PASS. NIK tidak sesuai, rating melewati batas, tanggal kalender tidak sah/tanggal diblokir, wajib kosong dan ID field asing ditolak 422. NIK `0012345678901234` tetap tersimpan sebagai string dengan nol depan. |
| Isolasi dan proyeksi | PASS. Tiket diubah/lintas objek ditolak; tiket sintetis terautentikasi dengan entitas/unit salah menghasilkan 404 oleh RLS. Properti scope tambahan ditolak 400; Origin asing 403. GET TOKEN/SSO 404. Tidak ada entity_id/created_by/source_revision/grading_json pada wire publik. |
| Versi dan waktu | PASS. Versi/hash salah dan halaman v1 setelah publikasi v2 ditolak 409. Replay receipt v1 sesudah v2 tetap sama. Tiket kedaluwarsa menolak intent baru. Unit test mencakup starts_at mendatang dan kesetaraan ends_at, mode privat dan batas kuota. |
| Race kuota | PASS. Dua intent serentak memperebutkan kuota 1: hasil 201 dan 409 QUOTA_FULL. Tepat satu respons, ledger/receipt, outbox, dan accepted_count=1. Retry pemenang tidak memakai slot baru. |
| Idempotensi | PASS. Dua request identik serentak menghasilkan 201 dan 200 dengan receipt sama. ID sama dengan jawaban/tiket berbeda mendapat 409. Replay setelah close serta restart consumer memberi receipt awal; intent baru setelah close ditolak. |
| Lintas bulan/window | PASS. Fixture historis terisolasi di partisi bulan sebelumnya direplay melalui HTTP dengan tiket submit yang sudah expired: 200 dan receipt sama. Setelah retry_until fixture berakhir: 410 dan jumlah respons tetap satu. Ini seed historis sintetis, bukan manipulasi jam server atau penantian 30 hari nyata. |
| Profil layout v3 | PASS melalui layanan aktual. Jawaban dari bagian yang dilewati ditolak; cabang aktif wajib yang kosong ditolak; memilih jalur END dapat melewati cabang wajib. Perhitungan/perbandingan juga tercakup unit test kanonis Form Schema. |
| Batas aset | PASS. Marker signature pratinjau ditolak 422. Unit test menolak marker signature/file. Renderer responden tidak berpura-pura mengunggah atau menerima capture preview. |
| Browser nyata | PASS. Chromium headless menggunakan Microsoft Edge, viewport 390×844. Tab/Space/Enter dapat mengisi NIK, skala, tanggal dan mengirim. Error server mempertahankan nilai dan memfokuskan ringkasan. Balasan sengaja diputus sesudah POST benar-benar commit; retry UI mengirim ID/payload sama dan memperoleh receipt, dengan satu baris respons. Unduhan JSON berhasil, ID-nya cocok dengan respons tersimpan dan tidak memuat jawaban. Tidak ada request IAM, pageerror atau overflow horizontal. |
| Partisi/migrasi | PASS. Migrasi 002 tercatat, aman dijalankan ulang. Partisi Oktober/November/Desember 2026 serta DEFAULT tersedia. Laporan metadata berhasil, DEFAULT kosong. Tidak ada DROP/DELETE data lama. |
| Keamanan dependensi | PASS. govulncheck 1.8.0 memakai Go 1.27.4: kedua modul melaporkan `No vulnerabilities found.` |
| Pembersihan/integritas | PASS untuk draf, ACL, versi, workflow, command, revisi, event, dan akun Super Admin: checksum sebelum/sesudah sama. Delapan secret awal identik. Seluruh respons, ledger dan outbox sintetis dibersihkan; tabel intake kembali kosong. Volume tidak dihapus. |

Preferensi koleksi akun lama berubah **CARD → TABLE** selama sesi. Pembandingan hash dengan mode hipotetis membuktikan selisih tersebut hanya nilai tampilan pada akun yang sama. Runner R4.1b tidak memanggil endpoint perubahan preferensi; perubahan ini dipertahankan, tidak dikembalikan ke baseline. Jadi checksum preferensi tidak diklaim identik.

Perbaikan selama verifikasi: import Go tidak terpakai dan LF skrip migrasi Linux telah diperbaiki; fixture branching memakai nama properti kanonis `field_id`/`option_id`. Restart consumer juga memperlihatkan 502 sementara selama resolver gateway pulih. Harness menunggu GET setelah restart; tidak mengganti identitas POST. Tidak ada kegagalan tersisa pada runner akhir.

Executable govulncheck host yang dibangun dengan Go 1.26 tidak dapat menganalisis modul 1.27. Pemindaian kemudian dijalankan melalui `go run ...@v1.8.0` dengan toolchain modul 1.27.4 dan lulus. Hasil gagal awal tidak dihitung sebagai pemindaian keamanan berhasil.

Perintah utama yang benar-benar digunakan:

```powershell
./scripts/compose.ps1 build submission-engine-service form-schema-service gateway
./scripts/compose.ps1 up -d --wait --wait-timeout 90 submission-engine-service form-schema-service form-publisher gateway
node scripts/smoke-r41b-intake.cjs
./scripts/compose.ps1 config --quiet
./scripts/compose.ps1 run --rm -T --no-deps submission-migrate
./scripts/report-submission-retention.ps1
# Pada masing-masing modul Go terdampak:
go run golang.org/x/vuln/cmd/govulncheck@v1.8.0 ./...
```

Runner browser lokal memakai `TD_PLAYWRIGHT` dari dependency runtime Codex dan `TD_BROWSER_EXECUTABLE` menunjuk Edge lokal. Runner API dapat dipakai tanpa dependency browser melalui `--api-only`; hasil browser di tabel berasal dari mode lengkap. Artefak lokal: `.local/r41b-smoke-final.log`, `.local/r41b-vuln-{forms,submission}.log`, `.local/r41b-images.json`, `.local/evidence/r41b-form-mobile.png` dan `.local/evidence/r41b-receipt-mobile.png`. Tidak menyimpan kredensial atau kunci MFA pada bukti.

Metadata Git tidak tersedia di workspace, sehingga tidak ada SHA/PR/hasil protected CI yang diklaim. UAT pengguna, screen reader nyata, pengujian beban dan deployment produksi belum dijalankan. Pemeriksaan aksesibilitas lokal membuktikan keyboard, label/fokus/error dan viewport representatif; bukan sertifikasi aksesibilitas menyeluruh.

## Cara mencoba

1. Buka `http://127.0.0.1:18080`, masuk dengan akun yang sudah tersedia, lalu buka formulir milik sendiri.
2. Buat/simpan pertanyaan non-aset, misalnya teks pendek. Pada panel **Publikasi**, pilih akses **Publik**, atur jadwal/kuota jika diperlukan, lalu terbitkan. Tunggu status efektif **Terbit** setelah ACK aktual.
3. Pilih **Buka halaman responden**, atau buka `/f/{ID formulir}` pada tab privat. Isi dan pilih **Kirim jawaban**.
4. Lihat **Jawaban telah diterima** beserta nomor, versi dan waktu; pilih **Unduh tanda terima** untuk menyimpan JSON. Jika hasil belum diketahui karena jaringan, gunakan **Coba kirim ulang permintaan yang sama**, jangan tutup tab.

Pengiriman manual ini benar-benar menambah respons dan memakai kuota. Data pengujian otomatis telah dibersihkan; tidak ada form demo baru yang ditinggalkan. Daftar/baca/ekspor jawaban, statistik baru dan notifikasi belum diaktifkan hanya karena receipt terbit.

## Pekerjaan berikutnya

**R4.2 siap dimulai** dengan fondasi scope, tiket, snapshot versi dan transaksi yang tersedia. R4.2 harus mengikat aset privat ke responden/sesi/form/versi, menerapkan karantina/scanner, pemeriksaan file aktual, signature drawing/PNG dan pembersihan aset yatim sebelum memperbolehkan referensi pada intake. Pemanggil tidak boleh menghapus penolakan aset saat ini tanpa bukti integrasi tersebut.

R4.3 mengerjakan identitas peserta, token/SSO, satu respons, edit/prefill dan akses receipt lintas sesi; R4.4 mengirim event/notifikasi secara idempoten. R5 mengerjakan penilaian, R6 analitik/ekspor, R7.3 progres lintas reload, dan R8 HTTPS/UAT/operasional. Sebelum data nyata, pemilik menetapkan tujuan, klasifikasi, retensi respons/receipt/hash, retry window, kuota, backup/restore dan kebijakan access log. Tidak ada job retensi destruktif yang dijalankan.
