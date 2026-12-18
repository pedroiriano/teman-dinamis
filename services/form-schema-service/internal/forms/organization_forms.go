package forms

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type organizationForm struct {
	ID        string    `json:"id"`
	UnitID    string    `json:"unit_id"`
	Title     string    `json:"title"`
	Status    string    `json:"status"`
	UpdatedAt time.Time `json:"updated_at"`
}

type organizationCursor struct {
	Scope     string    `json:"scope"`
	AsOf      time.Time `json:"as_of"`
	ID        string    `json:"id"`
	UpdatedAt time.Time `json:"updated_at"`
}

func validOrganizationScope(scope requestScope) bool {
	return scope.user.IncludeEntity == (scope.unit == "") &&
		!slices.ContainsFunc(scope.user.OversightUnits, func(id string) bool { return !validID(id) })
}

func (s *server) organizationFormPreview(w http.ResponseWriter, r *http.Request, scope requestScope) {
	if !validOrganizationScope(scope) {
		writeError(w, requestError{503, "Ruang pengawasan belum dapat diverifikasi."})
		return
	}
	var preview struct {
		ID        string          `json:"id"`
		Title     string          `json:"title"`
		Questions json.RawMessage `json:"questions"`
	}
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		return tx.QueryRow(r.Context(), `SELECT id::text,title,questions
			FROM form_schema.preview_organization_form($1,$2::text[]::uuid[],$3,$4)`,
			scope.entity, scope.user.OversightUnits, scope.user.IncludeEntity, r.PathValue("draft")).
			Scan(&preview.ID, &preview.Title, &preview.Questions)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

func (s *server) organizationForms(w http.ResponseWriter, r *http.Request, scope requestScope) {
	params := r.URL.Query()
	query, status := strings.TrimSpace(params.Get("q")), params.Get("status")
	if utf8.RuneCountInString(query) > 200 || strings.ContainsRune(query, 0) ||
		!slices.Contains([]string{"", "DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"}, status) {
		writeError(w, requestError{400, "Pencarian atau status formulir tidak valid."})
		return
	}
	now := time.Now().UTC()
	filterUnit := params.Get("filter_unit")
	bindingParts := []any{scope.user.ActorID, scope.entity, scope.unit, query, status}
	if filterUnit != "" {
		bindingParts = append(bindingParts, filterUnit)
	}
	binding := digest(bindingParts)
	cursor := organizationCursor{Scope: binding, AsOf: now}
	var afterTime, afterID any
	if token := params.Get("after"); token != "" {
		raw, err := base64.RawURLEncoding.DecodeString(token)
		if err != nil || len(raw) > 512 || json.Unmarshal(raw, &cursor) != nil || cursor.Scope != binding ||
			!validID(cursor.ID) || cursor.UpdatedAt.IsZero() || cursor.AsOf.IsZero() ||
			cursor.AsOf.After(now.Add(time.Minute)) || cursor.UpdatedAt.After(cursor.AsOf) {
			writeError(w, requestError{400, "Kursor daftar formulir organisasi tidak valid."})
			return
		}
		afterTime, afterID = cursor.UpdatedAt, cursor.ID
	}
	if !validOrganizationScope(scope) {
		writeError(w, requestError{503, "Ruang pengawasan belum dapat diverifikasi."})
		return
	}
	items := []organizationForm{}
	units := scope.user.OversightUnits
	if filterUnit == "__entity__" {
		units = nil
	}
	includeEntity := scope.user.IncludeEntity && (filterUnit == "" || filterUnit == "__entity__")
	ctx := r.Context()
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `SELECT id::text,coalesce(unit_id::text,''),title,status,updated_at
			FROM form_schema.list_organization_forms($1,$2,$3,$4,$5,$6,$7,$8) ORDER BY updated_at DESC,id DESC`, scope.entity, units,
			includeEntity, query, status, cursor.AsOf, afterTime, afterID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item organizationForm
			if err = rows.Scan(&item.ID, &item.UnitID, &item.Title, &item.Status, &item.UpdatedAt); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	if err != nil {
		writeError(w, err)
		return
	}
	var next string
	if len(items) > collectionPageSize {
		items = items[:collectionPageSize]
		last := items[len(items)-1]
		cursor.ID, cursor.UpdatedAt = last.ID, last.UpdatedAt
		raw, _ := json.Marshal(cursor)
		next = base64.RawURLEncoding.EncodeToString(raw)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": next})
}
