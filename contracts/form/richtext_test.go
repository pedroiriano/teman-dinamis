package form

import (
	"strings"
	"testing"
)

func TestValidateRichTextSafeAndXSSRejected(t *testing.T) {
	validSamples := []string{
		"# Ringkasan Kegiatan\n\nIni **tebal**, *miring*, dan `kode`.\n\n- Poin satu\n- Poin dua\n\n> Kutipan resmi.\n\nLihat [Portal Depok](https://depok.go.id).",
		"Paragraf biasa tanpa pemformatan khusus. Angka 5 < 10 dan 20 > 15 tetap aman.",
	}
	for _, sample := range validSamples {
		if err := ValidateRichText(sample); err != nil {
			t.Fatalf("expected valid rich text, got error: %v", err)
		}
	}

	maliciousSamples := []string{
		"<script>alert(1)</script>",
		`<img src="x" onerror="alert(1)">`,
		`<svg onload="fetch('https://evil.invalid')">`,
		`<iframe src="https://evil.invalid"></iframe>`,
		`<a href="https://depok.go.id">HTML link</a>`,
		`Klik [sini](javascript:alert(1))`,
		`Klik [sini](data:text/html,<script>alert(1)</script>)`,
		`Klik [sini](http://insecure.invalid/page)`,
		`Teks dengan onclick=alert(1)`,
		`<!-- komentar html -->`,
	}
	for _, bad := range maliciousSamples {
		if err := ValidateRichText(bad); err == nil {
			t.Fatalf("expected XSS/HTML payload rejected: %q", bad)
		}
	}
}

func TestValidateNotOutOfScopeBlocks(t *testing.T) {
	for _, blocked := range []string{"nfc_reader", "live_tracking", "payment_gateway", "database_query", "get_data_from_database"} {
		err := ValidateNotOutOfScope(blocked)
		if err == nil || !strings.Contains(err.Error(), "BLOCK_OUT_OF_SCOPE") {
			t.Fatalf("expected BLOCK_OUT_OF_SCOPE for %q, got %v", blocked, err)
		}
	}
	for _, allowed := range []string{"text_short", "rich_text", "gps_location", "audio"} {
		if err := ValidateNotOutOfScope(allowed); err != nil {
			t.Fatalf("expected %q allowed, got %v", allowed, err)
		}
	}
}

func TestCompileAndValidateRichTextField(t *testing.T) {
	maxLen := 5000
	maxWords := 500
	fields := []Field{{
		ID:       "11111111-1111-4111-8111-111111111111",
		Type:     "rich_text",
		Label:    "Uraian Laporan",
		Required: true,
		Config:   Config{MaxLength: &maxLen, MaxWords: &maxWords},
	}}
	compiled, err := Compile(fields)
	if err != nil {
		t.Fatalf("compile rich_text failed: %v", err)
	}
	if !strings.Contains(string(compiled), `"teman-dinamis/4"`) {
		t.Fatalf("expected teman-dinamis/4 profile, got %s", string(compiled))
	}
	if err := ValidateAnswers(fields, compiled, map[string]any{
		fields[0].ID: "## Laporan\n- **Status**: selesai\n- Tautan [Resmi](https://depok.go.id)",
	}); err != nil {
		t.Fatalf("expected safe markdown accepted, got %v", err)
	}
	if err := ValidateAnswers(fields, compiled, map[string]any{
		fields[0].ID: "<script>alert(1)</script>",
	}); err == nil {
		t.Fatal("expected XSS payload rejected by ValidateAnswers")
	}
}
