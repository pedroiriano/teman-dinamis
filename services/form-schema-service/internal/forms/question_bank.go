package forms

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	sharedquiz "teman-dinamis/contracts/quiz"
)

type questionBankItem struct {
	ID         string                   `json:"id"`
	EntityID   string                   `json:"entity_id"`
	UnitID     string                   `json:"unit_id,omitempty"`
	CreatedBy  string                   `json:"created_by"`
	Visibility string                   `json:"visibility"`
	Title      string                   `json:"title"`
	Field      Field                    `json:"field"`
	QuizRule   *sharedquiz.QuizQuestion `json:"quiz_rule,omitempty"`
	Tags       []string                 `json:"tags"`
	Difficulty string                   `json:"difficulty,omitempty"`
	CreatedAt  time.Time                `json:"created_at"`
	UpdatedAt  time.Time                `json:"updated_at"`
}

func cleanBankTags(raw []string) ([]string, error) {
	if len(raw) > 8 {
		return nil, requestError{422, "Maksimal 8 tag per item bank soal."}
	}
	out := make([]string, 0, len(raw))
	seen := map[string]bool{}
	for _, t := range raw {
		v := strings.TrimSpace(t)
		if v == "" {
			continue
		}
		if !textLength(v, 40, true) {
			return nil, requestError{422, "Panjang tag maksimal 40 karakter."}
		}
		k := strings.ToLower(v)
		if !seen[k] {
			seen[k] = true
			out = append(out, v)
		}
	}
	return out, nil
}

// cloneFieldWithFreshIDs menyalin definisi field bank soal dengan UUID baru untuk
// pertanyaan dan seluruh opsi/baris/kolom serta memetakan ulang kunci jawaban kuis.
func cloneFieldWithFreshIDs(src Field, rule *sharedquiz.QuizQuestion) (Field, *sharedquiz.QuizQuestion) {
	cloned := src
	cloned.ID = newID()
	cloned.Condition = nil
	optMap := map[string]string{}
	if len(src.Options) > 0 {
		cloned.Options = make([]Option, len(src.Options))
		for i, o := range src.Options {
			nextID := newID()
			optMap[o.ID] = nextID
			o.ID = nextID
			cloned.Options[i] = o
		}
	}
	if len(src.Rows) > 0 {
		cloned.Rows = make([]Option, len(src.Rows))
		for i, r := range src.Rows {
			r.ID = newID()
			cloned.Rows[i] = r
		}
	}
	if len(src.Columns) > 0 {
		cloned.Columns = make([]Option, len(src.Columns))
		for i, c := range src.Columns {
			c.ID = newID()
			cloned.Columns[i] = c
		}
	}
	if rule == nil {
		return cloned, nil
	}
	nextRule := *rule
	nextRule.FieldID = cloned.ID
	if len(rule.Answer) > 0 && len(optMap) > 0 {
		var single string
		if json.Unmarshal(rule.Answer, &single) == nil {
			if mapped, ok := optMap[single]; ok {
				nextRule.Answer, _ = json.Marshal(mapped)
			}
		} else {
			var multi []string
			if json.Unmarshal(rule.Answer, &multi) == nil {
				remapped := make([]string, 0, len(multi))
				for _, oldID := range multi {
					if mapped, ok := optMap[oldID]; ok {
						remapped = append(remapped, mapped)
					}
				}
				nextRule.Answer, _ = json.Marshal(remapped)
			}
		}
	}
	return cloned, &nextRule
}

func (s *server) listQuestionBank(w http.ResponseWriter, r *http.Request, scope requestScope) {
	tagFilter := strings.TrimSpace(r.URL.Query().Get("tag"))
	diffFilter := strings.TrimSpace(r.URL.Query().Get("difficulty"))
	qFilter := strings.TrimSpace(r.URL.Query().Get("q"))
	items := []questionBankItem{}
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		// Gunakan form_schema.collection_search_key agar pencarian bank soal identik lintas kolasi libc/ICU
		// dan tidak memperlakukan karakter % atau _ pada masukan pengguna sebagai wildcard SQL.
		rows, err := tx.Query(r.Context(), `SELECT id::text, entity_id::text, coalesce(unit_id::text,''), created_by::text,
			visibility, title, field, quiz_rule, tags, difficulty, created_at, updated_at
			FROM form_schema.question_bank
			WHERE ($1 = '' OR difficulty = $1)
			  AND ($2 = '' OR $2 = ANY(tags))
			  AND ($3 = '' OR strpos(form_schema.collection_search_key(title) COLLATE "C", form_schema.collection_search_key($3) COLLATE "C") > 0)
			ORDER BY updated_at DESC LIMIT 100`, diffFilter, tagFilter, qFilter)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var it questionBankItem
			var fieldRaw, ruleRaw []byte
			if err := rows.Scan(&it.ID, &it.EntityID, &it.UnitID, &it.CreatedBy, &it.Visibility,
				&it.Title, &fieldRaw, &ruleRaw, &it.Tags, &it.Difficulty, &it.CreatedAt, &it.UpdatedAt); err != nil {
				return err
			}
			_ = json.Unmarshal(fieldRaw, &it.Field)
			if len(ruleRaw) > 0 && string(ruleRaw) != "null" {
				var qr sharedquiz.QuizQuestion
				if json.Unmarshal(ruleRaw, &qr) == nil {
					it.QuizRule = &qr
				}
			}
			if it.Tags == nil {
				it.Tags = []string{}
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *server) createQuestionBankItem(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var req struct {
		Title      string                   `json:"title"`
		Field      Field                    `json:"field"`
		QuizRule   *sharedquiz.QuizQuestion `json:"quiz_rule,omitempty"`
		Tags       []string                 `json:"tags,omitempty"`
		Difficulty string                   `json:"difficulty,omitempty"`
		Visibility string                   `json:"visibility,omitempty"`
	}
	if err := decodeStrictJSON(r, &req); err != nil {
		writeError(w, requestError{400, "Permintaan bank soal tidak valid."})
		return
	}
	if req.Visibility == "" {
		req.Visibility = "PRIVATE"
	}
	if req.Visibility != "PRIVATE" && req.Visibility != "UNIT" {
		writeError(w, requestError{422, "Visibilitas bank soal harus PRIVATE atau UNIT."})
		return
	}
	if req.Difficulty != "" && !slices.Contains([]string{"EASY", "MEDIUM", "HARD"}, req.Difficulty) {
		writeError(w, requestError{422, "Tingkat kesulitan harus EASY, MEDIUM, atau HARD."})
		return
	}
	tags, err := cleanBankTags(req.Tags)
	if err != nil {
		writeError(w, err)
		return
	}
	// Normalisasi & validasi field dengan validator draf kanonis.
	candidate := draftInput{Title: "Validasi Bank Soal", Fields: []Field{req.Field}}
	if err := candidate.normalize(nil); err != nil {
		writeError(w, requestError{422, err.Error()})
		return
	}
	cleanField := candidate.Fields[0]
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = cleanField.Label
	}
	if !textLength(title, 300, true) {
		writeError(w, requestError{422, "Judul item bank soal wajib diisi maksimal 300 karakter."})
		return
	}
	var cleanRule *sharedquiz.QuizQuestion
	if req.QuizRule != nil {
		ruleCopy := *req.QuizRule
		ruleCopy.FieldID = cleanField.ID
		ruleCopy.Tags = tags
		ruleCopy.Difficulty = req.Difficulty
		cfg := QuizConfig{SchemaVersion: 1, Release: "MANUAL", Visibility: QuizVisibility{Total: true}, Questions: []QuizQuestion{ruleCopy}}
		if err := validateQuiz(&cfg, []Field{cleanField}); err != nil {
			writeError(w, requestError{422, err.Error()})
			return
		}
		cleanRule = &ruleCopy
	}
	var created questionBankItem
	err = s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		fieldJSON, _ := json.Marshal(cleanField)
		var ruleJSON any
		if cleanRule != nil {
			raw, _ := json.Marshal(cleanRule)
			ruleJSON = raw
		}
		return tx.QueryRow(r.Context(), `INSERT INTO form_schema.question_bank
			(entity_id, unit_id, created_by, visibility, title, field, quiz_rule, tags, difficulty)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			RETURNING id::text, created_at, updated_at`,
			scope.entity, nullable(scope.unit), scope.user.ActorID, req.Visibility,
			title, fieldJSON, ruleJSON, tags, req.Difficulty).Scan(&created.ID, &created.CreatedAt, &created.UpdatedAt)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	created.EntityID = scope.entity
	created.UnitID = scope.unit
	created.CreatedBy = scope.user.ActorID
	created.Visibility = req.Visibility
	created.Title = title
	created.Field = cleanField
	created.QuizRule = cleanRule
	created.Tags = tags
	created.Difficulty = req.Difficulty
	writeJSON(w, http.StatusCreated, created)
}

func (s *server) deleteQuestionBankItem(w http.ResponseWriter, r *http.Request, scope requestScope) {
	itemID := r.PathValue("item")
	if !validID(itemID) {
		writeError(w, requestError{400, "ID bank soal tidak valid."})
		return
	}
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(r.Context(), `DELETE FROM form_schema.question_bank WHERE id=$1`, itemID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return nil
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, requestError{404, "Item bank soal tidak ditemukan atau bukan milik Anda."})
			return
		}
		writeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// importFromQuestionBank menyalin 1..25 soal dari bank soal ke draf aktif dengan
// UUID baru (tidak pernah membagi ID dengan bank soal) beserta aturan kuisnya bila ada.
func (s *server) importFromQuestionBank(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, draftID := r.Context(), r.PathValue("draft")
	var req struct {
		Revision int      `json:"revision"`
		ItemIDs  []string `json:"item_ids"`
	}
	if err := decodeStrictJSON(r, &req); err != nil || req.Revision < 1 || len(req.ItemIDs) < 1 || len(req.ItemIDs) > 25 {
		writeError(w, requestError{422, "Pilih 1–25 item bank soal dan sertakan revisi draf aktif."})
		return
	}
	for _, id := range req.ItemIDs {
		if !validID(id) {
			writeError(w, requestError{422, "ID item bank soal tidak valid."})
			return
		}
	}
	var updated Draft
	var importedCount int
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		current, err := scanDraft(tx.QueryRow(ctx, "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1 AND form_schema.draft_access(id,created_by) IN ('OWNER','EDIT') FOR UPDATE", draftID))
		if err != nil {
			return err
		}
		if current.Revision != req.Revision {
			return requestError{409, "Revisi draf berubah. Muat ulang sebelum mengimpor bank soal."}
		}
		if len(current.Fields)+len(req.ItemIDs) > 100 {
			return requestError{422, "Jumlah total pertanyaan melebihi batas 100 pertanyaan."}
		}
		nextFields := slices.Clone(current.Fields)
		quizCfg, err := readQuiz(ctx, tx, current.ID, current.Revision)
		if err != nil {
			return err
		}
		addedRules := false
		for _, itemID := range req.ItemIDs {
			var fieldRaw, ruleRaw []byte
			err := tx.QueryRow(ctx, `SELECT field, quiz_rule FROM form_schema.question_bank WHERE id=$1`, itemID).Scan(&fieldRaw, &ruleRaw)
			if errors.Is(err, pgx.ErrNoRows) {
				return requestError{404, "Salah satu item bank soal tidak ditemukan pada lingkup Anda."}
			}
			if err != nil {
				return err
			}
			var srcField Field
			if err := json.Unmarshal(fieldRaw, &srcField); err != nil {
				return err
			}
			var srcRule *sharedquiz.QuizQuestion
			if len(ruleRaw) > 0 && string(ruleRaw) != "null" {
				var qr sharedquiz.QuizQuestion
				if json.Unmarshal(ruleRaw, &qr) == nil {
					srcRule = &qr
				}
			}
			clonedField, clonedRule := cloneFieldWithFreshIDs(srcField, srcRule)
			nextFields = append(nextFields, clonedField)
			if clonedRule != nil {
				quizCfg.Questions = append(quizCfg.Questions, *clonedRule)
				addedRules = true
			}
			importedCount++
		}
		if err := prepareDraftEdit(ctx, tx, current.ID); err != nil {
			return err
		}
		meta := current.Metadata
		if meta.Layout != nil && len(meta.Layout.Sections) > 0 {
			last := len(meta.Layout.Sections) - 1
			for i := len(current.Fields); i < len(nextFields); i++ {
				meta.Layout.Sections[last].Items = append(meta.Layout.Sections[last].Items, LayoutItem{Kind: "field", ID: nextFields[i].ID})
			}
		}
		content := draftInput{Title: current.Title, Field: nextFields[0], Fields: nextFields, Metadata: &meta}
		updated, err = persistDraftRevision(ctx, tx, current.ID, current.Revision, content, 0)
		if err != nil {
			return err
		}
		if addedRules && validateQuiz(&quizCfg, updated.Fields) == nil {
			if err := saveQuizRevision(ctx, tx, scope, updated.ID, updated.Revision, quizCfg); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"draft": updated, "imported": importedCount})
}
