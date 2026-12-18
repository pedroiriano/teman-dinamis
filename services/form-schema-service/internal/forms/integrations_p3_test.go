package forms

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync/atomic"
	"testing"

	shared "teman-dinamis/contracts/form"
)

func TestP3SSRFPrivateIPAndAllowlistGuards(t *testing.T) {
	ssrfAllowLoopbackForTest = false
	for _, rawIP := range []string{
		"127.0.0.1", "10.0.0.5", "172.16.0.1", "192.168.1.10",
		"169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fc00::1", "fe80::1",
	} {
		if !isBlockedSSRFAddr(netip.MustParseAddr(rawIP)) {
			t.Fatalf("expected SSRF IP blocked: %s", rawIP)
		}
	}
	if isBlockedSSRFAddr(netip.MustParseAddr("1.1.1.1")) {
		t.Fatal("expected public IP allowed")
	}

	if _, err := validateSSRFSafeURL("https://169.254.169.254/latest/meta-data/"); err == nil {
		t.Fatal("expected cloud metadata IP rejected")
	}
	if _, err := validateSSRFSafeURL("https://127.0.0.1/internal"); err == nil {
		t.Fatal("expected loopback IP rejected")
	}
	t.Setenv("FORM_REST_ALLOWLIST", "api.depok.go.id")
	if _, err := validateSSRFSafeURL("https://foreign.invalid/data"); err == nil {
		t.Fatal("expected non-allowlisted host rejected")
	}
	if _, err := validateSSRFSafeURL("https://api.depok.go.id/master"); err != nil {
		t.Fatalf("expected allowlisted host accepted, got %v", err)
	}
}

func TestP3RestSourceCacheAndServerSecret(t *testing.T) {
	resetSourceCacheForTest()
	ssrfAllowLoopbackForTest = true
	t.Cleanup(func() { ssrfAllowLoopbackForTest = false; resetSourceCacheForTest() })

	var hits atomic.Int32
	var seenAuth string
	optID := newID()
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		seenAuth = r.Header.Get("X-API-Key")
		writeJSON(w, 200, map[string]any{"options": []Option{{ID: optID, Label: "Kecamatan Beji"}}})
	}))
	defer srv.Close()

	scope := requestScope{entity: newID(), unit: newID()}
	t.Setenv("TEST_REST_SECRET", "top-secret-server-token")
	cfg, _ := json.Marshal(map[string]optionSource{
		"depok-kecamatan": {
			Label:           "Master Kecamatan",
			URL:             srv.URL,
			EntityID:        scope.entity,
			UnitID:          scope.unit,
			AuthHeader:      "X-API-Key",
			SecretEnv:       "TEST_REST_SECRET",
			CacheTTLSeconds: 120,
		},
	})
	t.Setenv("FORM_OPTION_SOURCES", string(cfg))

	// Metadata publik tidak pernah membocorkan URL maupun secret.
	meta := listOptionSourcesMeta(scope)
	if len(meta) != 1 || meta[0].ID != "depok-kecamatan" || !meta[0].HasServerAuth {
		t.Fatalf("unexpected option source metadata: %+v", meta)
	}
	rawMeta, _ := json.Marshal(meta)
	if strings.Contains(string(rawMeta), "top-secret") || strings.Contains(string(rawMeta), srv.URL) {
		t.Fatalf("secret or URL leaked in metadata: %s", string(rawMeta))
	}

	// Panggilan pertama ke server, panggilan kedua dari cache TTL.
	in1 := draftInput{Title: "Uji", Fields: []Field{{Type: "select_combo", Label: "Kecamatan", Config: Config{OptionSource: "depok-kecamatan"}}}}
	if err := resolveSources(context.Background(), &in1, srv.Client(), scope); err != nil {
		t.Fatal(err)
	}
	if seenAuth != "top-secret-server-token" {
		t.Fatalf("expected server auth header forwarded, got %q", seenAuth)
	}
	in2 := draftInput{Title: "Uji", Fields: []Field{{Type: "select_combo", Label: "Kecamatan", Config: Config{OptionSource: "depok-kecamatan"}}}}
	if err := resolveSources(context.Background(), &in2, srv.Client(), scope); err != nil {
		t.Fatal(err)
	}
	if hits.Load() != 1 {
		t.Fatalf("expected cache hit (1 upstream call), got %d", hits.Load())
	}
}

func TestP3ExcelAndCSVImportSanitizationAndPIIGuard(t *testing.T) {
	// Uji CSV dengan formula injection & duplikat.
	csvData := []byte("Opsi\n=CMD|' /C calc'!A0\n+SUM(1,2)\nBeji\nBeji\nPancoran Mas\n")
	rawVals, err := parseCSVOptions(csvData)
	if err != nil {
		t.Fatal(err)
	}
	opts, err := buildImportedOptions(rawVals)
	if err != nil {
		t.Fatal(err)
	}
	if len(opts) != 4 {
		t.Fatalf("expected 4 deduplicated options, got %d: %+v", len(opts), opts)
	}
	for _, o := range opts {
		if strings.HasPrefix(o.Label, "=") || strings.HasPrefix(o.Label, "+") {
			t.Fatalf("formula prefix not neutralized: %q", o.Label)
		}
	}

	// Uji penolakan NIK 16 digit pada berkas impor opsi.
	if _, err := buildImportedOptions([]string{"3276010101900001"}); err == nil {
		t.Fatal("expected NIK in imported options rejected")
	}

	// Uji berkas .xlsx (OOXML ZIP) minimal valid.
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	ssW, _ := zw.Create("xl/sharedStrings.xml")
	_, _ = ssW.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?><sst><si><t>Label</t></si><si><t>Cimanggis</t></si><si><t>Sawangan</t></si></sst>`))
	s1W, _ := zw.Create("xl/worksheets/sheet1.xml")
	_, _ = s1W.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row><c t="s"><v>0</v></c></row><row><c t="s"><v>1</v></c></row><row><c t="s"><v>2</v></c></row></sheetData></worksheet>`))
	_ = zw.Close()

	xlsxVals, err := parseXLSXOptions(buf.Bytes())
	if err != nil {
		t.Fatalf("parseXLSXOptions failed: %v", err)
	}
	if len(xlsxVals) != 2 || xlsxVals[0] != "Cimanggis" || xlsxVals[1] != "Sawangan" {
		t.Fatalf("unexpected xlsx values: %+v", xlsxVals)
	}
}

func TestP3LookupPIIGuardAndAIPromptIsolation(t *testing.T) {
	fields := []shared.Field{
		{ID: newID(), Type: "text_short", Label: "Nama Unit Kerja"},
		{ID: newID(), Type: "text_short", Label: "NIK Peserta", Config: shared.Config{Format: "nik16"}},
		{ID: newID(), Type: "signature", Label: "Tanda Tangan"},
		{ID: newID(), Type: "address", Label: "Alamat Domisili"},
	}
	assessment := shared.EvaluatePDP(fields, nil, nil, "")
	if !isLookupFieldAllowed(fields[0], assessment) {
		t.Fatal("expected non-PII field allowed for lookup")
	}
	for _, idx := range []int{1, 2, 3} {
		if isLookupFieldAllowed(fields[idx], assessment) {
			t.Fatalf("expected PII/sensitive field %q blocked from lookup", fields[idx].Label)
		}
	}

	// AI sanitizer wajib membuang field PII dari konteks & menolak prompt berisi NIK/email/HP.
	_, safeCtx, err := sanitizeAIPromptContext("Tambahkan 3 pertanyaan survei kepuasan layanan loket", fields, assessment)
	if err != nil {
		t.Fatal(err)
	}
	if len(safeCtx) != 1 || !strings.Contains(safeCtx[0], "Nama Unit Kerja") {
		t.Fatalf("expected only non-PII field in AI context, got %+v", safeCtx)
	}
	if _, _, err := sanitizeAIPromptContext("Analisis warga dengan NIK 3276010101900001", fields, assessment); err == nil {
		t.Fatal("expected AI prompt containing NIK rejected")
	}
	if _, _, err := sanitizeAIPromptContext("Hubungi warga@example.invalid", fields, assessment); err == nil {
		t.Fatal("expected AI prompt containing email rejected")
	}
}

func TestP3OutOfScopeBlocksRejectedInDraftNormalize(t *testing.T) {
	for _, blocked := range []string{"nfc_reader", "live_tracking", "payment_gateway", "database_query"} {
		in := draftInput{
			Title:  "Formulir Uji",
			Fields: []Field{{Type: blocked, Label: "Blok Dilarang"}},
		}
		err := in.normalize(nil)
		if err == nil || !strings.Contains(err.Error(), "BLOCK_OUT_OF_SCOPE") {
			t.Fatalf("expected BLOCK_OUT_OF_SCOPE for %q, got %v", blocked, err)
		}
	}
}
