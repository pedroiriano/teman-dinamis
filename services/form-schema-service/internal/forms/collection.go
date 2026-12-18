package forms

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

const collectionPageSize = 20

type collectionInput struct {
	Query    string `json:"q"`
	Access   string `json:"access"`
	Status   string `json:"status"`
	Updated  string `json:"updated"`
	Sort     string `json:"sort"`
	After    string `json:"after"`
	Folder   string `json:"folder"`
	Favorite bool   `json:"favorite"`
	Limit    int    `json:"limit,omitempty"`
}

type collectionCursor struct {
	Binding string    `json:"binding"`
	AsOf    time.Time `json:"as_of"`
	ID      string    `json:"id"`
	Updated time.Time `json:"updated_at"`
	Title   string    `json:"sort_title"`
}

type collectionItem struct {
	ID         string    `json:"id"`
	Title      string    `json:"title"`
	Code       string    `json:"code"`
	Kind       string    `json:"kind"`
	Status     string    `json:"status"`
	Pending    bool      `json:"pending"`
	AccessRole string    `json:"access_role"`
	UpdatedAt  time.Time `json:"updated_at"`
	Revision   int       `json:"revision"`
	FolderID   string    `json:"folder_id,omitempty"`
	FolderName string    `json:"folder_name,omitempty"`
	Favorite   bool      `json:"favorite,omitempty"`
}

type collectionRow struct {
	collectionItem
	SortTitle string `json:"sort_title"`
}

type collectionSummary struct {
	Visible   int64 `json:"visible"`
	Owned     int64 `json:"owned"`
	Shared    int64 `json:"shared"`
	Published int64 `json:"published"`
}

type collectionResult struct {
	Summary         collectionSummary `json:"summary"`
	Items           []collectionItem  `json:"items"`
	FilteredTotal   int64             `json:"filtered_total"`
	NextCursor      string            `json:"next_cursor"`
	ResponsesStatus string            `json:"responses_status"`
}

type collectionPreference struct {
	View string `json:"view"`
}

func readSmallJSON(w http.ResponseWriter, r *http.Request, output any) error {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		return requestError{415, "Gunakan JSON."}
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	decoder.DisallowUnknownFields()
	if decoder.Decode(output) != nil || decoder.Decode(new(any)) != io.EOF {
		return requestError{400, "Isi permintaan tidak valid."}
	}
	return nil
}

func readCollection(w http.ResponseWriter, r *http.Request, scope requestScope) (collectionInput, collectionCursor, error) {
	var input collectionInput
	var cursor collectionCursor
	if err := readSmallJSON(w, r, &input); err != nil {
		return input, cursor, err
	}
	token := input.After
	input.After = ""
	input.Query = strings.TrimSpace(input.Query)
	if input.Access == "" {
		input.Access = "ALL"
	}
	if input.Status == "" {
		input.Status = "ALL"
	}
	if input.Updated == "" {
		input.Updated = "ALL"
	}
	if input.Sort == "" {
		input.Sort = "RECENT"
	}
	if input.Limit == 0 {
		input.Limit = collectionPageSize
	}
	if utf8.RuneCountInString(input.Query) > 200 || strings.ContainsRune(input.Query, 0) ||
		(input.Folder != "" && input.Folder != "ROOT" && !validID(input.Folder)) ||
		!slices.Contains([]string{"ALL", "OWNED", "SHARED"}, input.Access) ||
		!slices.Contains([]string{"ALL", "DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED", "PENDING"}, input.Status) ||
		!slices.Contains([]string{"ALL", "WEEK", "MONTH"}, input.Updated) ||
		!slices.Contains([]string{"RECENT", "TITLE", "TITLE_DESC", "OLDEST"}, input.Sort) ||
		!slices.Contains([]int{10, 20, 50, 100}, input.Limit) {
		return input, cursor, requestError{400, "Pencarian, filter, atau urutan koleksi tidak valid."}
	}
	now := time.Now().UTC()
	limit := input.Limit
	// Kursor klien lama yang memakai ukuran bawaan tetap dapat dipakai.
	if limit == collectionPageSize {
		input.Limit = 0
	}
	binding := digest([]any{scope.user.ActorID, scope.entity, scope.unit, input})
	input.Limit = limit
	if token == "" {
		return input, collectionCursor{Binding: binding, AsOf: now}, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(raw) > 4096 || json.Unmarshal(raw, &cursor) != nil ||
		cursor.Binding != binding || !validID(cursor.ID) || cursor.Updated.IsZero() ||
		cursor.AsOf.IsZero() || cursor.AsOf.After(now.Add(time.Minute)) || len(cursor.Title) > 1600 ||
		strings.ContainsRune(cursor.Title, 0) {
		return input, cursor, requestError{400, "Kursor koleksi tidak valid untuk filter dan lingkup ini."}
	}
	return input, cursor, nil
}

func (s *server) collection(w http.ResponseWriter, r *http.Request, scope requestScope) {
	input, cursor, err := readCollection(w, r, scope)
	if err != nil {
		writeError(w, err)
		return
	}
	ctx := r.Context()
	result := collectionResult{Items: []collectionItem{}, ResponsesStatus: "UNAVAILABLE"}
	var rows []collectionRow
	var cutoff *time.Time
	if input.Updated != "ALL" {
		days := 7
		if input.Updated == "MONTH" {
			days = 30
		}
		from := cursor.AsOf.AddDate(0, 0, -days)
		cutoff = &from
	}
	// Fragmen SQL hanya berasal dari pilihan tetap. ID memecahkan seri
	// pada judul/waktu dan membuat halaman berikutnya berdasar posisi baris.
	order, onward := "updated_at DESC,id DESC", "(updated_at,id)<($9::timestamptz,$8::uuid)"
	switch input.Sort {
	case "OLDEST":
		order, onward = "updated_at,id", "(updated_at,id)>($9::timestamptz,$8::uuid)"
	case "TITLE":
		order, onward = "sort_title,id", "(sort_title,id)>($9::text COLLATE \"C\",$8::uuid)"
	case "TITLE_DESC":
		order, onward = "sort_title DESC,id DESC", "(sort_title,id)<($9::text COLLATE \"C\",$8::uuid)"
	}
	// Daftar dan total memakai snapshot SQL yang sama dari baris lolos RLS.
	// Metadata respons dibatasi untuk tampilan koleksi. Isi draf, settings,
	// jawaban, ACL, dan audit dibaca melalui kontrak yang terpisah.
	// Kursor judul tetap memakai huruf kecil dan urutan biner. Kolasi bawaan
	// PostgreSQL menjaga pemetaan huruf kecil ini konsisten pada libc dan ICU.
	statement := `WITH visible AS MATERIALIZED (
		SELECT d.id,d.title,lower(d.title COLLATE pg_catalog.pg_c_utf8) COLLATE "C" AS sort_title,coalesce(w.code,'') AS code,
			coalesce(d.metadata->>'document_code','') AS document_code,
			CASE WHEN d.metadata->>'mode'='QUIZ' THEN 'QUIZ' ELSE coalesce(nullif(d.metadata->>'purpose',''),'FORM') END AS kind,
			coalesce(w.effective_status,'DRAFT') AS status,coalesce(w.sequence<>w.acked_sequence,false) AS pending,
			form_schema.draft_access(d.id,d.created_by) AS access_role,greatest(d.updated_at,w.updated_at) AS updated_at,
			d.revision,f.id AS folder_id,coalesce(f.name,'') AS folder_name,coalesce(org.favorite,false) AS favorite
		FROM form_schema.drafts d LEFT JOIN form_schema.workflows w ON w.draft_id=d.id
		LEFT JOIN form_schema.collection_organization org ON org.draft_id=d.id
		LEFT JOIN form_schema.collection_folders f ON f.id=org.folder_id
		WHERE d.entity_id=$1 AND d.unit_id IS NOT DISTINCT FROM $2::uuid
	), search AS MATERIALIZED (
		SELECT form_schema.collection_search_key($3::text) COLLATE "C" AS term
	), filtered AS (
		SELECT visible.* FROM visible CROSS JOIN search WHERE
			($3='' OR strpos(form_schema.collection_search_key(title) COLLATE "C", search.term)>0
				OR strpos(form_schema.collection_search_key(code) COLLATE "C", search.term)>0
				OR strpos(form_schema.collection_search_key(document_code) COLLATE "C", search.term)>0
				OR strpos(form_schema.collection_search_key(folder_name) COLLATE "C", search.term)>0)
			AND ($4='ALL' OR ($4='OWNED' AND access_role='OWNER') OR ($4='SHARED' AND access_role IN ('VIEW','EDIT')))
			AND ($5='ALL' OR $5=status OR ($5='PENDING' AND pending))
			AND ($6::timestamptz IS NULL OR updated_at BETWEEN $6 AND $7::timestamptz)
			AND ($11='' OR ($11='ROOT' AND folder_id IS NULL) OR folder_id=nullif(nullif($11,''),'ROOT')::uuid)
			AND (NOT $12::boolean OR favorite)
	), page AS (
		SELECT * FROM filtered
		WHERE $8::uuid IS NULL OR ` + onward + `
		ORDER BY ` + order + ` LIMIT $10
	)
	SELECT count(*),count(*) FILTER (WHERE access_role='OWNER'),
		count(*) FILTER (WHERE access_role IN ('VIEW','EDIT')),count(*) FILTER (WHERE status='PUBLISHED'),
		(SELECT count(*) FROM filtered),
		(SELECT coalesce(jsonb_agg(to_jsonb(page)-'document_code' ORDER BY ` + order + `),'[]'::jsonb) FROM page)
	FROM visible`
	var position any = cursor.Updated
	if input.Sort == "TITLE" || input.Sort == "TITLE_DESC" {
		position = cursor.Title
	}
	err = s.scoped(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, statement, scope.entity, nullable(scope.unit), input.Query, input.Access, input.Status,
			cutoff, cursor.AsOf, nullable(cursor.ID), position, input.Limit+1, input.Folder, input.Favorite).Scan(&result.Summary.Visible, &result.Summary.Owned,
			&result.Summary.Shared, &result.Summary.Published, &result.FilteredTotal, &rows)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	if len(rows) > input.Limit {
		rows = rows[:input.Limit]
		last := rows[input.Limit-1]
		cursor.ID, cursor.Updated, cursor.Title = last.ID, last.UpdatedAt, last.SortTitle
		raw, _ := json.Marshal(cursor)
		result.NextCursor = base64.RawURLEncoding.EncodeToString(raw)
	}
	for _, row := range rows {
		result.Items = append(result.Items, row.collectionItem)
	}
	writeJSON(w, 200, result)
}

func (s *server) collectionBranchSummary(w http.ResponseWriter, r *http.Request, scope requestScope) {
	if !slices.Contains(scope.user.Permissions, "form:create") {
		writeError(w, requestError{403, "Akses koleksi pribadi ditolak."})
		return
	}
	if !validOrganizationScope(scope) {
		writeError(w, requestError{503, "Ruang pengawasan belum dapat diverifikasi."})
		return
	}
	ctx := r.Context()
	var summary collectionSummary
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		// Gunakan cakupan IAM, lalu hitung hanya draf yang dimiliki atau dibagikan ke aktor.
		return tx.QueryRow(ctx, `SELECT visible,owned,shared,published
			FROM form_schema.collection_branch_summary($1,$2::text[]::uuid[],$3)`,
			scope.entity, scope.user.OversightUnits, scope.user.IncludeEntity).
			Scan(&summary.Visible, &summary.Owned, &summary.Shared, &summary.Published)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, struct {
		collectionSummary
		IncludesDescendants bool `json:"includes_descendants"`
	}{summary, scope.unit != "" && slices.ContainsFunc(scope.user.OversightUnits, func(id string) bool { return id != scope.unit })})
}

func (s *server) collectionPreference(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx := r.Context()
	var preference collectionPreference
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT coalesce((SELECT view_mode FROM form_schema.collection_preferences
			WHERE actor_id=$1),'CARD')`, scope.user.ActorID).Scan(&preference.View)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, preference)
}

func (s *server) saveCollectionPreference(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var preference collectionPreference
	if err := readSmallJSON(w, r, &preference); err != nil {
		writeError(w, err)
		return
	}
	if !slices.Contains([]string{"CARD", "LIST", "TABLE"}, preference.View) {
		writeError(w, requestError{422, "Pilih tampilan Kartu, Daftar, atau Tabel."})
		return
	}
	ctx := r.Context()
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO form_schema.collection_preferences(actor_id,view_mode) VALUES($1,$2)
			ON CONFLICT(actor_id) DO UPDATE SET view_mode=excluded.view_mode`, scope.user.ActorID, preference.View)
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, preference)
}
