# Kontrak sepuluh tipe F2.2

Kontrak ini mendokumentasikan profil lama. Untuk kategori tambahan, varian durasi dan negosiasi profil, lihat [kontrak R3.2](r32.md).

Registry kanonis adalah [registry.json](../../services/form-schema-service/internal/schema/registry.json). Go meng-embed berkas tersebut; React mengimpor berkas yang sama. Definisi memuat pengenal, label Indonesia, kontrol yang diizinkan dan default. Tidak ada registry salinan pada UI.

[Fixture portabel](../../services/form-schema-service/internal/schema/testdata/f22.json) memuat draf sepuluh tipe dan sebelas suite dengan contoh valid, batas, invalid, serta hasil `compiled_schema` Draft 2020-12. Berkas JSON dapat dikonsumsi layanan lain tanpa mengimpor paket `internal` Form Schema. Lokasi fixture mengikuti konteks build layanan pemilik. `TestPortableFixtures` membandingkan hasil compiler dengan artefak tersebut dan menjalankan setiap jawaban.

## Bentuk skema

Draf memiliki 1–100 `fields`. Setiap field memiliki UUID `id`, `type`, `label`, `required`, `config`, serta `options`, `rows`, `columns` atau `condition` bila sesuai tipe. ID field, opsi, baris dan kolom unik pada satu formulir. ID tetap ketika label, skor, grup atau posisi berubah. Mengganti tipe memerlukan field dengan ID baru. Field yang dihapus tetap ada pada snapshot revisi terdahulu.

| Tipe | Konfigurasi | Representasi jawaban untuk konsumen F3 |
| --- | --- | --- |
| `text_short` | Petunjuk, penyamaran, panjang, format biasa/email/NIK16/NIP18/telepon Indonesia/HTTP(S)/alfanumerik/digit/pola khusus | String; identitas digit tidak diubah menjadi angka. |
| `text_long` | Petunjuk, minimum/maksimum karakter dan kata, textarea berkembang | String teks biasa. HTML tidak dieksekusi. |
| `select_combo` | Tunggal/jamak, pencarian, grup, batas jumlah, sumber API terdaftar | ID opsi; atau array ID unik pada mode jamak. |
| `radio_group` | Vertikal/horizontal/grid, skor opsi, opsi lainnya | ID opsi atau objek `{"other":"teks"}` jika diaktifkan. |
| `checkbox_group` | Batas jumlah, pilih/batalkan semua | Array ID opsi unik. |
| `number_currency` | Minimum/maksimum, kelipatan positif, presisi 0–6, IDR | JSON number yang lolos kelipatan serta presisi. Konsumen Go wajib mempertahankan token desimal dengan `UseNumber`, lalu memakai desimal/NUMERIC saat menyimpan uang pada F3. Preview memakai angka JS; belum menyimpan transaksi uang. |
| `datetime_picker` | date/time/datetime, rentang, zona IANA, tanggal/hari diblokir | `YYYY-MM-DD`, `HH:mm`, atau objek `{date,time,timezone}` yang mempertahankan zona IANA. |
| `rating_scale` | 1–5/1–10, angka/bintang, label kutub | Integer 1 hingga batas skala. |
| `file_attachment` | MIME PDF/PNG/JPEG/DOCX/XLSX, jumlah 1–20, ukuran 1–100 MiB per berkas | Array referensi `{id,name,mime,size}`. Pada F2.2 hanya konfigurasi dan preview nonaktif; referensi bukan bukti berkas sudah dipindai. |
| `matrix_grid` | Baris/kolom ber-ID, wajib per baris | Objek ID baris → ID kolom. `rows[].required` default true; false membolehkan baris itu tidak hadir. |

Label maksimal 300 karakter, label opsi/baris/kolom 200, grup 100. Setiap daftar maksimal 100 item. Batas teks hingga 100.000 karakter/20.000 kata. Skema menolak batas terbalik, ID ganda, properti asing, tipe/kontrol yang tidak sesuai dan batas nol yang bertentangan dengan wajib isi. Pola khusus memakai subset regex yang disetujui: tanpa lookaround/flag inline, serta tanpa pengulangan bertingkat atau alternatif di dalam pengulangan. Tujuannya mencegah backtracking berbahaya pada peramban.

## Kondisi dan hasil kompilasi

`condition = {field_id, operator, value?}`. Operator: `not_empty`, `equals`, `not_equals`, `contains`. `contains` memerlukan sumber pilihan jamak dan ID opsi yang sah. Perbandingan tunggal hanya untuk tipe skalar; nilainya harus lolos aturan sumber. Referensi di luar skema, referensi diri, dan siklus ditolak dengan 422.

Compiler menghasilkan `properties`, batas tipe, enum ID, `required`, `uniqueItems`, `multipleOf`, `format`, `additionalProperties:false`, dan aturan `if/then/else`. Field wajib bersyarat hanya wajib ketika kondisi aktif. Jawaban field tersembunyi ditolak. Rantai kondisi mengikuti ketiadaan nilai sumber. Preview membuang nilai yang menjadi tersembunyi.

**Profil validasi lengkap adalah JSON Schema + aturan domain `teman-dinamis/1`.** Aktifkan assertion `format`, bukan hanya anotasi. `x-domain-validation`, `x-field-type` dan `x-config` memberitahukan aturan tambahan: teks wajib tidak boleh hanya whitespace; hitungan kata mengikuti Unicode White_Space; URL memerlukan host HTTP(S); rentang/hari/tanggal terblokir dan validitas waktu lokal zona IANA diperiksa; ID referensi berkas tidak boleh ganda. JSON Schema standar sendiri tidak membuktikan aturan kalender, hitungan kata atau keadaan penyimpanan berkas.

Implementasi referensi ada pada `compiler.go: ValidateAnswers` dalam layanan pemilik. Konsumen berikutnya menerapkan kontrak yang sama menggunakan fixture portabel; jangan mengimpor `internal` layanan lain. F3 harus memeriksa izin dan status berkas privat yang sudah dikarantina/dipindai, ukuran/MIME aktual, kepemilikan referensi serta snapshot formulir yang sedang diisi.

## Sumber opsi API

Operator dapat menetapkan variabel `FORM_OPTION_SOURCES` berisi JSON:

```json
{"catalog-key":{"url":"https://contoh.invalid/options","entity_id":"UUID-entitas","unit_id":"UUID-unit-atau-string-kosong"}}
```

Contoh di atas merupakan format, bukan endpoint aktif. Kunci harus cocok persis dengan entitas dan unit permintaan yang sudah diotorisasi IAM. Kosong pada unit berarti lingkup entitas, bukan semua unit. Tidak ada sumber terdaftar secara default. UI mengirim kunci, bukan URL. Endpoint harus HTTPS, tanpa userinfo/fragment; redirect tidak diikuti. Timeout 3 detik dan badan jawaban dibatasi 256 KiB. Operator bertanggung jawab atas endpoint, kebijakan egress dan klasifikasi data.

Jawaban sumber berupa `{"options":[{"id":"UUID-stabil","label":"Label","group":"opsional"}]}`, maksimal 100 opsi. ID wajib berasal dari sumber dan disimpan bersama snapshot; label/grup bukan identitas. Opsi yang hilang membuat referensi kondisional tidak sah dan penyimpanan ditolak. Sumber tidak tersedia tidak menimpa draf. Duplikasi membekukan opsi sebagai daftar mandiri dengan ID baru serta mengosongkan `option_source`.

## Pembaruan artefak fixture

Hanya saat kontrak sengaja berubah, jalankan dari direktori Form Schema:

```powershell
$env:GOTOOLCHAIN='go1.27.4'
$env:TD_UPDATE_SCHEMA_FIXTURES='1'
go test ./internal/forms -run TestPortableFixtures -count=1
Remove-Item Env:TD_UPDATE_SCHEMA_FIXTURES
go test ./...
```

Tinjau perubahan JSON yang dihasilkan. Uji biasa tidak menulis fixture.
