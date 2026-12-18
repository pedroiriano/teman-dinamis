package form

import (
	"slices"
	"testing"
)

func TestEvaluatePDPDetectionAndOverrides(t *testing.T) {
	idNIK := "01950000-0000-7000-8000-000000000001"
	idHealth := "01950000-0000-7000-8000-000000000002"
	idFalsePos := "01950000-0000-7000-8000-000000000003"
	idNormal := "01950000-0000-7000-8000-000000000004"

	fields := []Field{
		{ID: idNIK, Type: "text_short", Label: "Identitas", Config: Config{Format: "nik16"}},
		{ID: idHealth, Type: "text_long", Label: "Riwayat Penyakit dan Diagnosis"},
		{ID: idFalsePos, Type: "text_short", Label: "Kontak Email Panitia Acara"},
		{ID: idNormal, Type: "text_short", Label: "Saran Perbaikan Layanan"},
	}

	// Override pada format eksplisit nik16 wajib ditolak.
	err := ValidatePDPMetadata(fields, nil, []PDPOverride{
		{FieldID: idNIK, Classification: PDPClassNone, Reason: "Alasan pengecualian yang cukup panjang tetapi formatnya nik16."},
	})
	if err == nil {
		t.Fatal("override pada format nik16 seharusnya ditolak")
	}

	// Override dengan alasan < 20 karakter wajib ditolak.
	err = ValidatePDPMetadata(fields, nil, []PDPOverride{
		{FieldID: idFalsePos, Classification: PDPClassNone, Reason: "Terlalu pendek"},
	})
	if err == nil {
		t.Fatal("override dengan alasan < 20 karakter seharusnya ditolak")
	}

	decl := &PDPDeclaration{
		Purpose:        "Pendaftaran layanan kesehatan daerah Pemkot Depok",
		LegalBasis:     "CONSENT",
		RetentionDays:  90,
		ControllerUnit: "Dinas Kesehatan",
		PrivacyContact: "ppid@depok.go.id",
	}
	overrides := []PDPOverride{
		{FieldID: idFalsePos, Classification: PDPClassNone, Reason: "Hanya menampung alamat surel resmi unit kerja, bukan data pribadi warga."},
	}
	if err := ValidatePDPMetadata(fields, decl, overrides); err != nil {
		t.Fatalf("metadata PDP sah ditolak: %v", err)
	}

	res := EvaluatePDP(fields, decl, overrides, "")
	if !res.HasPDPFields || res.HighestClass != PDPClassSpecific {
		t.Fatalf("hasil klasifikasi salah: %+v", res)
	}
	if !slices.Contains(res.RequiredCapabilities, "pdp:collect:general") || !slices.Contains(res.RequiredCapabilities, "pdp:collect:specific") {
		t.Fatalf("kapabilitas wajib tidak lengkap: %v", res.RequiredCapabilities)
	}
	if !res.DeclarationComplete || res.Notice == nil || !ValidPDPNotice(res.Notice) {
		t.Fatalf("deklarasi dan notice seharusnya valid: %+v", res)
	}

	// Pastikan field yang di-override berstatus EffectiveClass=NONE.
	foundOverridden := false
	for _, f := range res.Findings {
		if f.FieldID == idFalsePos && f.Overridden && f.EffectiveClass == PDPClassNone {
			foundOverridden = true
		}
	}
	if !foundOverridden {
		t.Fatal("override false-positive tidak diterapkan pada finding")
	}
}

func TestEvaluatePDPNonPDPForm(t *testing.T) {
	fields := []Field{
		{ID: "01950000-0000-7000-8000-000000000010", Type: "text_short", Label: "Unit Kerja"},
		{ID: "01950000-0000-7000-8000-000000000011", Type: "rating_scale", Label: "Penilaian Kepuasan Layanan"},
	}
	res := EvaluatePDP(fields, nil, nil, "")
	if res.HasPDPFields || res.HighestClass != PDPClassNone || !res.DeclarationComplete || res.Notice != nil {
		t.Fatalf("formulir non-PDP seharusnya bersih: %+v", res)
	}
}


func TestExtensionV4BlocksAndPDPTriggers(t *testing.T) {
	min0, max100, step1 := 0.0, 100.0, 1.0
	maxTags := 5
	fields := []Field{
		{ID: "01950000-0000-7000-8000-000000000021", Type: "toggle", Label: "Aktif", Required: true},
		{ID: "01950000-0000-7000-8000-000000000022", Type: "counter", Label: "Jumlah", Required: true, Config: Config{Min: &min0, Max: &max100, Step: &step1}},
		{ID: "01950000-0000-7000-8000-000000000023", Type: "tags", Label: "Tag", Required: true, Config: Config{MaxChoices: &maxTags}},
		{ID: "01950000-0000-7000-8000-000000000024", Type: "slider", Label: "Skor", Required: true, Config: Config{Min: &min0, Max: &max100, Step: &step1}},
		{ID: "01950000-0000-7000-8000-000000000025", Type: "address", Label: "Domisili", Required: true},
		{ID: "01950000-0000-7000-8000-000000000026", Type: "unique_numbering", Label: "Nomor", Config: Config{Prefix: "REG", Padding: 5}},
		{ID: "01950000-0000-7000-8000-000000000027", Type: "code_scanner", Label: "QR", Required: true},
		{ID: "01950000-0000-7000-8000-000000000028", Type: "gps_location", Label: "Lokasi", Required: true},
		{ID: "01950000-0000-7000-8000-000000000029", Type: "audio", Label: "Rekaman", Config: Config{MIMETypes: []string{"audio/webm"}, MaxFiles: 1, MaxBytes: 1024 * 1024}},
	}
	compiled, err := Compile(fields)
	if err != nil {
		t.Fatalf("compile teman-dinamis/4 failed: %v", err)
	}
	answers := map[string]any{
		fields[0].ID: true,
		fields[1].ID: 5,
		fields[2].ID: []any{"Depok", "Layanan"},
		fields[3].ID: 50,
		fields[4].ID: map[string]any{"street": "Jl. Margonda", "kota": "Kota Depok", "postal_code": "16431"},
		fields[6].ID: "QR-001",
		fields[7].ID: map[string]any{"lat": -6.4, "lng": 106.8},
	}
	if err := ValidateAnswers(fields, compiled, answers); err != nil {
		t.Fatalf("valid answers for teman-dinamis/4 rejected: %v", err)
	}
	res := EvaluatePDP(fields, nil, nil, "")
	if !res.HasPDPFields || res.HighestClass != PDPClassSpecific {
		t.Fatalf("expected PII_SPECIFIC due to audio block, got %+v", res)
	}
	// Pastikan address, gps_location, dan audio tidak dapat di-override ke NONE.
	for _, f := range res.Findings {
		if f.Overridable {
			t.Fatalf("structural extension block %s must not be overridable", f.PatternCode)
		}
	}
}
