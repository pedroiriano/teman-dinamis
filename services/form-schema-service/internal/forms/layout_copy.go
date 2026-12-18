package forms

import (
	"net/http"
	"slices"

	"github.com/jackc/pgx/v5"
	shared "teman-dinamis/contracts/form"
)

type fieldPreferences struct {
	Images  map[string]Media `json:"images,omitempty"`
	Shuffle []string         `json:"shuffle_options,omitempty"`
}

func copyFieldPreferences(source *Layout, ids map[string]string) fieldPreferences {
	if source == nil {
		return fieldPreferences{}
	}
	mapped := fieldPreferences{Images: map[string]Media{}}
	for id, image := range source.Images {
		if next := ids[id]; next != "" {
			mapped.Images[next] = image
		}
	}
	for _, id := range source.Shuffle {
		if next := ids[id]; next != "" {
			mapped.Shuffle = append(mapped.Shuffle, next)
		}
	}
	return mapped
}

func cloneLayout(source *Layout, ids map[string]string) *Layout {
	if source == nil {
		return nil
	}
	for _, section := range source.Sections {
		ids[section.ID] = newID()
		for _, item := range section.Items {
			if item.Kind != "field" {
				ids[item.ID] = newID()
			}
		}
	}
	target := func(id string) string {
		if id == "END" {
			return id
		}
		return ids[id]
	}
	preferences := copyFieldPreferences(source, ids)
	result := &Layout{Sections: slices.Clone(source.Sections), Images: preferences.Images, Shuffle: preferences.Shuffle}
	for index := range result.Sections {
		section := &result.Sections[index]
		section.ID, section.Next = ids[section.ID], target(section.Next)
		section.Routes = slices.Clone(section.Routes)
		for i, route := range section.Routes {
			section.Routes[i] = Route{Field: ids[route.Field], Option: ids[route.Option], Target: target(route.Target)}
		}
		section.Checks = slices.Clone(section.Checks)
		for i, check := range section.Checks {
			section.Checks[i] = Math{Left: ids[check.Left], Right: ids[check.Right], Operator: check.Operator}
		}
		section.Items = slices.Clone(section.Items)
		for i := range section.Items {
			item := &section.Items[i]
			item.ID = ids[item.ID]
			if item.Math != nil {
				rule := *item.Math
				if rule.Left != "" {
					rule.Left = ids[rule.Left]
				}
				if rule.Right != "" {
					rule.Right = ids[rule.Right]
				}
				if len(rule.Operands) > 0 {
					remapped := make([]string, len(rule.Operands))
					for k, op := range rule.Operands {
						remapped[k] = ids[op]
					}
					rule.Operands = remapped
				}
				item.Math = &rule
			}
		}
	}
	return result
}

func (s *server) importQuestions(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var input struct {
		Source   string   `json:"source_id"`
		Revision int      `json:"source_revision"`
		IDs      []string `json:"field_ids"`
	}
	if err := readSmallJSON(w, r, &input); err != nil {
		writeError(w, err)
		return
	}
	destination := r.PathValue("draft")
	if !validID(input.Source) || !validID(destination) || input.Source == destination || input.Revision < 1 ||
		len(input.IDs) == 0 || len(input.IDs) > 100 {
		writeError(w, requestError{422, "Pilih pertanyaan dari formulir lain yang dapat diakses."})
		return
	}
	selected := map[string]bool{}
	for _, id := range input.IDs {
		if !validID(id) || selected[id] {
			writeError(w, requestError{422, "Pilihan pertanyaan tidak valid atau ganda."})
			return
		}
		selected[id] = true
	}
	var result struct {
		Fields []Field `json:"fields"`
		fieldPreferences
	}
	ctx := r.Context()
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		// Kedua objek memakai RLS di lingkup sesi yang sama. Hak baca
		// pada sumber tidak memberikan hak edit pada tujuan.
		if err := editableMediaDraft(ctx, tx, destination, true); err != nil {
			return err
		}
		source, err := scanDraft(tx.QueryRow(ctx, "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1", input.Source))
		if err != nil {
			return err
		}
		if input.Revision != source.Revision {
			return requestError{409, "Formulir sumber berubah. Buka ulang pilihan pertanyaan."}
		}
		fields := []Field{}
		for _, field := range source.Fields {
			if !selected[field.ID] {
				continue
			}
			if field.Condition != nil && !selected[field.Condition.FieldID] {
				return requestError{422, "Sertakan pertanyaan yang dirujuk kondisi."}
			}
			fields = append(fields, field)
		}
		if len(fields) != len(selected) {
			return requestError{422, "Pertanyaan bukan bagian dari formulir sumber."}
		}
		var ids map[string]string
		result.Fields, ids = cloneFieldsAndIDs(fields)
		result.fieldPreferences = copyFieldPreferences(source.Metadata.Layout, ids)
		assets := shared.EditorMediaIDs(&Layout{Images: result.fieldPreferences.Images}, nil)
		if len(assets) == 0 {
			return nil
		}
		if err := editorMediaCapacity(ctx, tx, destination, 0); err != nil {
			return err
		}
		if err := copyEditorMedia(ctx, tx, editorMediaOwner{draft: input.Source}, editorMediaOwner{draft: destination}, assets, true); err != nil {
			return err
		}
		return editorMediaCapacity(ctx, tx, destination, 0)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, result)
}
