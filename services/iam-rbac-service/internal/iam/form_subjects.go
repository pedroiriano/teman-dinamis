package iam

import (
	"crypto/subtle"
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

func (s *server) formService(next func(http.ResponseWriter, *http.Request, actor)) http.HandlerFunc {
	authenticated := s.authenticated(next)
	return func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+s.serviceKey)) != 1 {
			fail(w, http.StatusUnauthorized, "Identitas layanan tidak valid.")
			return
		}
		authenticated(w, r)
	}
}

type formSubject struct {
	ID    string `json:"id"`
	Email string `json:"email"`
}

func (s *server) formSubjects(w http.ResponseWriter, r *http.Request, user actor) {
	query := r.URL.Query()
	entity, unit := r.PathValue("entity"), query.Get("unit")
	search, ids, after := strings.TrimSpace(query.Get("q")), query["id"], query.Get("after")
	if !validID(entity) || (unit != "" && !validID(unit)) || (after != "" && !validID(after)) ||
		len(ids) > 20 || slices.ContainsFunc(ids, func(id string) bool { return !validID(id) }) ||
		(len(ids) > 0 && (search != "" || after != "")) ||
		(len(ids) == 0 && (utf8.RuneCountInString(search) < 3 || utf8.RuneCountInString(search) > 100)) {
		fail(w, http.StatusBadRequest, "Filter pencarian akun tidak valid.")
		return
	}
	ctx := r.Context()
	items := make([]formSubject, 0)
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `SELECT id::text,email FROM iam.form_subjects(
			$1,nullif($2,'')::uuid,$3,$4,$5::text[]::uuid[],nullif($6,'')::uuid) ORDER BY id`,
			entity, unit, formMemberRoles, search, ids, after)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item formSubject
			if err := rows.Scan(&item.ID, &item.Email); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	if err != nil {
		unavailable(w, "read form subjects")
		return
	}
	next := ""
	if len(items) > 20 {
		items = items[:20]
		next = items[19].ID
	}
	respond(w, http.StatusOK, map[string]any{"items": items, "next_cursor": next})
}
