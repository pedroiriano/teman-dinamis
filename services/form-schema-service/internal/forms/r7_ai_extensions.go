package forms

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	shared "teman-dinamis/contracts/form"
)

// R7.1: Validasi server atas usulan Asisten AI sebelum diterapkan ke draf.
// Usulan selalu berstatus pratinjau/review pemilik, tidak pernah otomatis terbit,
// dan diperiksa ulang terhadap blok di luar cakupan serta pola UU PDP.

type aiProposalRequest struct {
	Provider    string   `json:"provider"`
	Model       string   `json:"model"`
	Prompt      string   `json:"prompt"`
	Title       string   `json:"title,omitempty"`
	Description string   `json:"description,omitempty"`
	Fields      []Field  `json:"fields"`
}

func aiBudgetSnapshot(entityID string) map[string]int {
	today := time.Now().UTC().Format("2006-01-02")
	limit := aiDailyBudgetLimit()
	aiBudgetMu.Lock()
	defer aiBudgetMu.Unlock()
	used := 0
	if aiBudgetDay == today {
		used = aiDailyUsage[entityID]
	}
	rem := limit - used
	if rem < 0 {
		rem = 0
	}
	return map[string]int{"daily_limit": limit, "used_today": used, "remaining": rem}
}

func (s *server) validateAIProposal(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, draftID := r.Context(), r.PathValue("draft")
	var req aiProposalRequest
	if err := decodeStrictJSON(r, &req); err != nil {
		writeError(w, requestError{400, "Payload usulan AI tidak valid."})
		return
	}
	if err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		return editableMediaDraft(ctx, tx, draftID, false)
	}); err != nil {
		writeError(w, err)
		return
	}
	if len(req.Fields) == 0 || len(req.Fields) > 25 {
		writeError(w, requestError{422, "Usulan AI harus memuat 1–25 pertanyaan."})
		return
	}
	if req.Prompt != "" && aiPIILeakRe.MatchString(req.Prompt) {
		writeError(w, structuredError{422, map[string]any{
			"code":  "AI_PII_CONTEXT_FORBIDDEN",
			"error": "Prompt usulan AI dilarang memuat data pribadi (NIK/NIP/kontak/email).",
		}})
		return
	}

	for i := range req.Fields {
		if req.Fields[i].ID == "" {
			req.Fields[i].ID = newID()
		}
	}
	probe := draftInput{Title: "Usulan AI", Fields: req.Fields}
	if err := probe.normalize(nil); err != nil {
		writeError(w, requestError{422, err.Error()})
		return
	}
	normalizedFields := probe.Fields
	if _, err := Compile(normalizedFields); err != nil {
		writeError(w, requestError{422, "Usulan AI gagal kompilasi skema: " + err.Error()})
		return
	}
	pdpAssess := shared.EvaluatePDP(normalizedFields, nil, nil, "")
	h := sha256.Sum256([]byte(strings.TrimSpace(req.Prompt)))
	provider := strings.TrimSpace(req.Provider)
	if provider == "" {
		provider = "unverified-proposal"
	}
	model := strings.TrimSpace(req.Model)
	if model == "" {
		model = "unspecified"
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"valid":                true,
		"auto_publish_blocked": true,
		"requires_owner_review": true,
		"provenance": map[string]any{
			"provider":     provider,
			"model":        model,
			"prompt_hash":  hex.EncodeToString(h[:]),
			"validated_at": time.Now().UTC().Format(time.RFC3339),
			"reviewed_by":  scope.user.ActorID,
		},
		"pdp_assessment": pdpAssess,
		"fields":         normalizedFields,
	})
}

// R7.2: Katalog ekstensi & konektor terkurasi (E01, E04, U14).
// Tidak mengeksekusi add-on pihak ketiga Google secara bebas; setiap konektor
// mempunyai lingkup minimum, status kesiapan jujur, dan mekanisme pencabutan.
func (s *server) extensionsCatalog(w http.ResponseWriter, r *http.Request, scope requestScope) {
	sheetsReady := strings.TrimSpace(os.Getenv("GOOGLE_SHEETS_OAUTH_CLIENT_ID")) != ""
	aiReady := strings.TrimSpace(os.Getenv("AI_PROVIDER_URL")) != ""
	writeJSON(w, http.StatusOK, map[string]any{
		"policy": "Katalog konektor terkurasi Teman Dinamis; add-on pihak ketiga tak terverifikasi tidak dijalankan.",
		"items": []map[string]any{
			{
				"id":             "teman_belajar",
				"name":           "Konektor Teman Belajar (LMS Kota Depok)",
				"category":       "Pendidikan & Pelatihan",
				"status":         "ACTIVE",
				"allowed_scopes": []string{"quiz:results_summary", "certificates:verify"},
				"pii_policy":     "Hanya mengirim ringkasan skor/status kelulusan non-PII dengan dedup & pencabutan segera.",
			},
			{
				"id":             "webhook_https",
				"name":           "Webhook HTTPS Terotorisasi (R4.4 / R7.2)",
				"category":       "Integrasi API",
				"status":         "ACTIVE",
				"allowed_scopes": []string{"responses:events_non_pii", "quiz:results_summary"},
				"pii_policy":     "Anti-SSRF, payload bebas plaintext PII/tanda tangan, idempoten per delivery_key.",
			},
			{
				"id":             "google_sheets",
				"name":           "Tujuan Google Sheets (OAuth Scope Minimum)",
				"category":       "Spreadsheet",
				"status":         map[bool]string{true: "ACTIVE", false: "BLOCKED_PROVIDER"}[sheetsReady],
				"allowed_scopes": []string{"sheets:append_versioned"},
				"pii_policy":     "Memerlukan kredensial OAuth resmi Owner; tidak aktif tanpa konfigurasi provider.",
			},
			{
				"id":             "ai_assist_id",
				"name":           "Asisten AI Indonesia (R7.1)",
				"category":       "Produktivitas Penyusun",
				"status":         map[bool]string{true: "ACTIVE", false: "BLOCKED_PROVIDER"}[aiReady],
				"allowed_scopes": []string{"draft:suggest_questions", "draft:revise_language"},
				"budget":         aiBudgetSnapshot(scope.entity),
				"pii_policy":     "Dilarang mengakses respons/tanda tangan; usulan wajib validasi server & persetujuan pemilik.",
			},
		},
	})
}
