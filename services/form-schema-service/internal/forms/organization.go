package forms

import (
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type folder struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

func (s *server) listFolders(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx := r.Context()
	after := r.URL.Query().Get("after")
	if after != "" && !validID(after) {
		writeError(w, requestError{400, "Kursor folder tidak valid."})
		return
	}
	page := accessPage[folder]{Items: []folder{}}
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `SELECT id::text,name FROM form_schema.collection_folders
			WHERE ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT 51`, nullable(after))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item folder
			if err := rows.Scan(&item.ID, &item.Name); err != nil {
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
	if len(page.Items) > 50 {
		page.Items = page.Items[:50]
		page.NextCursor = page.Items[49].ID
	}
	writeJSON(w, 200, page)
}

func (s *server) createFolder(w http.ResponseWriter, r *http.Request, scope requestScope) {
	s.saveFolder(w, r, scope, "")
}

func (s *server) renameFolder(w http.ResponseWriter, r *http.Request, scope requestScope) {
	s.saveFolder(w, r, scope, r.PathValue("folder"))
}

func (s *server) saveFolder(w http.ResponseWriter, r *http.Request, scope requestScope, id string) {
	if id != "" && !validID(id) {
		writeError(w, requestError{400, "ID folder tidak valid."})
		return
	}
	var input struct {
		Name string `json:"name"`
	}
	if err := readSmallJSON(w, r, &input); err != nil {
		writeError(w, err)
		return
	}
	name := strings.TrimSpace(input.Name)
	if !textLength(name, 100, true) {
		writeError(w, requestError{422, "Nama folder wajib diisi hingga 100 karakter."})
		return
	}
	ctx := r.Context()
	var out folder
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		if id != "" {
			return tx.QueryRow(ctx, `UPDATE form_schema.collection_folders SET name=$1 WHERE id=$2
				RETURNING id::text,name`, name, id).Scan(&out.ID, &out.Name)
		}
		return tx.QueryRow(ctx, `INSERT INTO form_schema.collection_folders(actor_id,entity_id,unit_id,name)
			VALUES($1,$2,$3,$4) RETURNING id::text,name`, scope.user.ActorID, scope.entity, nullable(scope.unit), name).
			Scan(&out.ID, &out.Name)
	})
	var dbError *pgconn.PgError
	if errors.As(err, &dbError) && dbError.Code == "23505" {
		err = requestError{409, "Nama folder sudah ada di ruang kerja ini."}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		err = requestError{404, "Folder tidak ditemukan pada ruang kerja ini."}
	}
	if err != nil {
		writeError(w, err)
		return
	}
	status := 201
	if id != "" {
		status = 200
	}
	writeJSON(w, status, out)
}

func (s *server) removeFolder(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, id := r.Context(), r.PathValue("folder")
	if !validID(id) {
		writeError(w, requestError{400, "ID folder tidak valid."})
		return
	}
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "DELETE FROM form_schema.collection_folders WHERE id=$1", id)
		if err == nil && tag.RowsAffected() == 0 {
			return requestError{404, "Folder tidak ditemukan pada ruang kerja ini."}
		}
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	w.WriteHeader(204)
}

type organizationInput struct {
	FolderID *string `json:"folder_id"`
	Favorite *bool   `json:"favorite"`
}

func (s *server) readOrganization(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var result struct {
		FolderID   string `json:"folder_id"`
		FolderName string `json:"folder_name"`
		Favorite   bool   `json:"favorite"`
	}
	ctx := r.Context()
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT coalesce(f.id::text,''),coalesce(f.name,''),coalesce(o.favorite,false)
		FROM form_schema.drafts d LEFT JOIN form_schema.collection_organization o ON o.draft_id=d.id
		LEFT JOIN form_schema.collection_folders f ON f.id=o.folder_id WHERE d.id=$1`,
			r.PathValue("draft")).Scan(&result.FolderID, &result.FolderName, &result.Favorite)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, result)
}

func (s *server) organizeDraft(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var input organizationInput
	if err := readSmallJSON(w, r, &input); err != nil {
		writeError(w, err)
		return
	}
	if (input.FolderID == nil && input.Favorite == nil) ||
		(input.FolderID != nil && *input.FolderID != "" && !validID(*input.FolderID)) {
		writeError(w, requestError{422, "Folder atau penanda favorit tidak valid."})
		return
	}
	ctx, id := r.Context(), r.PathValue("draft")
	var target any
	if input.FolderID != nil {
		target = nullable(*input.FolderID)
	}
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		var visible string
		if err := tx.QueryRow(ctx, "SELECT id::text FROM form_schema.drafts WHERE id=$1", id).Scan(&visible); err != nil {
			return err
		}
		if target != nil {
			// Kunci referensi sampai commit agar hapus/memindah folder
			// bersamaan tidak menghasilkan lokasi yang tidak sah.
			err := tx.QueryRow(ctx, "SELECT id::text FROM form_schema.collection_folders WHERE id=$1 FOR KEY SHARE", target).Scan(&visible)
			if errors.Is(err, pgx.ErrNoRows) {
				return requestError{404, "Folder tidak ditemukan pada ruang kerja ini."}
			}
			if err != nil {
				return err
			}
		}
		// Setiap perubahan hanya menyentuh properti yang dikirim. Upsert
		// menserialisasi perubahan favorit dan folder untuk akun yang sama.
		_, err := tx.Exec(ctx, `INSERT INTO form_schema.collection_organization AS org(actor_id,draft_id,folder_id,favorite)
			VALUES($1,$2,$3,coalesce($4::boolean,false)) ON CONFLICT(actor_id,draft_id) DO UPDATE
			SET folder_id=CASE WHEN $5 THEN excluded.folder_id ELSE org.folder_id END,
				favorite=coalesce($4::boolean,org.favorite)`, scope.user.ActorID, id, target, input.Favorite, input.FolderID != nil)
		return err
	})
	var dbError *pgconn.PgError
	if errors.As(err, &dbError) && dbError.Code == "42501" {
		err = pgx.ErrNoRows // Akses objek bisa dicabut sebelum upsert.
	}
	if err != nil {
		writeError(w, err)
		return
	}
	w.WriteHeader(204)
}

func (s *server) renameDraft(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var input struct {
		Title    string `json:"title"`
		Revision int    `json:"revision"`
	}
	if err := readSmallJSON(w, r, &input); err != nil {
		writeError(w, err)
		return
	}
	title := strings.TrimSpace(input.Title)
	if !textLength(title, 200, true) || input.Revision < 1 {
		writeError(w, requestError{422, "Judul dan revisi asal wajib diisi."})
		return
	}
	ctx, id := r.Context(), r.PathValue("draft")
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		var revision int
		var current string
		if err := tx.QueryRow(ctx, `SELECT revision,title FROM form_schema.drafts WHERE id=$1
			AND form_schema.draft_access(id,created_by) IN ('OWNER','EDIT') FOR UPDATE`, id).Scan(&revision, &current); err != nil {
			return err
		}
		if revision != input.Revision {
			return requestError{409, "Draf sudah berubah. Muat ulang sebelum mengganti judul."}
		}
		if current == title {
			return nil
		}
		if err := prepareDraftEdit(ctx, tx, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "UPDATE form_schema.drafts SET title=$1,revision=revision+1,updated_at=now() WHERE id=$2", title, id); err != nil {
			return err
		}
		return snapshot(ctx, tx, id)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	w.WriteHeader(204)
}
