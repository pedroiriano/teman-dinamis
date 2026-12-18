# Bukti R4.1a — Aktivasi Submission Engine melalui gRPC

| Elemen | Hasil irisan |
| --- | --- |
| Tujuan dan lingkup | Publikasi pemilik berjalan dari outbox Form Schema ke Submission Engine aktual. Consumer menyimpan gerbang, versi dan ledger sebelum ACK memajukan status efektif produsen. |
| Penerimaan | Commit consumer mendahului ACK, replay mengembalikan balasan identik, timeout/restart mempertahankan pending dan data durable, serta urutan lama dan lingkup salah ditolak. |
| Risiko dan kontrol | mTLS TLS 1.3 memeriksa CA/DNS/URI peer. Payload dicocokkan ke command produsen yang sudah diotorisasi. RLS dan kredensial setiap skema terpisah. Kunci kuis melewati kanal material privat. |
| Rencana dan pelaksanaan | Hasilkan binding, tambah identitas dan migrasi milik layanan, hubungkan publisher dan consumer, jalankan fixture aktual serta regresi historis, dan pulihkan stack. |

## Perubahan

- Binding protobuf/gRPC berada pada modul kontrak bersama. Form Schema menyediakan RPC material privat di 9082. Submission Engine menyediakan RPC ApplyCommand di 9083 dan kesiapan internal di 8083. Worker `form-publisher` berjalan terus dari outbox.
- Migrasi Form Schema 013 menambah fungsi lookup command terbatas. Migrasi Submission 001 menambah gerbang, snapshot versi immutable dan ledger. Consumer memakai advisory lock per form serta transaksi atomik. ACK tersimpan bersama ledger dan baru dikembalikan setelah commit.
- Profil isian v1/v2/v3 diterima setelah pemeriksaan dan kompilasi JSON Schema. Layout v3 harus cocok. Referensi skema eksternal ditolak. Konfigurasi kuis berdasarkan revisi sumber diambil melalui RPC privat dan disimpan di kolom privat consumer.
- Publisher mempertahankan ID/payload, lease, backoff dan pemeriksaan HMAC/urutan yang sudah tersedia. Status tertunda berakhir ketika ACK aktual lolos pemeriksaan.
- Gateway memakai resolusi upstream dinamis melalui DNS Docker. Uji awal menemukan 502 akibat alamat Form Schema terdahulu setelah container diganti. Perbaikan memakai shared upstream zone dan resolver. Uji regresi membuat ulang Form Schema serta memeriksa gateway tetap memakai container yang sama.

[Kontrak runtime](../../contracts/form-activation-r41a.md) · [IDL](../../contracts/proto/form_activation.proto)

## Verifikasi aktual

| Perintah | Hasil |
| --- | --- |
| `scripts/generate-activation.ps1` | PASS. Protoc resmi dibandingkan dengan digest rilis. Binding Go dan gRPC berhasil dihasilkan. |
| `scripts/setup-local.ps1` dan `scripts/compose.ps1 config --quiet` | PASS. Secret baru dan PKI pengembangan tersedia. Nama proyek tetap teman-dinamis. |
| `go test ./...` pada kontrak, Form Schema dan Submission | PASS. Uji produsen serta fixture portabel consumer untuk profil v1/v2 berjalan. Build image menjalankan uji modul yang sama. Profil v3 diverifikasi oleh uji stack aktual. |
| `scripts/compose.ps1 build form-schema-service submission-engine-service` dan startup melalui wrapper | PASS. Form Schema dan Submission menggunakan image baru serta migrasi aditif. Gateway dibangun kembali untuk perbaikan DNS. |
| `node scripts/smoke-r41a-activation.cjs` | PASS. gRPC aktual, penolakan tanpa sertifikat, penolakan URI peer salah, deadline, replay balasan identik, payload berbeda, isolasi entitas/unit, versi/ledger setelah restart, retry saat consumer berhenti, penolakan urutan lama, arsip tanpa versi, profil v1/v2/v3 dan material kuis privat. |
| `node scripts/smoke-r34-quiz.cjs` | PASS dengan publisher dihentikan selama uji historis. Hak privat, CAS, riwayat, restore dan proyeksi kuis tetap bekerja. |
| `node scripts/smoke-publication.cjs` | PASS. Harness lama menguji HMAC, lease/ACK kedaluwarsa, balasan salah versi/lingkup, konflik, idempotensi, versi immutable serta tutup/buka/arsip. GET status selama restart menunggu kesiapan layanan secara terbatas. |
| `go run golang.org/x/vuln/cmd/govulncheck@v1.8.0 ./...` pada Form Schema dan Submission | PASS pada pin akhir x/net 0.62.0. Kedua pemeriksaan melaporkan No vulnerabilities found. |
| `go test ./cmd/local-pki -count=1` pada kontrak | PASS. Setup ulang mempertahankan seluruh identitas, TLS dapat dimuat, dan set parsial memerlukan pemulihan. |
| Perbandingan digest data/secret, migrasi dan status Compose | PASS. Draf, ACL, versi, akun Super Admin, preferensi, revisi serta audit awal identik. Semua secret awal identik. Form Schema 013 dan Submission 001 aktif. Fixture bersih, lima layanan healthy dan publisher berjalan. |

Fixture besar memakai 20 pertanyaan kisi, masing-masing 100 baris × 100 kolom. Draf JSON tetap di bawah 256 KiB, sementara envelope tersimpan berukuran 8.475.600 byte. Pemasangan berhasil melalui gRPC. Batas wire 16 MiB dipakai untuk mengakomodasi ekspansi enum pada kompilasi matriks.

Versi terukur adalah Engine Server 29.9.3, Compose 5.7.1, Nginx 1.31.8, PostgreSQL 18.7 dan Go 1.27.4 pada host Windows/amd64. Kedua image aplikasi berikut memakai platform Linux/amd64. ID adalah identitas image lokal yang diperiksa melalui Docker, terpisah dari digest image base yang tetap dipin pada Dockerfile.

| Image lokal | ID |
| --- | --- |
| teman-dinamis-form-schema:local | `sha256:45bd604a6a5e8faa95fcb507247fc9b98336f9df91a7f9e95d657fba17f8a521` |
| teman-dinamis-submission-engine:local | `sha256:a5131f1711043173e810ec4d82fe8b55d5238a46160e39adfa6a401b89f6dc54` |

Runner aktual sengaja mengabaikan balasan pertama setelah consumer commit, lalu membuktikan replay menggunakan digest ACK yang sama dan hanya satu record ledger. Ini menguji keadaan balasan yang belum diterima produsen. Deadline sangat pendek diuji terpisah. Producer tetap pending sampai worker menerima dan menerapkan ACK.

Script menghentikan publisher pada bagian yang memerlukan kontrol urutan, lalu menghidupkannya kembali. Uji consumer berhenti membuktikan kode UNAVAILABLE, pending dan gerbang sebelumnya bertahan. Setelah consumer dinyalakan kembali, backoff menyelesaikan command. Replay publikasi lama setelah CLOSED mempertahankan gerbang CLOSED. Snapshot dengan kunci kuis tersimpan pada material privat dan marker kunci tetap absen dari proyeksi.

## Dependensi dan keamanan

grpc-go 1.85.0, protobuf-go 1.36.12 dan generator gRPC 1.6.2 dipin pada modul/tooling. Compiler distribusi protoc 36.2 melaporkan versi 7.36.2 pada header generator. Go, Compose, Nginx dan PostgreSQL tetap mengikuti pin blueprint.

Pemindaian awal govulncheck 1.8.0 menemukan dua advisori pada modul x/net 0.60.0 yang tidak dipanggil kedua layanan. Pin dinaikkan ke 0.62.0 beserta penyelesaian transitif go.sum, lalu dibangun dan diuji ulang. [GO-2026-6866](https://pkg.go.dev/vuln/GO-2026-6866) · [GO-2026-6860](https://pkg.go.dev/vuln/GO-2026-6860)

Kunci CA pengembangan berada di host. Container masing-masing hanya menerima identitasnya sendiri dan CA publik. Kunci CA tetap 0600. Direktori PKI host 0700 membatasi traversal, dan file secret layanan dapat dibaca UID container non-root melalui bind mount Compose. Sertifikat pengembangan berlaku satu tahun dan pembaruan dilakukan operator. Infrastruktur PKI produksi mengikuti R8.

## Cara mencoba

Buka formulir milik sendiri pada `http://127.0.0.1:18080`, simpan draf, lalu gunakan **Terbitkan → Terbitkan versi**. Setelah konfirmasi, status awal menunjukkan transisi tertunda. Publisher mengirim perintah dan status efektif diperbarui setelah ACK consumer. Perintah tutup, buka kembali dan arsip memakai jalur yang sama.

## Handoff

**R4.1a lulus lokal dan R4.1b siap dimulai.** R4.1b membangun halaman responden, transaksi penerimaan, kuota dan tanda terima menggunakan snapshot serta kunci transaksi per form yang sama. Eksekusi penilaian kuis mengikuti R5. Private grading tidak tersedia pada endpoint browser peserta.

Protected CI, UAT dan deployment produksi belum dijalankan. Workflow CI menambahkan runner aktual setelah regresi historis, dengan publisher dihentikan selama harness. Workspace tidak menyediakan metadata Git untuk SHA.
