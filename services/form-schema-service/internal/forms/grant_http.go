package forms

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type accessPage[T any] struct {
	Items      []T    `json:"items"`
	NextCursor string `json:"next_cursor"`
}

type accessSubject struct {
	ID    string `json:"id"`
	Email string `json:"email"`
}

type accessGrant struct {
	SubjectID  string `json:"id"`
	Email      string `json:"email,omitempty"`
	Eligible   bool   `json:"eligible"`
	AccessRole string `json:"access_role"`
	Grader     bool   `json:"grader"`
	Revision   int64  `json:"revision"`
}

type grantInput struct {
	AccessRole string `json:"access_role"`
	Grader     *bool  `json:"grader"`
	Revision   *int64 `json:"revision"`
}

func requireOwner(ctx context.Context, tx pgx.Tx, scope requestScope, draft string, lock bool) error {
	query := "SELECT id::text FROM form_schema.drafts WHERE id=$1 AND created_by=$2"
	if lock {
		query += " FOR UPDATE"
	}
	return tx.QueryRow(ctx, query, draft, scope.user.ActorID).Scan(&draft)
}

func (s *server) formSubjects(r *http.Request, scope requestScope, query url.Values) (accessPage[accessSubject], error) {
	var items accessPage[accessSubject]
	query.Set("unit", scope.unit)
	endpoint := s.iamURL + "/internal/entities/" + scope.entity + "/form-subjects?" + query.Encode()
	check, err := http.NewRequestWithContext(r.Context(), http.MethodGet, endpoint, nil)
	if err != nil {
		return items, err
	}
	cookie, err := r.Cookie("__Host-td_session")
	if err != nil {
		return items, requestError{401, "Sesi berakhir. Masuk kembali."}
	}
	check.AddCookie(cookie)
	check.Header.Set("Authorization", "Bearer "+s.serviceKey)
	response, err := s.client.Do(check)
	if err != nil {
		return items, err
	}
	defer response.Body.Close()
	if response.StatusCode == 401 || response.StatusCode == 403 {
		return items, requestError{response.StatusCode, "Akses lingkup ditolak. Muat kembali sesi Anda."}
	}
	if response.StatusCode != 200 ||
		json.NewDecoder(io.LimitReader(response.Body, 64*1024)).Decode(&items) != nil ||
		items.Items == nil || len(items.Items) > 20 {
		return items, errors.New("invalid IAM form subjects response")
	}
	return items, nil
}

func (s *server) listCandidates(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx := r.Context()
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		return requireOwner(ctx, tx, scope, r.PathValue("draft"), false)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		writeError(w, requestError{415, "Gunakan JSON."})
		return
	}
	var input struct {
		Query string `json:"q"`
		After string `json:"after"`
	}
	// Email yang dicari berada di badan, sehingga URL log gateway tidak
	// membawa alamat email. Permintaan tetap dilindungi Origin dan sesi.
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
		writeError(w, requestError{400, "Filter pencarian akun tidak valid."})
		return
	}
	search := strings.TrimSpace(input.Query)
	if size := utf8.RuneCountInString(search); size < 3 || size > 100 || (input.After != "" && !validID(input.After)) {
		writeError(w, requestError{400, "Masukkan 3–100 karakter alamat email dan kursor yang valid."})
		return
	}
	items, err := s.formSubjects(r, scope, url.Values{"q": {search}, "after": {input.After}})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, items)
}

func (s *server) listGrants(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, draft := r.Context(), r.PathValue("draft")
	after := r.URL.Query().Get("after")
	if after != "" && !validID(after) {
		writeError(w, requestError{400, "Kursor tidak valid."})
		return
	}
	page := accessPage[accessGrant]{Items: []accessGrant{}}
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		if err := requireOwner(ctx, tx, scope, draft, false); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT coalesce(a.actor_id,g.actor_id)::text,coalesce(a.access_role,'NONE'),
			g.actor_id IS NOT NULL,coalesce((SELECT max(revision) FROM form_schema.access_events e
				WHERE e.draft_id=$1 AND e.subject_id=coalesce(a.actor_id,g.actor_id)),0)
			FROM (SELECT actor_id,access_role FROM form_schema.draft_acl WHERE draft_id=$1) a
			FULL JOIN (SELECT actor_id FROM form_schema.grader_assignments WHERE draft_id=$1) g USING(actor_id)
			WHERE ($2::uuid IS NULL OR coalesce(a.actor_id,g.actor_id)>$2)
			ORDER BY coalesce(a.actor_id,g.actor_id) LIMIT 21`, draft, nullable(after))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item accessGrant
			if err := rows.Scan(&item.SubjectID, &item.AccessRole, &item.Grader, &item.Revision); err != nil {
				return err
			}
			page.Items = append(page.Items, item)
		}
		return rows.Err()
	})
	if err != nil {
		writeError(w, err)
		return
	}
	if len(page.Items) > 20 {
		page.Items = page.Items[:20]
		page.NextCursor = page.Items[19].SubjectID
	}
	if len(page.Items) > 0 {
		ids := make([]string, 0, len(page.Items))
		for _, item := range page.Items {
			ids = append(ids, item.SubjectID)
		}
		subjects, err := s.formSubjects(r, scope, url.Values{"id": ids})
		if err != nil {
			writeError(w, err)
			return
		}
		names := make(map[string]string, len(subjects.Items))
		for _, item := range subjects.Items {
			names[item.ID] = item.Email
		}
		for index, item := range page.Items {
			page.Items[index].Email, page.Items[index].Eligible = names[item.SubjectID]
		}
	}
	writeJSON(w, 200, page)
}

func readGrantInput(w http.ResponseWriter, r *http.Request) (grantInput, error) {
	var input grantInput
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		return input, requestError{415, "Gunakan JSON."}
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF ||
		input.Grader == nil || input.Revision == nil || *input.Revision < 0 {
		return input, requestError{400, "Isi perubahan akses tidak valid."}
	}
	switch input.AccessRole {
	case "NONE", "VIEW", "EDIT":
		return input, nil
	default:
		return input, requestError{422, "Pilih akses Lihat, Edit, atau Tanpa kolaborasi."}
	}
}

func readGrant(ctx context.Context, tx pgx.Tx, draft, subject string) (accessGrant, error) {
	current := accessGrant{SubjectID: subject}
	err := tx.QueryRow(ctx, `SELECT
		coalesce((SELECT access_role FROM form_schema.draft_acl WHERE draft_id=$1 AND actor_id=$2),'NONE'),
		EXISTS(SELECT 1 FROM form_schema.grader_assignments WHERE draft_id=$1 AND actor_id=$2),
		coalesce((SELECT max(revision) FROM form_schema.access_events WHERE draft_id=$1 AND subject_id=$2),0)`,
		draft, subject).Scan(&current.AccessRole, &current.Grader, &current.Revision)
	return current, err
}

func (s *server) getGrant(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, draft, subject := r.Context(), r.PathValue("draft"), r.PathValue("subject")
	if !validID(subject) {
		writeError(w, requestError{400, "ID akun tidak valid."})
		return
	}
	var grant accessGrant
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		if err := requireOwner(ctx, tx, scope, draft, false); err != nil {
			return err
		}
		var err error
		grant, err = readGrant(ctx, tx, draft, subject)
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	subjects, err := s.formSubjects(r, scope, url.Values{"id": {subject}})
	if err != nil {
		writeError(w, err)
		return
	}
	if len(subjects.Items) != 1 || subjects.Items[0].ID != subject {
		writeError(w, requestError{404, "Akun tidak ditemukan pada lingkup formulir."})
		return
	}
	grant.Email, grant.Eligible = subjects.Items[0].Email, true
	writeJSON(w, 200, grant)
}

func (s *server) saveGrant(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, draft, subject := r.Context(), r.PathValue("draft"), r.PathValue("subject")
	if !validID(subject) {
		writeError(w, requestError{400, "ID akun tidak valid."})
		return
	}
	input, err := readGrantInput(w, r)
	if err != nil {
		writeError(w, err)
		return
	}
	var current accessGrant
	err = s.scoped(ctx, scope, func(tx pgx.Tx) error {
		// Urutan kunci sama dengan simpan draf/publikasi. Perubahan ACL dan
		// audit commit bersama; revisi audit mencegah penulisan ulang data usang.
		if err := requireOwner(ctx, tx, scope, draft, true); err != nil {
			return err
		}
		if subject == scope.user.ActorID {
			return requestError{422, "Grup akses pemilik berasal dari kepemilikan formulir."}
		}
		var err error
		current, err = readGrant(ctx, tx, draft, subject)
		if err != nil {
			return err
		}
		changedRole := input.AccessRole != current.AccessRole
		changedGrader := *input.Grader != current.Grader
		if !changedRole && !changedGrader {
			return nil
		}
		if *input.Revision != current.Revision {
			return requestError{409, "Akses sudah berubah. Muat data terbaru sebelum menyimpan."}
		}
		// Akun nonaktif masih bisa dicabut. Hanya penambahan/perubahan
		// izin yang memerlukan pembuktian kelayakan target dari IAM.
		if (changedRole && input.AccessRole != "NONE") || (changedGrader && *input.Grader) {
			subjects, err := s.formSubjects(r, scope, url.Values{"id": {subject}})
			if err != nil {
				return err
			}
			if len(subjects.Items) != 1 || subjects.Items[0].ID != subject {
				return requestError{422, "Akun tidak memiliki penugasan internal aktif pada lingkup formulir."}
			}
		}
		if changedRole {
			if input.AccessRole == "NONE" {
				_, err = tx.Exec(ctx, "DELETE FROM form_schema.draft_acl WHERE draft_id=$1 AND actor_id=$2", draft, subject)
			} else {
				_, err = tx.Exec(ctx, `INSERT INTO form_schema.draft_acl(draft_id,actor_id,access_role) VALUES($1,$2,$3)
					ON CONFLICT(draft_id,actor_id) DO UPDATE SET access_role=excluded.access_role`, draft, subject, input.AccessRole)
			}
			if err != nil {
				return err
			}
		}
		if changedGrader {
			if *input.Grader {
				_, err = tx.Exec(ctx, "INSERT INTO form_schema.grader_assignments(draft_id,actor_id,entity_id,unit_id) VALUES($1,$2,$3,$4)",
					draft, subject, scope.entity, nullable(scope.unit))
			} else {
				_, err = tx.Exec(ctx, "DELETE FROM form_schema.grader_assignments WHERE draft_id=$1 AND actor_id=$2", draft, subject)
			}
			if err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `INSERT INTO form_schema.access_events(draft_id,subject_id,revision,actor_id,entity_id,unit_id,
			old_role,new_role,old_grader,new_grader) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
			draft, subject, current.Revision+1, scope.user.ActorID, scope.entity, nullable(scope.unit), current.AccessRole,
			input.AccessRole, current.Grader, *input.Grader)
		if err != nil {
			return err
		}
		current.AccessRole, current.Grader, current.Revision = input.AccessRole, *input.Grader, current.Revision+1
		return nil
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"id": current.SubjectID, "access_role": current.AccessRole,
		"grader": current.Grader, "revision": current.Revision})
}

func (s *server) gradingAccess(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx := r.Context()
	var assigned bool
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM form_schema.grader_assignments
			WHERE draft_id=$1 AND actor_id=$2)`, r.PathValue("draft"), scope.user.ActorID).Scan(&assigned)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	if !assigned {
		writeError(w, pgx.ErrNoRows)
		return
	}
	writeJSON(w, 200, map[string]bool{"assigned": true})
}
