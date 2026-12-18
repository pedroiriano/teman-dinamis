package forms

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	shared "teman-dinamis/contracts/form"
)

// hydrate melengkapi default draf/snapshot F2.1 saat dibaca, tanpa mengubah data
// historis. field tetap menjadi proyeksi pertama bagi pemanggil lama.
func hydrate(d *Draft) error {
	for i := range d.Fields {
		if err := validateField(&d.Fields[i]); err != nil {
			return err
		}
	}
	if len(d.Fields) > 0 {
		d.Field = d.Fields[0]
	}
	if len(d.Compiled) == 0 || string(d.Compiled) == "{}" {
		compiled, err := compileLayout(d.Fields, d.Metadata.Layout)
		if err != nil {
			return err
		}
		d.Compiled = compiled
	}
	assessment := shared.EvaluatePDP(d.Fields, d.Metadata.PDPDeclaration, d.Metadata.PDPOverrides, d.Metadata.OwnerPIC)
	d.PDPAssessment = &assessment
	return nil
}

func insertDraft(ctx context.Context, tx pgx.Tx, scope requestScope, input draftInput) (Draft, error) {
	compiled, err := compileLayout(input.Fields, input.Metadata.Layout)
	if err != nil {
		return Draft{}, requestError{422, "Skema tidak dapat dikompilasi."}
	}
	draft, err := scanDraft(tx.QueryRow(ctx, `INSERT INTO form_schema.drafts
 (entity_id,unit_id,created_by,title,field_id,field_label,field_required,fields,metadata,compiled_schema)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING `+columns,
		scope.entity, nullable(scope.unit), scope.user.ActorID, input.Title, input.Field.ID, input.Field.Label,
		input.Field.Required, input.Fields, input.Metadata, compiled))
	if err != nil {
		return Draft{}, err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO form_schema.workflows(draft_id) VALUES($1) ON CONFLICT(draft_id) DO NOTHING", draft.ID); err != nil {
		return Draft{}, err
	}
	return draft, snapshot(ctx, tx, draft.ID)
}

func snapshot(ctx context.Context, tx pgx.Tx, id string) error {
	return snapshotFrom(ctx, tx, id, 0)
}

func snapshotFrom(ctx context.Context, tx pgx.Tx, id string, source int) error {
	// Snapshot hanya INSERT dan satu transaksi dengan revisi aktif. Role runtime
	// tidak mempunyai UPDATE/DELETE riwayat; konflik tidak meninggalkan snapshot.
	_, err := tx.Exec(ctx, `INSERT INTO form_schema.draft_revisions
 (draft_id,revision,title,fields,metadata,compiled_schema,saved_at,restored_from,saved_by)
 SELECT id,revision,title,fields,metadata,compiled_schema,updated_at,nullif($2::integer,0),
 nullif(current_setting('td.actor_id',true),'')::uuid FROM form_schema.drafts WHERE id=$1`, id, source)
	return err
}

// persistDraftRevision menerima draf yang sudah dikunci dan input yang
// dinormalisasi. Konten, skema kompilasi, dan snapshot disimpan atomik.
func persistDraftRevision(ctx context.Context, tx pgx.Tx, id string, revision int, input draftInput, source int) (Draft, error) {
	if err := pinEditorMedia(ctx, tx, id, input.Metadata.Layout, input.Metadata.Theme); err != nil {
		return Draft{}, err
	}
	compiled, err := compileLayout(input.Fields, input.Metadata.Layout)
	if err != nil {
		return Draft{}, requestError{422, "Skema tidak dapat dikompilasi."}
	}
	draft, err := scanDraft(tx.QueryRow(ctx, `UPDATE form_schema.drafts
		SET title=$2,field_label=$3,field_required=$4,revision=revision+1,updated_at=now(),fields=$6,metadata=$7,compiled_schema=$8
		WHERE id=$1 AND revision=$5 RETURNING `+columns,
		id, input.Title, input.Field.Label, input.Field.Required, revision, input.Fields, input.Metadata, compiled))
	if err != nil {
		return Draft{}, err
	}
	return draft, snapshotFrom(ctx, tx, id, source)
}

func (s *server) history(w http.ResponseWriter, r *http.Request, scope requestScope) {
	revision, err := strconv.Atoi(r.PathValue("revision"))
	if err != nil || revision < 1 {
		writeError(w, requestError{400, "Revisi tidak valid."})
		return
	}
	var draft Draft
	err = s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		var err error
		draft, err = readRevision(r.Context(), tx, r.PathValue("draft"), revision)
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, draft)
}

func readRevision(ctx context.Context, tx pgx.Tx, id string, revision int) (Draft, error) {
	var draft Draft
	// JOIN memakai RLS kedua tabel sehingga ID/revisi tidak melewati kepemilikan.
	var fields, metadata json.RawMessage
	err := tx.QueryRow(ctx, `SELECT d.id::text,d.entity_id::text,coalesce(d.unit_id::text,''),
   d.created_by::text,h.title,h.fields,h.metadata,h.compiled_schema,h.revision,h.saved_at
   FROM form_schema.draft_revisions h JOIN form_schema.drafts d ON d.id=h.draft_id
   WHERE d.id=$1 AND h.revision=$2`, id, revision).Scan(
		&draft.ID, &draft.EntityID, &draft.UnitID, &draft.CreatedBy, &draft.Title, &fields, &metadata,
		&draft.Compiled, &draft.Revision, &draft.UpdatedAt)
	if err != nil {
		return draft, err
	}
	if err = json.Unmarshal(fields, &draft.Fields); err != nil {
		return draft, err
	}
	if err = json.Unmarshal(metadata, &draft.Metadata); err != nil {
		return draft, err
	}
	return draft, hydrate(&draft)
}

func cloneFieldsAndIDs(source []Field) ([]Field, map[string]string) {
	// Semua ID lokal diganti dan referensi kondisional dipetakan ulang; data
	// respons tidak dibaca oleh layanan skema maupun operasi ini.
	fields := slices.Clone(source)
	fieldTypes := make(map[string]string, len(fields))
	ids := map[string]string{}
	for i := range fields {
		field := &fields[i]
		fieldTypes[field.ID] = field.Type
		ids[field.ID] = newID()
		field.ID = ids[field.ID]
		field.Config.OptionSource = "" // Salinan memakai snapshot opsi mandiri.
		field.Options, field.Rows, field.Columns = slices.Clone(field.Options), slices.Clone(field.Rows), slices.Clone(field.Columns)
		for _, list := range [][]Option{field.Options, field.Rows, field.Columns} {
			for j := range list {
				ids[list[j].ID] = newID()
				list[j].ID = ids[list[j].ID]
				list[j].Score = nil
			}
		}
	}
	for i := range fields {
		if original := fields[i].Condition; original != nil {
			c := *original
			c.FieldID = ids[original.FieldID]
			// Hanya tipe pilihan merujuk ID opsi. Teks yang kebetulan
			// berbentuk UUID harus tetap menjadi nilai literalnya.
			if slices.Contains([]string{"select_combo", "radio_group", "checkbox_group"}, fieldTypes[original.FieldID]) {
				if value, ok := original.Value.(string); ok {
					c.Value = ids[value]
				}
			}
			fields[i].Condition = &c
		}
	}
	return fields, ids
}

func cloneDraft(source Draft) draftInput {
	title := []rune(strings.TrimSpace(source.Title))
	if len(title) > 190 {
		title = title[:190]
	}
	fields, ids := cloneFieldsAndIDs(source.Fields)
	source.Metadata.Layout = cloneLayout(source.Metadata.Layout, ids)
	if source.Metadata.Mode == quizMode {
		// Salinan konten mendapat konfigurasi kuis privatnya sendiri
		// ketika diaktifkan pemilik. Kunci sumber tidak ikut jalur salinan.
		source.Metadata.Mode = "FORM"
		if source.Metadata.Purpose == quizMode {
			source.Metadata.Purpose = "FORM"
		}
	}
	return draftInput{Title: string(title) + " (salinan)", Fields: fields, Metadata: &source.Metadata}
}

func (s *server) duplicate(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var draft Draft
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		source, err := scanDraft(tx.QueryRow(r.Context(), "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1 AND created_by=$2",
			r.PathValue("draft"), scope.user.ActorID))
		if err != nil {
			return err
		}
		input := cloneDraft(source)
		if err := input.normalize(nil); err != nil {
			return err
		}
		draft, err = insertDraft(r.Context(), tx, scope, input)
		if err != nil {
			return err
		}
		return copyEditorMedia(r.Context(), tx, editorMediaOwner{draft: source.ID}, editorMediaOwner{draft: draft.ID},
			shared.EditorMediaIDs(input.Metadata.Layout, input.Metadata.Theme), false)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 201, draft)
}
