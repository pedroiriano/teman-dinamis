# Kartu kerja R4.1b

| Elemen | Pelaksanaan |
| --- | --- |
| Tujuan | Responden membuka versi publik efektif, mengisi, mengirim satu jawaban dan memperoleh receipt durable. |
| Lingkup | Submission HTTP/SQL, kontrak validator Go bersama, renderer/shell React, gateway, setup secret, runner dan workflow CI. IAM serta hak pemilik tetap dipertahankan. |
| Penerimaan | Validasi server, versi lama/lingkup salah ditolak, satu commit untuk kuota terakhir, replay sama setelah tutup/restart/lintas bulan, error mempertahankan isian, keyboard ponsel. |
| Risiko | API publik, RLS, migrasi, kebocoran grading, pengiriman ganda dan retensi ledger. Pengembangan hanya memakai fixture sintetis. |
| Rencana | Periksa produsen/consumer → pakai validator kanonis → migrasi aditif → transaksi intake → renderer bersama → uji actual HTTP/browser → periksa data lama → dokumentasi. |
| Verifikasi | Build dan uji modul Go, fixture profil v1/v2/v3, runner `smoke-r41b-intake.cjs`, govulncheck dua modul, checksum data/secret lama dan kesiapan stack. |
| Handoff | [Bukti aktual](BUKTI-R4.1b.md), [kontrak](../../contracts/submission-intake-r41b.md). R4.2 aset privat berikutnya. Protected CI/UAT/produksi belum dijalankan. |
