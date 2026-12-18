# Aktivasi gRPC aktual R4.1a

Form Schema menerbitkan command dari outbox, Submission Engine menyimpan gerbang serta snapshot, dan ACK sah memajukan status efektif pada Form Schema. Binder pada [contracts/gen](gen/activation/v1/form_activation_grpc.pb.go) dihasilkan dari [proto](proto/form_activation.proto). Protokol `td.activation.v1` mempertahankan nomor field dan bentuk tanda tangan historis. [Kontrak envelope](form-activation.md)

## Transport dan identitas

| Jalur internal | Tanggung jawab |
| --- | --- |
| `SubmissionActivation.ApplyCommand`, port 9083 | Menerima command dari identitas Form Schema. |
| `FormActivationMaterial.ResolveCommand`, port 9082 | Identitas Submission meminta verifikasi command serta material versi privat. |
| `form-publisher` | Worker berumur panjang, menggunakan biner Form Schema dan kredensial milik layanan tersebut. |

Kedua arah memakai TLS 1.3 dan sertifikat klien. Rantai CA, DNS server, dan URI identitas layanan diperiksa. Peer yang berbeda tetap ditolak walaupun sertifikatnya berasal dari CA sama. Sertifikat pengembangan menggunakan URI `spiffe://teman-dinamis/services/{nama-layanan}`. Port gRPC berada di jaringan Compose. Gateway tetap menerbitkan satu port loopback.

`scripts/setup-local.ps1` menyiapkan secret Submission dan PKI pengembangan baru tanpa mengganti secret yang sudah ada. Kunci CA berada pada host. Container masing-masing menerima sertifikat dan kunci identitasnya sendiri. Leaf berlaku satu tahun, CA dua tahun. Pemulihan atau pembaruan sertifikat kedaluwarsa menjadi tindakan operator yang terpisah dari setup rutin. Infrastruktur PKI produksi mengikuti gerbang operasi R8. [Panduan autentikasi gRPC](https://grpc.io/docs/guides/auth/)

## Produsen dan material privat

Publisher memakai `claim_command` dengan kunci baris `SKIP LOCKED`, lease 10 detik, serta ID dan payload yang tetap pada retry. Panggilan gRPC dibatasi empat detik. Kegagalan dicatat dengan kode terbatas dan jadwal 2, 4, 8, 16, 32 sampai maksimum 60 detik. Restart melepaskan proses, sementara lease dan jadwal retry tetap berada di basis data.

RPC material mencocokkan seluruh representasi protobuf dengan command yang tersimpan dan sudah diotorisasi pemilik. Command SUPERSEDED ditolak. Lingkup dan aktor untuk pembacaan versi berasal dari record produsen. Pembacaan snapshot dan konfigurasi kuis tetap memakai RLS pemilik. Snapshot historis mengikat source_revision dan hash versi. Kuis menyertakan konfigurasi privat berversi pada balasan material melalui kanal mTLS.

## Consumer durable dan urutan

Migrasi `submission/001` membuat `form_gates`, `form_versions` dan `activation_ledger` pada skema milik Submission. Role runtime memiliki RLS entitas/unit. Role Form Schema dan Submission tidak mendapat izin skema layanan lainnya. Migrasi Form Schema 013 menambah fungsi baca command terbatas untuk endpoint internal pemilik outbox.

Consumer mengompilasi JSON Schema Draft 2020-12, memeriksa profil v1/v2/v3, dan mencocokkan layout dengan skema v3. Referensi skema eksternal ditolak. Pesan command dibatasi 16 MiB agar draf hingga 256 KiB tetap dapat dikirim ketika enum matriks berulang pada skema hasil kompilasi. Panggilan material maksimal dua detik dengan balasan hingga satu MiB. Batas transaksi consumer lima detik.

Seluruh proses memakai advisory lock per form dengan `hashtextextended(form_id,4101)`. ID yang pernah diterima dengan payload identik mengembalikan ACK tersimpan. Payload berbeda pada ID sama ditolak. Urutan baru harus lebih tinggi dari gerbang lokal. Command terbaru dapat melompati urutan yang tertinggal karena membawa snapshot lengkap. Entitas dan unit pada gerbang yang sudah ada tetap terikat lingkup asal.

Transaksi yang sama menyimpan status/versi gerbang, snapshot immutable, material kuis privat bila ada, serta ledger dan ACK. Balasan APPLIED dikembalikan setelah commit. Jika balasan hilang, pengulangan memakai ACK yang identik. Versi lama tetap dapat dibaca pada penyimpanan consumer. Snapshot dengan nomor/hash sama dan isi berbeda ditolak. Arsip tanpa versi memakai version 0, hash kosong, serta payload proyeksi/pengaturan kosong.

Produsen memeriksa HMAC ACK, identitas command, form, entitas/unit, urutan, versi/hash dan status. Penerapan ACK kembali mengunci draf, workflow dan record pengiriman. ACK lama, lease kedaluwarsa, atau command yang sudah didahului tidak memajukan status efektif.

## Batas fase

ACK R4.1a membuktikan pemasangan gerbang dan snapshot pada Submission Engine aktual. Halaman responden, kuota bersamaan, jawaban, ledger penerimaan dan tanda terima mengikuti R4.1b. Transaksi penerimaan harus menggunakan kunci per form yang sama dengan aktivasi sebelum memeriksa gerbang, jadwal dan kuota.

Pemasangan snapshot kuis menyimpan grading secara privat. Eksekusi penilaian dan pengungkapan nilai/jawaban benar tetap mengikuti R5. Snapshot dengan mode SSO/token menyimpan konfigurasi. Integrasi identitas serta akses peserta mengikuti R4.3.

Harness HTTP F2.3 tetap menjadi alat uji produsen terisolasi. Saat menjalankan pengujian historis yang mengharapkan status pending, hentikan `form-publisher` dan hidupkan kembali setelah selesai. Gunakan `node scripts/smoke-r41a-activation.cjs` untuk verifikasi runtime aktual, termasuk pemulihan publisher.

## Reproduksi dan dependensi

Binding dihasilkan ulang melalui `scripts/generate-activation.ps1`. Protoc dipin ke rilis 36.2, generator Go 1.36.12 dan generator gRPC 1.6.2. Download compiler dibandingkan dengan digest SHA-256 artefak pada rilis resmi. Go runtime library memakai grpc-go 1.85.0 dan protobuf-go 1.36.12. Go utama tetap 1.27.4. Semua modul memakai go.sum. [Rilis gRPC](https://github.com/grpc/grpc-go/releases/tag/v1.85.0) · [Rilis protobuf-go](https://github.com/protocolbuffers/protobuf-go/releases/tag/v1.36.12) · [Rilis protoc](https://github.com/protocolbuffers/protobuf/releases/tag/v36.2)

Dependensi x/net dipin ke 0.62.0 untuk membawa perbaikan dua advisori HTML yang ditemukan saat pemeriksaan awal modul transport. [GO-2026-6866](https://pkg.go.dev/vuln/GO-2026-6866) · [GO-2026-6860](https://pkg.go.dev/vuln/GO-2026-6860)

Pembaruan DNS upstream gateway menggunakan shared zone dan resolver Docker. Nginx dapat memperbarui alamat layanan ketika container dibuat ulang. [Dokumentasi resolve](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#resolve)
