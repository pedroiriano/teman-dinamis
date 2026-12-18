package forms

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	shared "teman-dinamis/contracts/form"
)

type templateSummary struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Purpose     string `json:"purpose"`
	Audience    string `json:"audience"`
	CanEdit     bool   `json:"can_edit,omitempty"`
	CanDelete   bool   `json:"can_delete,omitempty"`
}

type formTemplate struct {
	templateSummary
	Fields []Field `json:"fields"`
	Layout *Layout `json:"layout,omitempty"`
}

type templateInput struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Audience    string `json:"audience,omitempty"`
	Revision    int    `json:"revision,omitempty"`
}

func (scope requestScope) canManageUnitTemplates() bool {
	// IAM menilai peran dalam unit aktif. Hak manajerial mengatur
	// jangkauan template dan tidak mengganti syarat owner draf sumber.
	return scope.unit != "" && slices.Contains(scope.user.Permissions, "rbac:role:assign")
}

func (s *server) searchTemplates(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var input struct {
		Query    string `json:"q"`
		Audience string `json:"audience"`
		Purpose  string `json:"purpose"`
		Before   string `json:"before"`
	}
	if err := readSmallJSON(w, r, &input); err != nil {
		writeError(w, err)
		return
	}
	input.Query = strings.TrimSpace(input.Query)
	if input.Purpose == "" {
		input.Purpose = "ALL"
	}
	if input.Audience == "" {
		input.Audience = "ALL"
	}
	if !textLength(input.Query, 200, false) || (input.Purpose != "ALL" && !validPurpose(input.Purpose)) ||
		!slices.Contains([]string{"ALL", "BUILTIN", "PERSONAL", "UNIT"}, input.Audience) ||
		(input.Before != "" && !validID(input.Before)) {
		writeError(w, requestError{400, "Pencarian atau filter template tidak valid."})
		return
	}
	presets := []templateSummary{}
	if input.Before == "" && (input.Audience == "ALL" || input.Audience == "BUILTIN") {
		needle := foldUnicodeSearchKey(input.Query)
		for _, preset := range builtInTemplates {
			if (input.Purpose == "ALL" || input.Purpose == preset.Purpose) &&
				strings.Contains(foldUnicodeSearchKey(preset.Title+" "+preset.Description), needle) {
				presets = append(presets, preset.templateSummary)
			}
		}
	}
	page := accessPage[templateSummary]{Items: []templateSummary{}}
	if input.Audience != "BUILTIN" {
		ctx := r.Context()
		err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
			// Gunakan form_schema.collection_search_key agar pencarian template konsisten lintas kolasi libc dan ICU.
			rows, err := tx.Query(ctx, `SELECT id::text,title,description,purpose,audience,actor_id=$1
				FROM form_schema.templates
				WHERE ($2='ALL' OR audience=$2) AND ($3='ALL' OR purpose=$3)
				AND ($4='' OR strpos(form_schema.collection_search_key(title||' '||description) COLLATE "C", form_schema.collection_search_key($4) COLLATE "C")>0)
				AND ($5::uuid IS NULL OR id<$5) ORDER BY id DESC LIMIT 21`,
				scope.user.ActorID, input.Audience, input.Purpose, input.Query, nullable(input.Before))
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var item templateSummary
				if err := rows.Scan(&item.ID, &item.Title, &item.Description, &item.Purpose, &item.Audience, &item.CanDelete); err != nil {
					return err
				}
				item.CanEdit = item.CanDelete && (item.Audience == "PERSONAL" || scope.canManageUnitTemplates())
				page.Items = append(page.Items, item)
			}
			return rows.Err()
		})
		if err != nil {
			writeError(w, err)
			return
		}
	}
	if len(page.Items) > 20 {
		page.Items = page.Items[:20]
		page.NextCursor = page.Items[19].ID
	}
	writeJSON(w, 200, map[string]any{
		"builtins": presets, "items": page.Items, "next_cursor": page.NextCursor, "can_manage_unit": scope.canManageUnitTemplates(),
	})
}

func loadTemplate(ctx context.Context, tx pgx.Tx, scope requestScope, id string) (formTemplate, error) {
	if strings.HasPrefix(id, "builtin-") {
		for _, item := range builtInTemplates {
			if item.ID == id {
				return item, nil
			}
		}
		return formTemplate{}, pgx.ErrNoRows
	}
	if !validID(id) {
		return formTemplate{}, requestError{400, "ID template tidak valid."}
	}
	var item formTemplate
	err := tx.QueryRow(ctx, `SELECT id::text,title,description,purpose,audience,actor_id=$2,fields,layout
		FROM form_schema.templates WHERE id=$1`, id, scope.user.ActorID).
		Scan(&item.ID, &item.Title, &item.Description, &item.Purpose, &item.Audience, &item.CanDelete, &item.Fields, &item.Layout)
	item.CanEdit = item.CanDelete && (item.Audience == "PERSONAL" || scope.canManageUnitTemplates())
	return item, err
}

func writeTemplateError(w http.ResponseWriter, err error) {
	if errors.Is(err, pgx.ErrNoRows) {
		err = requestError{404, "Template tidak ditemukan pada ruang kerja ini."}
	}
	writeError(w, err)
}

func (s *server) getTemplate(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx := r.Context()
	var item formTemplate
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		var err error
		item, err = loadTemplate(ctx, tx, scope, r.PathValue("template"))
		return err
	})
	if err != nil {
		writeTemplateError(w, err)
		return
	}
	writeJSON(w, 200, item)
}

func (s *server) useTemplate(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx := r.Context()
	var draft Draft
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		item, err := loadTemplate(ctx, tx, scope, r.PathValue("template"))
		if err != nil {
			return err
		}
		fields, ids := cloneFieldsAndIDs(item.Fields)
		input := draftInput{Title: item.Title, Fields: fields,
			Metadata: &Metadata{Description: item.Description, Purpose: item.Purpose, Layout: cloneLayout(item.Layout, ids)}}
		if err := input.normalize(nil); err != nil {
			return requestError{422, "Struktur template tidak dapat digunakan."}
		}
		draft, err = insertDraft(ctx, tx, scope, input)
		if err != nil {
			return err
		}
		return copyEditorMedia(ctx, tx, editorMediaOwner{template: item.ID}, editorMediaOwner{draft: draft.ID},
			shared.EditorMediaIDs(input.Metadata.Layout, nil), false)
	})
	if err != nil {
		writeTemplateError(w, err)
		return
	}
	writeJSON(w, 201, draft)
}

func readTemplateInput(w http.ResponseWriter, r *http.Request) (templateInput, error) {
	var input templateInput
	if err := readSmallJSON(w, r, &input); err != nil {
		return input, err
	}
	input.Title, input.Description = strings.TrimSpace(input.Title), strings.TrimSpace(input.Description)
	if !textLength(input.Title, 200, true) || !textLength(input.Description, 1000, false) {
		return input, requestError{422, "Nama template wajib diisi hingga 200 karakter. Deskripsi maksimal 1.000 karakter."}
	}
	return input, nil
}

func (s *server) saveTemplate(w http.ResponseWriter, r *http.Request, scope requestScope) {
	input, err := readTemplateInput(w, r)
	if err != nil {
		writeError(w, err)
		return
	}
	if !slices.Contains([]string{"PERSONAL", "UNIT"}, input.Audience) || input.Revision < 1 {
		writeError(w, requestError{422, "Pilih jangkauan dan sertakan revisi draf tersimpan."})
		return
	}
	if input.Audience == "UNIT" && !scope.canManageUnitTemplates() {
		writeError(w, requestError{403, "Anda belum memiliki izin membuat template unit."})
		return
	}
	ctx := r.Context()
	id := r.PathValue("draft")
	out := templateSummary{Title: input.Title, Description: input.Description, Audience: input.Audience, CanEdit: true, CanDelete: true}
	err = s.scoped(ctx, scope, func(tx pgx.Tx) error {
		source, err := scanDraft(tx.QueryRow(ctx, "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1 AND created_by=$2", id, scope.user.ActorID))
		if err != nil {
			return err
		}
		if source.Revision != input.Revision {
			return requestError{409, "Draf sudah berubah. Muat ulang sebelum menyimpan template."}
		}
		out.Purpose = source.Metadata.Purpose
		if out.Purpose == "" {
			out.Purpose = "FORM"
		}
		// Proyeksi memakai allowlist: tidak ada metadata PIC, kode,
		// pengaturan publikasi, ACL, nilai, atau sumber opsi internal.
		fields, ids := cloneFieldsAndIDs(source.Fields)
		snapshot := draftInput{Title: out.Title, Fields: fields, Metadata: &Metadata{Layout: cloneLayout(source.Metadata.Layout, ids)}}
		if err := snapshot.normalize(nil); err != nil {
			return requestError{422, "Struktur draf tidak dapat digunakan sebagai template."}
		}
		if err := tx.QueryRow(ctx, `INSERT INTO form_schema.templates(actor_id,entity_id,unit_id,audience,title,description,purpose,fields,layout)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id::text`, scope.user.ActorID, scope.entity, nullable(scope.unit),
			out.Audience, out.Title, out.Description, out.Purpose, snapshot.Fields, snapshot.Metadata.Layout).Scan(&out.ID); err != nil {
			return err
		}
		return copyEditorMedia(ctx, tx, editorMediaOwner{draft: id}, editorMediaOwner{template: out.ID},
			shared.EditorMediaIDs(snapshot.Metadata.Layout, nil), false)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 201, out)
}

func (s *server) renameTemplate(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, id := r.Context(), r.PathValue("template")
	if !validID(id) {
		writeTemplateError(w, pgx.ErrNoRows)
		return
	}
	input, err := readTemplateInput(w, r)
	if err != nil {
		writeError(w, err)
		return
	}
	if input.Audience != "" || input.Revision != 0 {
		writeError(w, requestError{422, "Perubahan template hanya menerima nama dan deskripsi."})
		return
	}
	err = s.scoped(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE form_schema.templates SET title=$1,description=$2 WHERE id=$3 AND actor_id=$4
			AND (audience='PERSONAL' OR $5)`, input.Title, input.Description, id, scope.user.ActorID, scope.canManageUnitTemplates())
		if err == nil && tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return err
	})
	if err != nil {
		writeTemplateError(w, err)
		return
	}
	w.WriteHeader(204)
}

func (s *server) removeTemplate(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, id := r.Context(), r.PathValue("template")
	if !validID(id) {
		writeTemplateError(w, pgx.ErrNoRows)
		return
	}
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "DELETE FROM form_schema.templates WHERE id=$1 AND actor_id=$2", id, scope.user.ActorID)
		if err == nil && tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return err
	})
	if err != nil {
		writeTemplateError(w, err)
		return
	}
	w.WriteHeader(204)
}

// foldUnicodeSearchKey menyelaraskan pencarian preset built-in di memori dengan
// form_schema.collection_search_key (lipat İ/U+0130 dan i+U+0307 menjadi i biasa).
func foldUnicodeSearchKey(value string) string {
	lowered := strings.ToLower(strings.ReplaceAll(value, "\u0130", "i"))
	return strings.ReplaceAll(lowered, "i\u0307", "i")
}
