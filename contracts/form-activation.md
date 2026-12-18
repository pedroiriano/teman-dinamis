# Kontrak aktivasi td.activation.v1

Pemilik perintah adalah Form Schema dan pemilik gerbang efektif adalah Submission Engine. R4.1a menyediakan binding, client/server gRPC dengan mTLS, consumer durable dan publisher aktual. F2.3 tetap menyediakan harness historis produsen. [IDL gRPC](proto/form_activation.proto) · [Kontrak runtime R4.1a](form-activation-r41a.md)

## Identitas dan payload

| Field | Makna |
| --- | --- |
| protocol | Selalu `td.activation.v1`; versi lain ditolak. |
| command_id | UUID satu perintah; retry mempertahankan ID dan payload. |
| form_id, entity_id, unit_id | Identitas formulir dan lingkup. Unit kosong berarti lingkup entitas. |
| sequence | Int64 positif, bertambah monoton per formulir untuk setiap aktivasi/tutup/buka/arsip. |
| version, version_hash | Nomor versi dan identitas hash opaque dari snapshot privat immutable yang diterbitkan produsen. Consumer menyimpan dan menggemakannya; hash bukan hasil perhitungan ulang proyeksi publik. Versi 0/hash kosong hanya untuk arsip tanpa versi. |
| status | Target `PUBLISHED`, `CLOSED` atau `ARCHIVED`. |
| correlation_id | UUID permintaan pengelola, menghubungkan audit dengan perintah. |
| settings | Mode akses, opt-in indeks, zona, waktu absolut RFC3339 dan kuota dari snapshot versi tujuan. |
| projection | Judul, deskripsi, field dan compiled schema. Tidak memuat PIC, pelaku persetujuan, catatan review atau kunci sumber API opsi. |

Pada protobuf, settings/projection diserialisasi ke `settings_json`/`projection_json`. Pada harness HTTP sintetis, keduanya berupa objek JSON. ID, urutan dan maknanya sama. Pengujian wire gRPC aktual memakai runner R4.1a, sedangkan bukti F2.3 mencatat hasil harness pada fase tersebut.

Sejak R3.4, proyeksi memuat `mode:FORM/SURVEY/QUIZ` dan menyaring skor opsi warisan. R4.1a mengambil material versi dan konfigurasi kuis melalui RPC privat, lalu memasangnya pada snapshot consumer. Kemampuan penilaian peserta mengikuti R5. [Kontrak kuis](form-quiz-r34.md)

Perintah tutup/arsip memuat snapshot lengkap versi tujuan bila tersedia. Consumer dapat mengejar urutan terbaru tanpa terlebih dahulu membuka versi yang perintah terbitnya terlambat. Status terbit tetap tunduk pada jadwal/kuota/akses; ACK pemasangan versi tidak berarti formulir menerima respons di luar jadwal.

## ACK dan konsistensi

ACK membawa kembali `protocol, command_id, form_id, entity_id, unit_id, sequence, version, version_hash, status`, ditambah `result` dan `signature`. Hanya `result: APPLIED` untuk identitas yang tepat dapat memajukan status efektif.

Tanda tangan ACK adalah HMAC-SHA256 hex atas UTF-8 gabungan field berikut, dipisahkan LF tanpa LF terakhir:

```text
protocol
command_id
form_id
entity_id
unit_id
sequence (desimal)
version (desimal)
version_hash
status
result
```

Kunci aktivasi berbeda dari kunci IAM. Jangan mencetak nilainya. Pada harness, header `X-TD-Signature` permintaan menandatangani seluruh badan JSON mentah dengan kunci yang sama. Integrasi gRPC F3 wajib memakai identitas layanan dan kanal yang terlindungi; HTTP harness tidak menjadi endpoint produksi.

Produsen mengunci draf → workflow → command, memeriksa lease, status PENDING dan kecocokan terhadap perintah terkini. Pembaruan status efektif dan penandaan ACKED satu transaksi. ACK bertanda tangan salah, identitas/versi/lingkup berbeda, penolakan, lease kedaluwarsa atau urutan yang telah didahului tidak mengubah status efektif.

Consumer F3 wajib:

1. Memeriksa identitas layanan, lingkup, protokol, snapshot serta pasangan `x-schema-version`/`x-domain-validation` pada `projection.compiled_schema`. Tolak pasangan yang tidak didukung sebelum menyimpan gerbang efektif atau mengirim ACK APPLIED. Pada profil v3, `projection.layout` harus cocok dengan `x-layout`. [Profil v1/v2](schema/r32.md) · [Profil v3](form-layout-r33.md)
2. Menyimpan nomor urut terakhir, snapshot lokal dan ledger command ID secara durable. Command identik yang sudah diterapkan mengembalikan ACK yang sama; identitas sama dengan payload berbeda ditolak.
3. Menerapkan hanya urutan yang lebih tinggi. Urutan lama tidak membuka kembali formulir. Urutan lebih tinggi dapat melompati perintah yang telah didahului karena payload membawa keadaan lengkap.
4. Memasang perubahan gerbang dan ledger secara atomik, serta menyerialisasikannya terhadap transaksi penerimaan respons. ACK APPLIED diberikan sesudah commit.

## Outbox dan retry

Snapshot versi, target workflow, command dan jurnal permintaan pengelola disimpan pada transaksi yang sama. Status efektif tidak berubah ketika enqueue berhasil. Request ID pengelola bersifat idempoten per formulir dan aktor; payload/tindakan berbeda pada ID yang sama memberi 409. Izin terkini tetap diperiksa sebelum replay.

Claim memakai `FOR UPDATE SKIP LOCKED`, satu item, lease acak 10 detik. Retry mempertahankan command ID/payload, dengan jeda 2, 4, 8, 16, 32 lalu maksimal 60 detik. Retry hanya memilih item yang sudah jatuh tempo. Hilangnya proses membuat lease dapat direbut setelah kedaluwarsa. Data antrean disimpan di PostgreSQL.

Sejak R1.2, claim dan penerapan ACK memerlukan `owner_authorized=true` pada command. Migrasi 006 mengisi penanda untuk command lama hanya jika audit sesuai formulir, aktor pemilik, korelasi, aksi, serta urutan. Lease command yang belum terbukti dicabut. Pemilik dapat menggantinya dengan tindakan baru berdasarkan keadaan efektif. [Kontrak publikasi mandiri](form-publication-r12.md)

Tutup/arsip menandai perintah tertunda sebelumnya SUPERSEDED. Penerbitan versi baru dan buka kembali menunggu ACK sebelumnya. Status permintaan tetap terpisah dari status efektif saat belum ada consumer, timeout, koneksi putus atau ACK invalid. Command ACKED tidak dikirim ulang; balasan duplikat tidak mengulang perubahan efektif.

Kode kegagalan yang disimpan dibatasi: UNAVAILABLE, INVALID_RESPONSE, BAD_SIGNATURE, MISMATCHED_ACK, REJECTED. Detail jaringan atau secret tidak disalin ke audit/UI.

## Harness terisolasi F2.3

Service Compose profil `ops`, `form-dispatch`, menjalankan `-dispatch-once -dispatch-entity <UUID-fixture>`. Endpoint `FORM_TEST_CONSUMER_URL` wajib HTTP lokal/host Docker dan entitas wajib eksplisit. Satu eksekusi menangani paling banyak satu command pada entitas tersebut.

Server Form Schema normal melayani API pengelola dan material gRPC privat. Worker `form-publisher` mengirim outbox ke Submission Engine, sementara ACK berasal dari consumer setelah commit. Harness dijalankan melalui profil ops secara terpisah.

`scripts/smoke-publication.cjs` membuka consumer sintetis sementara, menandatangani balasan, mensimulasikan kegagalan dan membersihkan datanya. Runner Linux mendapat override host-gateway khusus harness. Hentikan publisher selama uji historis dan pulihkan setelahnya. Verifikasi layanan aktual memakai `scripts/smoke-r41a-activation.cjs`.
