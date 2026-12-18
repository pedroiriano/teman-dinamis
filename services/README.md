# Katalog layanan Go

IAM, Form Schema dan aktivasi Submission Engine telah diimplementasikan lokal. Publisher outbox gRPC dan kanal material privat mengikuti [kontrak R4.1a](../contracts/form-activation-r41a.md). Halaman responden publik, penerimaan atomik, kuota dan receipt lulus lokal R4.1b; [kontrak intake](../contracts/submission-intake-r41b.md). Aset privat serta mode token/SSO mengikuti R4.2/R4.3.

| Folder layanan | REST / internal | Menulis | Konsumen utama |
| --- | --- | --- | --- |
| `iam-rbac-service/` | 8081 / gRPC 9081 | Pengguna, entitas, unit, penugasan dan kebijakan | Gateway serta pengelola sumber daya |
| `form-schema-service/` | 8082 / gRPC 9082 | Draf, snapshot versi, keputusan publikasi | Web dan mesin submit |
| `submission-engine-service/` | 8083 / gRPC 9083 | Gerbang versi efektif, kuota, ledger, respons, verifikasi dan outbox | Proyeksi Analytics serta Audit |
| `analytics-aggregation-service/` | 8084 / gRPC 9084 | Proyeksi agregat, job ekspor, waktu batas data | Dua dasbor dan ekspor berizin |
| `notification-audit-service/` | 8085 / SSE 8085 | Audit, status notifikasi dan upaya kirim webhook | Pengelola dan pelanggan yang berwenang |

Pemilik respons memeriksa izin verifikasi sebelum merekam keputusan operator. Analytics menerapkan event verifikasi ke proyeksinya. Audit mencatat pelaku dan aksi. Tulis data pada transaksi milik satu layanan, lalu publikasikan melalui outbox. Jika beberapa layanan berada pada satu cluster PostgreSQL, pisahkan kepemilikan skema dan kredensial tulis. Gunakan [kontrak](../contracts/README.md) untuk perubahan lintas batas.
