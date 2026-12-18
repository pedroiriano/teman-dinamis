# Catatan titik henti F2.3 lama

**Historis, kebijakan produk diganti edisi 3.0.** Catatan ini merangkum artefak/log dari pekerjaan sebelumnya; tidak menjalankan ulang atau menyatakan rancangan v3 lulus.

Source F2.3 lama tersedia: publication_model/store, version_diff, dispatch, panel UI, migrasi 003/004 serta skrip smoke-publication, migration, browser dan fixture. Log lokal yang ditemukan mencatat PASS API workflow/versi/outbox, ACK sintetis, backfill legacy, browser 390x844 dan regresi IAM. Foto/hasil ukur terdahulu tersimpan pada direktori bukti-f23.

Pengujian tersebut memakai approval policy lama serta consumer HTTP sintetis pada profil ops, bukan mesin submit gRPC aktual. Rancangan pemilik yang baru mengganti review/approve dengan publikasi mandiri. Oleh sebab itu F2.3 lama tidak diberi label selesai untuk v3; lanjut dari R1.1 dan gunakan kembali bagian versi/outbox yang sesuai.

Tidak ada SHA commit/CI remote baru pada catatan ini. [Status dan peta perubahan](PETA-PERUBAHAN-V3.md) · [Fase aktif](FASE.md).
