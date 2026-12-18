package forms

import "fmt"

// Template bawaan adalah definisi produk, tanpa baris demo, data peserta,
// aset, atau nilai. Struktur daftar hadir dan kuis memakai registry aktif.
var builtInTemplates = []formTemplate{
	preset("blank", "Formulir kosong", "Mulai dengan satu pertanyaan dan sesuaikan isinya.", "FORM",
		templateField("text_short", "Pertanyaan tanpa judul", false)),
	preset("service-survey", "Survei layanan Depok", "Kumpulkan penilaian dan usulan atas layanan yang digunakan.", "SURVEY",
		templateField("text_short", "Layanan yang digunakan", true),
		templateField("rating_scale", "Kepuasan terhadap layanan", true),
		templateField("text_long", "Saran perbaikan", false)),
	preset("registration", "Pendaftaran kegiatan", "Catat peserta dan pilihan sesi kegiatan.", "REGISTRATION",
		templateField("text_short", "Nama peserta", true),
		templateField("text_short", "Unit atau instansi", true),
		templateChoice("Sesi yang dipilih", "Sesi pagi", "Sesi siang")),
	preset("attendance", "Daftar hadir kegiatan", "Susun daftar hadir berdasarkan peserta, unit, dan tanggal kegiatan.", "ATTENDANCE",
		templateField("text_short", "Nama peserta", true),
		templateField("text_short", "Unit atau instansi", true),
		templateField("text_short", "Nama kegiatan", true),
		Field{Type: "datetime_picker", Label: "Tanggal kehadiran", Required: true, Config: Config{Mode: "date"}},
		templateChoice("Konfirmasi kehadiran", "Hadir", "Hadir sebagai perwakilan"),
		templateField("signature", "Tanda tangan kehadiran", true)),
	preset("evaluation", "Evaluasi kegiatan", "Ukur manfaat kegiatan dan kumpulkan masukan peserta.", "EVALUATION",
		templateField("text_short", "Nama kegiatan", true),
		templateField("rating_scale", "Manfaat kegiatan", true),
		templateField("text_long", "Masukan untuk kegiatan berikutnya", false)),
	preset("quiz", "Kuis pengetahuan", "Mulai dengan contoh pertanyaan pilihan dan uraian singkat.", "QUIZ",
		templateChoice("Apa langkah pertama saat menerima permintaan layanan?", "Memahami kebutuhan pemohon", "Menutup permintaan", "Mengabaikan keterangan"),
		templateField("text_short", "Sebutkan satu contoh informasi layanan yang perlu tersedia.", true),
		templateField("text_long", "Jelaskan cara menyampaikan tindak lanjut kepada pemohon.", true)),
	preset("data-collection", "Pendataan wilayah", "Kumpulkan data dasar untuk pemutakhiran informasi wilayah.", "DATA_COLLECTION",
		templateField("text_short", "Wilayah pendataan", true),
		templateField("text_short", "Objek yang didata", true),
		templateField("text_long", "Catatan pendataan", false)),
	preset("complaint", "Pengaduan layanan", "Catat kategori, lokasi, dan kronologi pengaduan.", "COMPLAINT",
		templateChoice("Kategori pengaduan", "Layanan administrasi", "Sarana dan prasarana", "Lainnya"),
		templateField("text_short", "Lokasi kejadian", true),
		templateField("text_long", "Kronologi pengaduan", true)),
}

func templateField(kind, label string, required bool) Field {
	return Field{Type: kind, Label: label, Required: required}
}

func templateChoice(label string, labels ...string) Field {
	field := templateField("radio_group", label, true)
	for _, option := range labels {
		field.Options = append(field.Options, Option{Label: option})
	}
	return field
}

func preset(key, title, description, purpose string, fields ...Field) formTemplate {
	// ID preview stabil dalam setiap template. Instansiasi selalu
	// membuat ID baru di ruang formulir yang dibuat.
	index := 0
	next := func() string {
		index++
		return fmt.Sprintf("00000000-0000-4000-8000-%012x", index)
	}
	for i := range fields {
		fields[i].ID = next()
		for j := range fields[i].Options {
			fields[i].Options[j].ID = next()
		}
		// Terapkan default registry untuk preview yang sama dengan draf.
		if err := validateField(&fields[i]); err != nil {
			panic("invalid product template " + key + ": " + err.Error())
		}
	}
	return formTemplate{
		templateSummary: templateSummary{ID: "builtin-" + key, Title: title, Description: description, Purpose: purpose, Audience: "BUILTIN"},
		Fields:          fields,
	}
}
