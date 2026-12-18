package forms

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

type revisionSummary struct {
	Revision     int       `json:"revision"`
	Title        string    `json:"title"`
	SavedAt      time.Time `json:"saved_at"`
	RestoredFrom int       `json:"restored_from,omitempty"`
}

func (s *server) listRevisions(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var before any
	if cursor := r.URL.Query().Get("before"); cursor != "" {
		number, err := strconv.ParseInt(cursor, 10, 32)
		if err != nil || number < 1 {
			writeError(w, requestError{400, "Kursor revisi tidak valid."})
			return
		}
		before = int32(number)
	}
	ctx, id := r.Context(), r.PathValue("draft")
	items := []revisionSummary{}
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		var visible bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM form_schema.drafts WHERE id=$1)", id).Scan(&visible); err != nil {
			return err
		}
		if !visible {
			return pgx.ErrNoRows
		}
		rows, err := tx.Query(ctx, `SELECT revision,title,saved_at,coalesce(restored_from,0)
			FROM form_schema.draft_revisions WHERE draft_id=$1 AND ($2::integer IS NULL OR revision<$2)
			ORDER BY revision DESC LIMIT 21`, id, before)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item revisionSummary
			if err := rows.Scan(&item.Revision, &item.Title, &item.SavedAt, &item.RestoredFrom); err != nil {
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
	next := 0
	if len(items) > 20 {
		items = items[:20]
		next = items[19].Revision
	}
	writeJSON(w, 200, map[string]any{"items": items, "next_cursor": next})
}

func (s *server) restoreRevision(w http.ResponseWriter, r *http.Request, scope requestScope) {
	source, err := strconv.ParseInt(r.PathValue("revision"), 10, 32)
	if err != nil || source < 1 {
		writeError(w, requestError{400, "Revisi sumber tidak valid."})
		return
	}
	var input struct {
		Revision int `json:"revision"`
	}
	if err := readSmallJSON(w, r, &input); err != nil {
		writeError(w, err)
		return
	}
	if input.Revision < 1 {
		writeError(w, requestError{422, "Revisi draf saat ini wajib diisi."})
		return
	}
	ctx, id := r.Context(), r.PathValue("draft")
	var result Draft
	err = s.scoped(ctx, scope, func(tx pgx.Tx) error {
		var revision int
		var owner, metadataJSON string
		if err := tx.QueryRow(ctx, `SELECT revision,created_by::text,metadata::text FROM form_schema.drafts WHERE id=$1
			AND form_schema.draft_access(id,created_by) IN ('OWNER','EDIT') FOR UPDATE`, id).Scan(&revision, &owner, &metadataJSON); err != nil {
			return err
		}
		if revision != input.Revision {
			return requestError{409, "Draf sudah diubah editor lain. Muat revisi terkini sebelum memulihkan."}
		}
		if int(source) == revision {
			return requestError{422, "Pilih revisi sebelumnya untuk dipulihkan."}
		}
		historical, err := readRevision(ctx, tx, id, int(source))
		if err != nil {
			return err
		}
		var currentMetadata Metadata
		if err := json.Unmarshal([]byte(metadataJSON), &currentMetadata); err != nil {
			return err
		}
		isOwner := owner == scope.user.ActorID
		if !isOwner {
			// EDIT memulihkan konten, sementara mode dan kunci tetap
			// mengikuti keadaan aktif yang hanya bisa dikelola pemilik.
			historical.Metadata.Mode = currentMetadata.Mode
		}
		if err := prepareDraftEdit(ctx, tx, id); err != nil {
			return err
		}
		// Gunakan opsi dari snapshot. Menghubungi sumber opsi eksternal
		// saat restore dapat mengganti makna opsi dan merusak referensi.
		restored := draftInput{Title: historical.Title, Fields: historical.Fields, Metadata: &historical.Metadata}
		if err := restored.normalize(nil); err != nil {
			return requestError{422, "Struktur revisi lama tidak dapat dipulihkan."}
		}
		result, err = persistDraftRevision(ctx, tx, id, revision, restored, int(source))
		if err != nil || !isOwner {
			return err
		}
		config, err := readQuiz(ctx, tx, id, int(source))
		if err != nil {
			return err
		}
		return saveQuizRevision(ctx, tx, scope, id, result.Revision, config)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, result)
}
