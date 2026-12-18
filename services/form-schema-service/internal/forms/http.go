package forms

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	shared "teman-dinamis/contracts/form"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type server struct {
	pool                       *pgxpool.Pool
	origin, iamURL, serviceKey string
	client                     *http.Client
	aiClient                   *http.Client
	responses                  pb.SubmissionResponsesClient
	notifications              *http.Client
}

type principal struct {
	ActorID        string   `json:"actor_id"`
	Permissions    []string `json:"permissions"`
	OversightUnits []string `json:"oversight_units"`
	IncludeEntity  bool     `json:"include_entity"`
	FilteredUnit   string   `json:"filtered_unit"`
}

type requestScope struct {
	entity, unit string
	user         principal
}

type requestError struct {
	status  int
	message string
}

func (err requestError) Error() string { return err.message }

type structuredError struct {
	status int
	body   map[string]any
}

func (err structuredError) Error() string {
	if msg, ok := err.body["error"].(string); ok {
		return msg
	}
	return "permintaan ditolak"
}

// NewHandler merakit API privat dengan pool Form Schema dan kontrak IAM.
// Origin atau service key yang tidak sah mengembalikan galat sebelum API aktif.
func NewHandler(pool *pgxpool.Pool, origin, iamURL, serviceKey string, clients ...pb.SubmissionResponsesClient) (http.Handler, error) {
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" ||
		(u.Scheme != "https" && !(u.Scheme == "http" && slices.Contains([]string{"127.0.0.1", "localhost", "::1"}, u.Hostname()))) {
		return nil, errors.New("invalid Form Schema public origin")
	}
	if len(serviceKey) < 32 {
		return nil, errors.New("IAM service key missing")
	}
	app := &server{pool: pool, origin: origin, iamURL: iamURL, serviceKey: serviceKey,
		client: &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}}
	app.notifications = notificationClient()
	if len(clients) > 0 {
		app.responses = clients[0]
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health/ready", app.ready)
	mux.HandleFunc("GET /entities/{entity}/integrations/status", app.authorized(app.integrationsStatus))
	mux.HandleFunc("GET /entities/{entity}/extensions/catalog", app.authorized(app.extensionsCatalog))
	mux.HandleFunc("GET /entities/{entity}/option-sources", app.authorized(app.listOptionSources))
	mux.HandleFunc("GET /entities/{entity}/lookup-sources", app.authorized(app.listLookupSources))
	mux.HandleFunc("GET /entities/{entity}/question-bank", app.authorized(app.listQuestionBank))
	mux.HandleFunc("POST /entities/{entity}/question-bank", app.authorized(app.createQuestionBankItem))
	mux.HandleFunc("DELETE /entities/{entity}/question-bank/{item}", app.authorized(app.deleteQuestionBankItem))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/import-bank", app.authorized(app.importFromQuestionBank))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/lookup-options", app.authorized(app.lookupFormOptions))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/import-options", app.authorized(app.importOptions))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/ai-assist", app.authorized(app.aiAssist))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/ai-validate-proposal", app.authorized(app.validateAIProposal))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/media", app.authorized(app.uploadEditorMedia))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/media/{asset}", app.authorized(app.readEditorMedia))
	mux.HandleFunc("GET /entities/{entity}/templates/{template}/media/{asset}", app.authorized(app.readEditorMedia))
	mux.HandleFunc("GET /published-media/{form}/{asset}", app.readPublishedEditorMedia)
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/{channel}/{operation}", app.authorized(app.responseCommand))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/responses/export", app.authorized(app.exportResponses))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/responses/export-jobs/{job}/download", app.authorized(app.downloadExportJob))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/responses/assets/{asset}", app.authorized(app.downloadAttachment))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/notifications/stream", app.authorized(app.notificationStream))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/notifications/webhook", app.authorized(app.notificationWebhook))
	mux.HandleFunc("PUT /entities/{entity}/drafts/{draft}/notifications/webhook", app.authorized(app.notificationWebhook))
	mux.HandleFunc("POST /entities/{entity}/collection", app.authorized(app.collection))
	mux.HandleFunc("GET /entities/{entity}/collection/branch-summary", app.authorizedFor("form-oversight", "form:oversight:list", app.collectionBranchSummary))
	mux.HandleFunc("GET /entities/{entity}/organization-forms", app.authorizedFor("form-oversight", "form:oversight:list", app.organizationForms))
	mux.HandleFunc("GET /entities/{entity}/organization-forms/{draft}", app.authorizedFor("form-oversight", "form:oversight:preview", app.organizationFormPreview))
	mux.HandleFunc("GET /entities/{entity}/collection/preference", app.authorized(app.collectionPreference))
	mux.HandleFunc("PUT /entities/{entity}/collection/preference", app.authorized(app.saveCollectionPreference))
	mux.HandleFunc("GET /entities/{entity}/folders", app.authorized(app.listFolders))
	mux.HandleFunc("POST /entities/{entity}/folders", app.authorized(app.createFolder))
	mux.HandleFunc("PUT /entities/{entity}/folders/{folder}", app.authorized(app.renameFolder))
	mux.HandleFunc("DELETE /entities/{entity}/folders/{folder}", app.authorized(app.removeFolder))
	mux.HandleFunc("POST /entities/{entity}/templates/search", app.authorized(app.searchTemplates))
	mux.HandleFunc("GET /entities/{entity}/templates/{template}", app.authorized(app.getTemplate))
	mux.HandleFunc("PUT /entities/{entity}/templates/{template}", app.authorized(app.renameTemplate))
	mux.HandleFunc("DELETE /entities/{entity}/templates/{template}", app.authorized(app.removeTemplate))
	mux.HandleFunc("POST /entities/{entity}/templates/{template}/instantiate", app.authorized(app.useTemplate))
	mux.HandleFunc("GET /entities/{entity}/drafts", app.authorized(app.list))
	mux.HandleFunc("POST /entities/{entity}/drafts", app.authorized(app.create))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}", app.authorized(app.get))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/short-link", app.authorized(app.shortLink))
	mux.HandleFunc("PUT /entities/{entity}/drafts/{draft}/short-link", app.authorized(app.shortLink))
	mux.HandleFunc("DELETE /entities/{entity}/drafts/{draft}/short-link", app.authorized(app.shortLink))
	mux.HandleFunc("PUT /entities/{entity}/drafts/{draft}", app.authorized(app.update))
	mux.HandleFunc("DELETE /entities/{entity}/drafts/{draft}", app.authorized(app.deleteForm))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/duplicate", app.authorized(app.duplicate))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/import-questions", app.authorized(app.importQuestions))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/quiz", app.authorized(app.getQuiz))
	mux.HandleFunc("PUT /entities/{entity}/drafts/{draft}/quiz", app.authorized(app.saveQuiz))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/versions/{version}/quiz", app.authorized(app.getQuiz))
	mux.HandleFunc("PUT /entities/{entity}/drafts/{draft}/title", app.authorized(app.renameDraft))
	mux.HandleFunc("PUT /entities/{entity}/drafts/{draft}/organization", app.authorized(app.organizeDraft))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/organization", app.authorized(app.readOrganization))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/templates", app.authorized(app.saveTemplate))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/revisions/{revision}", app.authorized(app.history))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/revisions", app.authorized(app.listRevisions))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/revisions/{revision}/restore", app.authorized(app.restoreRevision))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/workflow", app.authorized(app.workflow))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/workflow/{action}", app.authorized(app.transition))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/versions", app.authorized(app.versions))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/versions/{version}", app.authorized(app.version))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/compare", app.authorized(app.compare))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/access", app.authorized(app.listGrants))
	mux.HandleFunc("POST /entities/{entity}/drafts/{draft}/access/candidates", app.authorized(app.listCandidates))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/access/{subject}", app.authorized(app.getGrant))
	mux.HandleFunc("PUT /entities/{entity}/drafts/{draft}/access/{subject}", app.authorized(app.saveGrant))
	mux.HandleFunc("GET /entities/{entity}/drafts/{draft}/grading-access", app.authorized(app.gradingAccess))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Robots-Tag", "noindex")
		if (r.Method == http.MethodPost || r.Method == http.MethodPut || r.Method == http.MethodDelete) && r.Header.Get("Origin") != app.origin {
			writeError(w, requestError{403, "Asal permintaan ditolak."})
			return
		}
		timeout := 6 * time.Second
		if strings.HasSuffix(r.URL.Path, "/notifications/stream") {
			timeout = 18 * time.Second
		}
		if r.Method == http.MethodPost && (strings.HasSuffix(r.URL.Path, "/media") || strings.HasSuffix(r.URL.Path, "/import-options")) {
			editorMediaUploadDeadline(w)
			timeout = 43 * time.Second
		} else if strings.HasSuffix(r.URL.Path, "/responses/export") || strings.Contains(r.URL.Path, "/responses/assets/") || strings.Contains(r.URL.Path, "/responses/export-jobs/") {
			timeout = 30 * time.Second
		}
		ctx, cancel := context.WithTimeout(r.Context(), timeout)
		defer cancel()
		mux.ServeHTTP(w, r.WithContext(ctx))
	}), nil
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, err error) {
	var problem requestError
	var structured structuredError
	switch {
	case errors.As(err, &structured):
		writeJSON(w, structured.status, structured.body)
	case errors.As(err, &problem):
		writeJSON(w, problem.status, map[string]string{"error": problem.message})
	case errors.Is(err, pgx.ErrNoRows):
		writeJSON(w, 404, map[string]string{"error": "Draf tidak ditemukan pada lingkup ini."})
	default:
		log.Print("Form Schema operation failed")
		writeJSON(w, 503, map[string]string{"error": "Layanan sementara tidak tersedia."})
	}
}

func (s *server) ready(w http.ResponseWriter, r *http.Request) {
	var migrated bool
	err := s.pool.QueryRow(r.Context(), "SELECT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=19)").Scan(&migrated)
	if err != nil || !migrated {
		w.WriteHeader(503)
		return
	}
	_, _ = io.WriteString(w, "ok\n")
}

func (s *server) authorized(next func(http.ResponseWriter, *http.Request, requestScope)) http.HandlerFunc {
	return s.authorizedFor("form-access", "form:create", next)
}

func (s *server) authorizedFor(endpointPath, permission string, next func(http.ResponseWriter, *http.Request, requestScope)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		scope := requestScope{entity: r.PathValue("entity"), unit: r.URL.Query().Get("unit")}
		if !validID(scope.entity) || (scope.unit != "" && !validID(scope.unit)) ||
			(r.PathValue("draft") != "" && !validID(r.PathValue("draft"))) {
			writeError(w, requestError{400, "ID lingkup atau draf tidak valid."})
			return
		}
		cookie, err := r.Cookie("__Host-td_session")
		if err != nil {
			writeError(w, requestError{401, "Masuk untuk melanjutkan."})
			return
		}
		params := url.Values{"unit": {scope.unit}}
		if endpointPath == "form-oversight" && strings.HasSuffix(r.URL.Path, "/organization-forms") {
			filterUnit := r.URL.Query().Get("filter_unit")
			if filterUnit != "" && filterUnit != "__entity__" {
				if !validID(filterUnit) {
					writeError(w, requestError{400, "Unit filter tidak valid."})
					return
				}
				params.Set("filter_unit", filterUnit)
			}
		}
		endpoint := s.iamURL + "/internal/entities/" + scope.entity + "/" + endpointPath + "?" + params.Encode()
		check, err := http.NewRequestWithContext(r.Context(), http.MethodGet, endpoint, nil)
		if err != nil {
			writeError(w, err)
			return
		}
		check.AddCookie(cookie)
		check.Header.Set("Authorization", "Bearer "+s.serviceKey)
		response, err := s.client.Do(check)
		if err != nil {
			writeError(w, err)
			return
		}
		defer response.Body.Close()
		if response.StatusCode != 200 {
			switch response.StatusCode {
			case 401:
				writeError(w, requestError{401, "Sesi berakhir. Masuk kembali."})
			case 403:
				writeError(w, requestError{403, "Akses lingkup ditolak."})
			default:
				writeError(w, errors.New("IAM unavailable"))
			}
			return
		}
		maxBody := int64(8192)
		if endpointPath == "form-oversight" {
			maxBody = 4 << 20
		}
		if err := json.NewDecoder(io.LimitReader(response.Body, maxBody)).Decode(&scope.user); err != nil ||
			!validID(scope.user.ActorID) {
			writeError(w, errors.New("invalid IAM response"))
			return
		}
		if !slices.Contains(scope.user.Permissions, permission) {
			writeError(w, requestError{403, "Anda tidak memiliki izin untuk tindakan ini."})
			return
		}
		if filterUnit := params.Get("filter_unit"); filterUnit != "" && scope.user.FilteredUnit != filterUnit {
			writeError(w, requestError{503, "Filter cabang belum dapat diverifikasi."})
			return
		}
		next(w, r, scope)
	}
}

func (s *server) scoped(ctx context.Context, scope requestScope, run func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// RLS memeriksa pemilik/ACL untuk setiap objek. Peran IAM tidak
		// membuka seluruh draf. Konteks berakhir bersama transaksi.
		if _, err := tx.Exec(ctx, `SELECT set_config('td.actor_id',$1,true),set_config('td.entity_id',$2,true),
			set_config('td.unit_id',$3,true),set_config('td.can_manage_unit_templates',$4,true)`,
			scope.user.ActorID, scope.entity, scope.unit, strconv.FormatBool(scope.canManageUnitTemplates())); err != nil {
			return err
		}
		return run(tx)
	})
}

const columns = "id::text,entity_id::text,coalesce(unit_id::text,''),created_by::text,title,fields,metadata,compiled_schema,revision,updated_at,form_schema.draft_access(id,created_by)"

func scanDraft(row pgx.Row) (Draft, error) {
	var d Draft
	err := row.Scan(&d.ID, &d.EntityID, &d.UnitID, &d.CreatedBy, &d.Title, &d.Fields, &d.Metadata, &d.Compiled, &d.Revision, &d.UpdatedAt, &d.AccessRole)
	if err == nil {
		err = hydrate(&d)
	}
	return d, err
}

func (s *server) list(w http.ResponseWriter, r *http.Request, scope requestScope) {
	cursor := r.URL.Query().Get("before")
	if cursor != "" && !validID(cursor) {
		writeError(w, requestError{400, "Kursor tidak valid."})
		return
	}
	items := make([]Draft, 0)
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(r.Context(), "SELECT "+columns+" FROM form_schema.drafts WHERE ($1::uuid IS NULL OR id<$1::uuid) ORDER BY id DESC LIMIT 21", nullable(cursor))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			draft, err := scanDraft(rows)
			if err != nil {
				return err
			}
			items = append(items, draft)
		}
		return rows.Err()
	})
	if err != nil {
		writeError(w, err)
		return
	}
	next := ""
	if len(items) > 20 {
		items = items[:20]
		next = items[19].ID
	}
	writeJSON(w, 200, map[string]any{"items": items, "next_cursor": next})
}

func nullable(value string) any {
	if value == "" {
		return nil
	}
	return value
}

func readInput(w http.ResponseWriter, r *http.Request) (draftInput, error) {
	var input draftInput
	err := readContentJSON(w, r, &input)
	return input, err
}

func readContentJSON(w http.ResponseWriter, r *http.Request, output any) error {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		return requestError{415, "Gunakan JSON."}
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256*1024))
	decoder.DisallowUnknownFields()
	if decoder.Decode(output) != nil || decoder.Decode(new(any)) != io.EOF {
		return requestError{400, "Isi draf tidak valid."}
	}
	return nil
}

func (s *server) create(w http.ResponseWriter, r *http.Request, scope requestScope) {
	input, err := readInput(w, r)
	if err != nil {
		writeError(w, err)
		return
	}
	if err := resolveSources(r.Context(), &input, s.client, scope); err != nil {
		writeError(w, requestError{422, err.Error()})
		return
	}
	if err := input.normalize(nil); err != nil {
		writeError(w, requestError{422, err.Error()})
		return
	}
	if len(shared.EditorMediaIDs(input.Metadata.Layout, input.Metadata.Theme)) != 0 {
		writeError(w, requestError{422, "Salin melalui formulir atau template sumber untuk membawa gambar tersimpan."})
		return
	}
	if formMode(*input.Metadata) == quizMode {
		writeError(w, requestError{422, "Aktifkan kuis melalui pengaturan kuis pada draf yang sudah tersimpan."})
		return
	}
	var draft Draft
	err = s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		var err error
		draft, err = insertDraft(r.Context(), tx, scope, input)
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 201, draft)
}

func (s *server) get(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var draft Draft
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		var err error
		draft, err = scanDraft(tx.QueryRow(r.Context(), "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1", r.PathValue("draft")))
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, draft)
}

func (s *server) update(w http.ResponseWriter, r *http.Request, scope requestScope) {
	input, err := readInput(w, r)
	if err != nil {
		writeError(w, err)
		return
	}
	var draft Draft
	err = s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		current, err := scanDraft(tx.QueryRow(r.Context(), "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1 FOR UPDATE", r.PathValue("draft")))
		if err != nil {
			return err
		}
		// Pemeriksaan revisi dilakukan setelah kunci baris diperoleh agar dua simpan
		// dari revisi sama hanya menghasilkan satu perubahan yang ter-commit.
		if current.Revision != input.Revision {
			return requestError{409, "Draf sudah diubah editor lain. Perubahan Anda tetap tersedia."}
		}
		if err := prepareDraftEdit(r.Context(), tx, current.ID); err != nil {
			return err
		}
		if err := resolveSources(r.Context(), &input, s.client, scope); err != nil {
			return requestError{422, err.Error()}
		}
		if err := input.normalize(&current); err != nil {
			return requestError{422, err.Error()}
		}
		if input.Metadata.Mode != current.Metadata.Mode {
			return requestError{422, "Perubahan mode menggunakan pengaturan kuis."}
		}
		draft, err = persistDraftRevision(r.Context(), tx, current.ID, current.Revision, input, 0)
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, draft)
}
