# Kartu tugas F2.3

| Elemen | Isi aktual |
| --- | --- |
| Tujuan | Pengelola menjalankan peninjauan, persetujuan revisi, pembentukan versi terbit, pembandingan, tutup/buka dan arsip dengan status efektif yang menunggu ACK. |
| Lingkup | Form Schema, UI React, migrasi 003/004, kontrak IAM yang sudah ada, kontrak aktivasi, producer harness terpisah, skrip dan CI. Tidak ada implementasi mesin penerimaan/unggahan/SSO nyata. |
| Penerimaan | Revisi stale ditolak, persetujuan batal saat edit, versi immutable, RLS seluruh endpoint, command/outbox atomik, ACK salah/lama tidak mengaktifkan state usang, retry/restart, keyboard/ponsel dan regresi F2.2. |
| Risiko/kontrol | Izin persetujuan terpisah; snapshot/envelope/audit tidak dapat dimutasi runtime; lease/urutan diperiksa; sumber ACK autentik; backfill memakai migrator karena FORCE RLS; fixture dibatasi UUID dan dibersihkan. |
| Rencana terlaksana | Temukan kontrak → model/transisi → migrasi/snapshot/outbox → panel UI → uji unit/API/browser → perbaikan backfill, pemilihan lingkup dan render ulang → bukti/handoff. |
| Verifikasi | [Bukti F2.3](BUKTI-F2.3.md), [kontrak HTTP](../../contracts/form-schema-http.md), [aktivasi](../../contracts/form-activation.md), [ADR](../arsitektur/ADR-0004-peninjauan-publikasi-outbox.md). |
| Handoff | F3.1 menghubungkan gRPC/consumer aktual dan validasi respons. Token/SSO/indeks tetap belum aktif. Keputusan kebijakan data nyata serta hasil CI remote/UAT tidak dianggap lulus dari tes lokal. |
