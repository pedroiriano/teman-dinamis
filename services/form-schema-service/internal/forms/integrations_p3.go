package forms

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"io"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"teman-dinamis/contracts/assetmedia"
	shared "teman-dinamis/contracts/form"
	pb "teman-dinamis/contracts/gen/activation/v1"
)

const (
	maxImportBytes       = 2 << 20 // 2 MiB
	maxXLSXExpandedBytes = 4 << 20 // batas anti-zip-bomb 4 MiB
	maxImportedOptions   = 100     // selaras batas validateOptions (1–100 opsi)
)

func decodeStrictJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 256*1024))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	if err := dec.Decode(new(any)); err != io.EOF {
		return errors.New("trailing data")
	}
	return nil
}

var (
	importSensitiveDigitsRe = regexp.MustCompile(`\b[0-9]{16,18}\b`)
	aiPIILeakRe             = regexp.MustCompile(`(?i)(\b[0-9]{16,18}\b|\b(\+62|62|0)8[1-9][0-9]{6,11}\b|[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,})`)

	aiBudgetMu    sync.Mutex
	aiDailyUsage  = map[string]int{}
	aiBudgetDay   = ""
	aiMaxPerDay   = 20
)

// integrationsStatus mengembalikan status jujur seluruh 6 kelompok (7 blok) P3.1
// serta daftar 4 blok di luar cakupan ADR-0006 §2.4 yang tetap ditolak.
func (s *server) integrationsStatus(w http.ResponseWriter, r *http.Request, scope requestScope) {
	restSources := listOptionSourcesMeta(scope)
	aiConfigured := strings.TrimSpace(os.Getenv("AI_PROVIDER_URL")) != ""
	geoConfigured := strings.TrimSpace(os.Getenv("GEO_GEOCODER_URL")) != ""
	sheetsConfigured := strings.TrimSpace(os.Getenv("GOOGLE_SHEETS_OAUTH_CLIENT_ID")) != ""

	writeJSON(w, http.StatusOK, map[string]any{
		"rich_text": map[string]any{
			"available": true,
			"status":    "ACTIVE",
			"detail":    "Subset Markdown aman dengan sanitasi server (HTML/JS mentah ditolak).",
		},
		"rest_api_sources": map[string]any{
			"available":        true,
			"status":           "ACTIVE",
			"configured_count": len(restSources),
			"sources":          restSources,
			"detail":           "Allowlist HTTPS, anti-SSRF dial-time, secret khusus server, dan cache TTL.",
		},
		"cross_form_lookup": map[string]any{
			"available": s.responses != nil,
			"status":    map[bool]string{true: "ACTIVE", false: "UNAVAILABLE"}[s.responses != nil],
			"detail":    "Lookup read-only antar-formulir tunduk RLS/ACL dan menolak kolom berklasifikasi PII.",
		},
		"excel_csv_import": map[string]any{
			"available": strings.TrimSpace(os.Getenv("CLAMAV_ADDRESS")) != "",
			"status":    map[bool]string{true: "ACTIVE", false: "UNAVAILABLE"}[strings.TrimSpace(os.Getenv("CLAMAV_ADDRESS")) != ""],
			"detail":    "Impor opsi .xlsx/.csv dengan pemindaian ClamAV, penetralan formula, dan filter pola PII.",
		},
		"google_sheets": map[string]any{
			"available":       sheetsConfigured,
			"status":          map[bool]string{true: "ACTIVE", false: "BLOCKED_PROVIDER"}[sheetsConfigured],
			"required_scopes": []string{"https://www.googleapis.com/auth/spreadsheets.readonly"},
			"reason":          "Kredensial OAuth Google Sheets (scope minimum read-only + pencabutan) belum dikonfigurasi operator.",
		},
		"geo_address": map[string]any{
			"available": geoConfigured,
			"status":    map[bool]string{true: "ACTIVE", false: "BLOCKED_PROVIDER"}[geoConfigured],
			"reason":    "Provider reverse geocoding resmi/internal belum ditetapkan oleh Owner/Diskominfo.",
		},
		"ai_assist": map[string]any{
			"available":    aiConfigured,
			"status":       map[bool]string{true: "ACTIVE", false: "BLOCKED_PROVIDER"}[aiConfigured],
			"daily_budget": aiDailyBudgetLimit(),
			"budget":       aiBudgetSnapshot(scope.entity),
			"reason":       "Provider AI Indonesia dan batas anggaran belum ditetapkan oleh Owner.",
		},
		"rejected_out_of_scope": shared.OutOfScopeBlockTypes[:4],
	})
}

func (s *server) listOptionSources(w http.ResponseWriter, r *http.Request, scope requestScope) {
	writeJSON(w, http.StatusOK, map[string]any{"items": listOptionSourcesMeta(scope)})
}

// isLookupFieldAllowed memastikan kolom sumber lookup antar-formulir bukan field
// berklasifikasi PDP (PII_GENERAL / PII_SPECIFIC) dan bukan aset/lokasi sensitif.
func isLookupFieldAllowed(field shared.Field, assessment shared.PDPAssessment) bool {
	if slices.Contains([]string{"signature", "file_attachment", "audio", "gps_location", "address", "matrix_grid", "matrix_checkbox"}, field.Type) {
		return false
	}
	for _, f := range assessment.Findings {
		if f.FieldID == field.ID && f.EffectiveClass != shared.PDPClassNone {
			return false
		}
	}
	return true
}

// listLookupSources mengembalikan formulir terbit yang dapat diakses pemanggil dalam
// lingkup aktif beserta daftar kolom non-PII yang aman dijadikan sumber lookup read-only.
func (s *server) listLookupSources(w http.ResponseWriter, r *http.Request, scope requestScope) {
	type lookupField struct {
		ID    string `json:"id"`
		Label string `json:"label"`
		Type  string `json:"type"`
	}
	type lookupForm struct {
		ID             string        `json:"id"`
		Title          string        `json:"title"`
		Fields         []lookupField `json:"fields"`
		ExcludedPII    int           `json:"excluded_pii_count"`
	}
	items := []lookupForm{}
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(r.Context(), `SELECT d.id::text, d.title, d.fields, d.metadata
			FROM form_schema.drafts d
			WHERE form_schema.draft_access(d.id, d.created_by) IN ('OWNER','EDIT','VIEW')
			  AND EXISTS (SELECT 1 FROM form_schema.versions v WHERE v.draft_id = d.id)
			ORDER BY d.updated_at DESC LIMIT 50`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var id, title string
			var fieldsRaw, metaRaw []byte
			if err := rows.Scan(&id, &title, &fieldsRaw, &metaRaw); err != nil {
				return err
			}
			var fields []shared.Field
			var meta Metadata
			if json.Unmarshal(fieldsRaw, &fields) != nil {
				continue
			}
			_ = json.Unmarshal(metaRaw, &meta)
			assessment := shared.EvaluatePDP(fields, meta.PDPDeclaration, meta.PDPOverrides, "")
			safeFields := []lookupField{}
			excluded := 0
			for _, f := range fields {
				if isLookupFieldAllowed(f, assessment) {
					safeFields = append(safeFields, lookupField{ID: f.ID, Label: f.Label, Type: f.Type})
				} else {
					excluded++
				}
			}
			if len(safeFields) > 0 {
				items = append(items, lookupForm{ID: id, Title: title, Fields: safeFields, ExcludedPII: excluded})
			}
		}
		return rows.Err()
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

// lookupFormOptions menjalankan GET Data from other Apps secara read-only:
// memeriksa RLS/ACL pada formulir sumber, menolak keras field ber-PDP (403 LOOKUP_PII_FORBIDDEN),
// lalu mengambil nilai unik non-PII dari submission-engine-service.
func (s *server) lookupFormOptions(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, targetDraft := r.Context(), r.PathValue("draft")
	var req struct {
		SourceFormID  string `json:"source_form_id"`
		SourceFieldID string `json:"source_field_id"`
	}
	if err := decodeStrictJSON(r, &req); err != nil || !validID(req.SourceFormID) || !validID(req.SourceFieldID) {
		writeError(w, requestError{422, "Pilih formulir sumber dan kolom tujuan yang valid."})
		return
	}
	var sourceField shared.Field
	var foundField bool
	var piiBlocked bool
	var piiReason string
	var sourceTitle string
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		if err := editableMediaDraft(ctx, tx, targetDraft, false); err != nil {
			return requestError{403, "Anda tidak memiliki izin menyunting formulir tujuan."}
		}
		var fieldsRaw, metaRaw []byte
		err := tx.QueryRow(ctx, `SELECT title, fields, metadata FROM form_schema.drafts
			WHERE id=$1 AND form_schema.draft_access(id, created_by) IN ('OWNER','EDIT','VIEW')`, req.SourceFormID).
			Scan(&sourceTitle, &fieldsRaw, &metaRaw)
		if errors.Is(err, pgx.ErrNoRows) {
			return requestError{403, "Formulir sumber tidak ditemukan atau di luar lingkup akses Anda."}
		}
		if err != nil {
			return err
		}
		var fields []shared.Field
		var meta Metadata
		if err := json.Unmarshal(fieldsRaw, &fields); err != nil {
			return err
		}
		_ = json.Unmarshal(metaRaw, &meta)
		assessment := shared.EvaluatePDP(fields, meta.PDPDeclaration, meta.PDPOverrides, "")
		for _, f := range fields {
			if f.ID == req.SourceFieldID {
				sourceField = f
				foundField = true
				if !isLookupFieldAllowed(f, assessment) {
					piiBlocked = true
					piiReason = "Kolom berklasifikasi Data Pribadi (PDP) atau aset sensitif dilarang ditarik lewat lookup antar-formulir."
				}
				break
			}
		}
		return nil
	})
	if err != nil {
		writeError(w, err)
		return
	}
	if !foundField {
		writeError(w, requestError{404, "Kolom sumber tidak ditemukan pada formulir tersebut."})
		return
	}
	if piiBlocked {
		writeError(w, structuredError{403, map[string]any{
			"code":  "LOOKUP_PII_FORBIDDEN",
			"error": piiReason,
		}})
		return
	}
	if s.responses == nil {
		writeError(w, requestError{503, "Layanan respons belum tersedia untuk lookup antar-formulir."})
		return
	}
	payload, _ := json.Marshal(map[string]any{"field_id": req.SourceFieldID})
	reply, err := s.responses.Manage(ctx, &pb.ResponseCommand{
		Action:      "LOOKUP_VALUES",
		EntityId:    scope.entity,
		UnitId:      scope.unit,
		FormId:      req.SourceFormID,
		ActorId:     scope.user.ActorID,
		Access:      "OWNER",
		PayloadJson: payload,
	})
	if err != nil {
		writeError(w, responseFailure(err))
		return
	}
	var lookupResp struct {
		Values []string `json:"values"`
	}
	if err := json.Unmarshal(reply.BodyJson, &lookupResp); err != nil {
		writeError(w, requestError{502, "Hasil lookup tidak valid."})
		return
	}
	options := make([]Option, 0, min(len(lookupResp.Values), maxImportedOptions))
	seen := map[string]bool{}
	for _, v := range lookupResp.Values {
		label := sanitizeOptionLabel(v)
		if label == "" || seen[strings.ToLower(label)] || importSensitiveDigitsRe.MatchString(label) {
			continue
		}
		seen[strings.ToLower(label)] = true
		options = append(options, Option{ID: newID(), Label: label})
		if len(options) >= maxImportedOptions {
			break
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"source_form_title":  sourceTitle,
		"source_field_label": sourceField.Label,
		"options":            options,
		"count":              len(options),
	})
}

// sanitizeOptionLabel menetralkan formula spreadsheet (=, +, -, @, tab, CR) dan memotong ke 200 karakter.
func sanitizeOptionLabel(raw string) string {
	s := strings.TrimSpace(strings.ReplaceAll(raw, "\x00", ""))
	for len(s) > 0 && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		s = strings.TrimSpace(s[1:])
	}
	runes := []rune(s)
	if len(runes) > 200 {
		s = strings.TrimSpace(string(runes[:200]))
	}
	return s
}

// parseCSVOptions membaca kolom pertama berkas CSV menjadi daftar label opsi bersih.
func parseCSVOptions(data []byte) ([]string, error) {
	// Buang UTF-8 BOM bila ada.
	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})
	r := csv.NewReader(bytes.NewReader(data))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true
	rows := []string{}
	for line := 0; line < maxImportedOptions+20; line++ {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, errors.New("Format berkas CSV tidak valid.")
		}
		if len(rec) == 0 {
			continue
		}
		val := strings.TrimSpace(rec[0])
		if val == "" {
			continue
		}
		// Lewati header umum pada baris pertama.
		if line == 0 && slices.Contains([]string{"label", "opsi", "pilihan", "nama", "nilai", "option", "value"}, strings.ToLower(val)) {
			continue
		}
		rows = append(rows, val)
	}
	return rows, nil
}

// parseXLSXOptions membaca kolom pertama sheet pertama berkas Microsoft Excel (.xlsx)
// memakai stdlib archive/zip + encoding/xml dengan batas anti-zip-bomb (4 MiB).
func parseXLSXOptions(data []byte) ([]string, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, errors.New("Berkas Excel (.xlsx) rusak atau tidak valid.")
	}
	var sharedStringsFile, sheet1File *zip.File
	var totalExpanded int64
	for _, f := range zr.File {
		name := strings.ToLower(strings.TrimPrefix(f.Name, "/"))
		if name == "xl/sharedstrings.xml" {
			sharedStringsFile = f
		} else if name == "xl/worksheets/sheet1.xml" {
			sheet1File = f
		}
	}
	if sheet1File == nil {
		return nil, errors.New("Berkas Excel tidak memuat lembar kerja pertama (sheet1.xml).")
	}
	readBounded := func(f *zip.File) ([]byte, error) {
		rc, err := f.Open()
		if err != nil {
			return nil, err
		}
		defer rc.Close()
		raw, err := io.ReadAll(io.LimitReader(rc, maxXLSXExpandedBytes+1))
		if err != nil {
			return nil, err
		}
		totalExpanded += int64(len(raw))
		if int64(len(raw)) > maxXLSXExpandedBytes || totalExpanded > maxXLSXExpandedBytes {
			return nil, errors.New("Berkas Excel melebihi batas keamanan dekompresi (4 MiB).")
		}
		return raw, nil
	}

	var sharedStrings []string
	if sharedStringsFile != nil {
		rawSS, err := readBounded(sharedStringsFile)
		if err != nil {
			return nil, err
		}
		var sst struct {
			SI []struct {
				T string `xml:"t"`
				R []struct {
					T string `xml:"t"`
				} `xml:"r"`
			} `xml:"si"`
		}
		if err := xml.Unmarshal(rawSS, &sst); err != nil {
			return nil, errors.New("Tabel string bersama Excel tidak valid.")
		}
		sharedStrings = make([]string, len(sst.SI))
		for i, si := range sst.SI {
			if si.T != "" {
				sharedStrings[i] = si.T
			} else if len(si.R) > 0 {
				var b strings.Builder
				for _, run := range si.R {
					b.WriteString(run.T)
				}
				sharedStrings[i] = b.String()
			}
		}
	}

	rawSheet, err := readBounded(sheet1File)
	if err != nil {
		return nil, err
	}
	var sheet struct {
		Rows []struct {
			Cells []struct {
				Type   string `xml:"t,attr"`
				Value  string `xml:"v"`
				Inline struct {
					T string `xml:"t"`
				} `xml:"is"`
			} `xml:"c"`
		} `xml:"sheetData>row"`
	}
	if err := xml.Unmarshal(rawSheet, &sheet); err != nil {
		return nil, errors.New("Struktur lembar kerja Excel tidak valid.")
	}
	out := []string{}
	for idx, row := range sheet.Rows {
		if len(out) >= maxImportedOptions+20 {
			break
		}
		if len(row.Cells) == 0 {
			continue
		}
		cell := row.Cells[0]
		var val string
		switch cell.Type {
		case "s":
			si, err := strconv.Atoi(strings.TrimSpace(cell.Value))
			if err == nil && si >= 0 && si < len(sharedStrings) {
				val = sharedStrings[si]
			}
		case "inlineStr":
			val = cell.Inline.T
		default:
			val = cell.Value
		}
		val = strings.TrimSpace(val)
		if val == "" {
			continue
		}
		if idx == 0 && slices.Contains([]string{"label", "opsi", "pilihan", "nama", "nilai", "option", "value"}, strings.ToLower(val)) {
			continue
		}
		out = append(out, val)
	}
	return out, nil
}

// buildImportedOptions membersihkan nilai, menetralkan formula, menolak angka 16-18 digit (NIK/NIP),
// dan mengembalikan opsi ber-ID UUID stabil.
func buildImportedOptions(rawValues []string) ([]Option, error) {
	options := make([]Option, 0, min(len(rawValues), maxImportedOptions))
	seen := map[string]bool{}
	for _, raw := range rawValues {
		label := sanitizeOptionLabel(raw)
		if label == "" {
			continue
		}
		if importSensitiveDigitsRe.MatchString(label) {
			return nil, structuredError{422, map[string]any{
				"code":  "IMPORT_PII_DETECTED",
				"error": "Berkas impor mengandung deret 16–18 digit menyerupai NIK/NIP. Daftar opsi formulir tidak boleh memuat Data Pribadi.",
			}}
		}
		key := strings.ToLower(label)
		if seen[key] {
			continue
		}
		seen[key] = true
		options = append(options, Option{ID: newID(), Label: label})
		if len(options) >= maxImportedOptions {
			break
		}
	}
	if len(options) == 0 {
		return nil, requestError{422, "Tidak ada baris opsi valid yang ditemukan pada kolom pertama berkas."}
	}
	return options, nil
}

// importOptions mengimpor daftar opsi dari berkas Microsoft Excel (.xlsx) atau CSV
// setelah pemindaian antivirus ClamAV, validasi struktur, dan penetralan formula.
func (s *server) importOptions(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, draft := r.Context(), r.PathValue("draft")
	if err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		return editableMediaDraft(ctx, tx, draft, false)
	}); err != nil {
		writeError(w, err)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxImportBytes)
	body, err := io.ReadAll(r.Body)
	if err != nil || len(body) == 0 {
		writeError(w, requestError{413, "Berkas kosong atau melampaui batas 2 MiB."})
		return
	}
	scanner := strings.TrimSpace(os.Getenv("CLAMAV_ADDRESS"))
	if scanner == "" {
		writeError(w, requestError{503, "Pemindai keamanan ClamAV belum tersedia untuk impor berkas."})
		return
	}
	infected, err := assetmedia.Scan(ctx, scanner, body)
	if err != nil {
		writeError(w, requestError{503, "Pemindaian ClamAV gagal diselesaikan. Coba ulangi beberapa saat lagi."})
		return
	}
	if infected {
		writeError(w, structuredError{422, map[string]any{
			"code":  "MALWARE_DETECTED",
			"error": "Berkas impor ditolak oleh pemindai keamanan ClamAV.",
		}})
		return
	}

	var values []string
	format := "csv"
	if len(body) >= 4 && bytes.Equal(body[:4], []byte{'P', 'K', 0x03, 0x04}) {
		format = "xlsx"
		values, err = parseXLSXOptions(body)
	} else {
		values, err = parseCSVOptions(body)
	}
	if err != nil {
		writeError(w, requestError{422, err.Error()})
		return
	}
	options, err := buildImportedOptions(values)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"format":  format,
		"scanned": true,
		"count":   len(options),
		"options": options,
	})
}

func aiDailyBudgetLimit() int {
	if raw := strings.TrimSpace(os.Getenv("AI_DAILY_BUDGET")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 1000 {
			return n
		}
	}
	return aiMaxPerDay
}

func consumeAIBudget(entityID string) bool {
	today := time.Now().UTC().Format("2006-01-02")
	limit := aiDailyBudgetLimit()
	aiBudgetMu.Lock()
	defer aiBudgetMu.Unlock()
	if aiBudgetDay != today {
		aiBudgetDay = today
		aiDailyUsage = map[string]int{}
	}
	if aiDailyUsage[entityID] >= limit {
		return false
	}
	aiDailyUsage[entityID]++
	return true
}

// sanitizeAIPromptContext menolak permintaan AI yang menyisipkan respons, tanda tangan,
// atau pola PII (NIK/NIP/HP/email) serta menyaring seluruh field berklasifikasi PDP dari konteks draf.
func sanitizeAIPromptContext(prompt string, draftFields []shared.Field, assessment shared.PDPAssessment) (string, []string, error) {
	cleaned := strings.TrimSpace(prompt)
	if !textLength(cleaned, 1000, true) {
		return "", nil, requestError{422, "Instruksi asisten AI wajib diisi maksimal 1.000 karakter."}
	}
	if aiPIILeakRe.MatchString(cleaned) {
		return "", nil, structuredError{422, map[string]any{
			"code":  "AI_PII_CONTEXT_FORBIDDEN",
			"error": "Instruksi AI dilarang memuat NIK/NIP, nomor telepon, email, atau data pribadi responden.",
		}}
	}
	safeLabels := []string{}
	for _, f := range draftFields {
		if isLookupFieldAllowed(f, assessment) {
			safeLabels = append(safeLabels, f.Label+" ("+f.Type+")")
		}
	}
	return cleaned, safeLabels, nil
}

// aiAssist menyediakan jalur Asisten AI R7.1 dengan kontrol provenance, batas anggaran,
// isolasi nol-PII/nol-respons, dan validasi server. Tanpa provider terkonfigurasi,
// endpoint mengembalikan 503 BLOCKED_PROVIDER secara jujur tanpa keluaran simulasi.
func (s *server) aiAssist(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, draftID := r.Context(), r.PathValue("draft")
	var req struct {
		Prompt           string `json:"prompt"`
		IncludeResponses bool   `json:"include_responses,omitempty"`
		IncludeSignature bool   `json:"include_signature,omitempty"`
	}
	if err := decodeStrictJSON(r, &req); err != nil {
		writeError(w, requestError{400, "Permintaan asisten AI tidak valid."})
		return
	}
	if req.IncludeResponses || req.IncludeSignature {
		writeError(w, structuredError{422, map[string]any{
			"code":  "AI_PII_CONTEXT_FORBIDDEN",
			"error": "Asisten AI dilarang mengakses respons responden maupun aset tanda tangan sesuai kebijakan PDP & R7.1.",
		}})
		return
	}

	var draftFields []shared.Field
	var draftTitle string
	var meta Metadata
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		if err := editableMediaDraft(ctx, tx, draftID, false); err != nil {
			return err
		}
		var fieldsRaw, metaRaw []byte
		if err := tx.QueryRow(ctx, `SELECT title, fields, metadata FROM form_schema.drafts WHERE id=$1`, draftID).
			Scan(&draftTitle, &fieldsRaw, &metaRaw); err != nil {
			return err
		}
		_ = json.Unmarshal(fieldsRaw, &draftFields)
		_ = json.Unmarshal(metaRaw, &meta)
		return nil
	})
	if err != nil {
		writeError(w, err)
		return
	}
	assessment := shared.EvaluatePDP(draftFields, meta.PDPDeclaration, meta.PDPOverrides, "")
	sanitizedPrompt, safeFieldContext, err := sanitizeAIPromptContext(req.Prompt, draftFields, assessment)
	if err != nil {
		writeError(w, err)
		return
	}

	providerURL := strings.TrimSpace(os.Getenv("AI_PROVIDER_URL"))
	if providerURL == "" {
		writeError(w, structuredError{503, map[string]any{
			"code":   "PROVIDER_UNAVAILABLE",
			"status": "BLOCKED_PROVIDER",
			"error":  "Asisten AI belum diaktifkan: provider AI Indonesia dan kebijakan anggaran belum ditetapkan oleh Owner.",
		}})
		return
	}
	if _, err := validateSSRFSafeURL(providerURL); err != nil {
		writeError(w, structuredError{503, map[string]any{
			"code":   "PROVIDER_UNAVAILABLE",
			"status": "BLOCKED_PROVIDER",
			"error":  "Konfigurasi URL provider AI ditolak kebijakan anti-SSRF.",
		}})
		return
	}
	if !consumeAIBudget(scope.entity) {
		writeError(w, structuredError{429, map[string]any{
			"code":  "AI_BUDGET_EXCEEDED",
			"error": "Batas kuota harian Asisten AI untuk entitas ini telah tercapai.",
		}})
		return
	}

	promptHash := sha256.Sum256([]byte(sanitizedPrompt))
	outboundBody, _ := json.Marshal(map[string]any{
		"title":         draftTitle,
		"prompt":        sanitizedPrompt,
		"safe_fields":   safeFieldContext,
		"pii_excluded":  true,
		"response_free": true,
	})
	reqCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	httpReq, err := http.NewRequestWithContext(reqCtx, http.MethodPost, providerURL, bytes.NewReader(outboundBody))
	if err != nil {
		writeError(w, requestError{502, "Gagal menyiapkan permintaan provider AI."})
		return
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if keyFile := strings.TrimSpace(os.Getenv("AI_API_KEY_FILE")); keyFile != "" {
		if token, err := readServerSecret("", keyFile); err == nil && token != "" {
			httpReq.Header.Set("Authorization", "Bearer "+token)
		}
	}
	client := s.aiClient
	if client == nil {
		client = newSSRFSafeHTTPClient(8 * time.Second)
	}
	resp, err := client.Do(httpReq)
	if err != nil {
		writeError(w, requestError{502, "Provider AI tidak dapat dihubungi."})
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		writeError(w, requestError{502, "Provider AI mengembalikan status tidak valid."})
		return
	}
	var providerReply struct {
		Model            string         `json:"model"`
		SuggestedFields  []shared.Field `json:"suggested_fields"`
		LanguageNotes    string         `json:"language_notes,omitempty"`
	}
	dec := json.NewDecoder(io.LimitReader(resp.Body, 256*1024))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&providerReply); err != nil || len(providerReply.SuggestedFields) == 0 {
		writeError(w, requestError{502, "Saran struktur dari provider AI tidak valid."})
		return
	}
	// Validasi server penuh atas saran AI sebelum ditampilkan ke pemilik (belum disimpan ke draf).
	candidate := draftInput{Title: draftTitle, Fields: providerReply.SuggestedFields}
	if err := candidate.normalize(nil); err != nil {
		writeError(w, structuredError{422, map[string]any{
			"code":  "AI_SUGGESTION_INVALID",
			"error": "Saran AI ditolak validator skema server: " + err.Error(),
		}})
		return
	}
	suggestedAssessment := shared.EvaluatePDP(candidate.Fields, nil, nil, "")
	writeJSON(w, http.StatusOK, map[string]any{
		"applied":          false,
		"requires_review":  true,
		"suggested_fields": candidate.Fields,
		"language_notes":   providerReply.LanguageNotes,
		"pdp_assessment":   suggestedAssessment,
		"provenance": map[string]any{
			"provider_model": providerReply.Model,
			"generated_at":   time.Now().UTC().Format(time.RFC3339),
			"prompt_hash":    hex.EncodeToString(promptHash[:]),
			"pii_excluded":   true,
			"applied":        false,
		},
	})
}
