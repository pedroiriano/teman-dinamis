package forms

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	shared "teman-dinamis/contracts/form"
)

type quizDocument struct {
	Revision int        `json:"revision"`
	Mode     string     `json:"mode"`
	Config   QuizConfig `json:"config"`
	Problem  string     `json:"validation_error,omitempty"`
}

// readQuiz membaca konfigurasi privat yang berlaku pada revisi tertentu.
// SourceRevision pada versi mengikat aturan penilaian ke snapshot yang sama.
func readQuiz(ctx context.Context, tx pgx.Tx, id string, revision int) (QuizConfig, error) {
	config := defaultQuizConfig()
	err := tx.QueryRow(ctx, `SELECT config FROM form_schema.quiz_revisions
		WHERE draft_id=$1 AND revision<=$2 ORDER BY revision DESC LIMIT 1`, id, revision).Scan(&config)
	if err == pgx.ErrNoRows {
		return defaultQuizConfig(), nil
	}
	if config.Questions == nil {
		config.Questions = []QuizQuestion{}
	}
	return config, err
}

func saveQuizRevision(ctx context.Context, tx pgx.Tx, scope requestScope, id string, revision int, config QuizConfig) error {
	_, err := tx.Exec(ctx, `INSERT INTO form_schema.quiz_revisions(draft_id,revision,config,saved_by)
		VALUES($1,$2,$3,$4)`, id, revision, config, scope.user.ActorID)
	return err
}

func (s *server) getQuiz(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var document quizDocument
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		draft, err := scanDraft(tx.QueryRow(r.Context(), "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1 AND created_by=$2",
			r.PathValue("draft"), scope.user.ActorID))
		if err != nil {
			return err
		}
		revision := draft.Revision
		if raw := r.PathValue("version"); raw != "" {
			version, err := strconv.Atoi(raw)
			if err != nil || version < 1 {
				return requestError{400, "Versi tidak sah."}
			}
			snapshot, err := loadVersion(r.Context(), tx, draft.ID, version)
			if err != nil {
				return err
			}
			revision = snapshot.Snapshot.SourceRevision
			draft.Metadata, draft.Fields = snapshot.Snapshot.Metadata, snapshot.Snapshot.Fields
		}
		config, err := readQuiz(r.Context(), tx, draft.ID, revision)
		if err != nil {
			return err
		}
		document = quizDocument{Revision: revision, Mode: formMode(draft.Metadata), Config: config}
		if err := validateQuiz(&config, draft.Fields); err != nil {
			document.Problem = err.Error()
		}
		return nil
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, document)
}

func (s *server) saveQuiz(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var input quizDocument
	if err := readContentJSON(w, r, &input); err != nil {
		writeError(w, err)
		return
	}
	if input.Revision < 1 || !validMode(input.Mode) || input.Problem != "" {
		writeError(w, requestError{422, "Mode atau revisi kuis tidak valid."})
		return
	}
	var draft Draft
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		ctx := r.Context()
		current, err := scanDraft(tx.QueryRow(ctx, "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1 AND created_by=$2 FOR UPDATE",
			r.PathValue("draft"), scope.user.ActorID))
		if err != nil {
			return err
		}
		if current.Revision != input.Revision {
			return requestError{409, "Revisi berubah. Pengaturan kuis lokal tetap tersedia untuk ditinjau."}
		}
		if err := validateQuiz(&input.Config, current.Fields); err != nil {
			stored, readErr := readQuiz(ctx, tx, current.ID, current.Revision)
			if readErr != nil {
				return readErr
			}
			// Pemilik boleh menonaktifkan kuis dengan konfigurasi dorman
			// yang sama setelah konten berubah. Pengaktifan memvalidasinya lagi.
			if input.Mode == quizMode || digest(input.Config) != digest(stored) {
				return requestError{422, err.Error()}
			}
		}
		if err := prepareDraftEdit(ctx, tx, current.ID); err != nil {
			return err
		}
		metadata := current.Metadata
		metadata.Mode = input.Mode
		if metadata.Purpose == "" || metadata.Purpose == "FORM" || metadata.Purpose == "SURVEY" || metadata.Purpose == quizMode {
			metadata.Purpose = input.Mode
		}
		content := draftInput{Title: current.Title, Fields: current.Fields, Field: current.Field, Metadata: &metadata}
		draft, err = persistDraftRevision(ctx, tx, current.ID, current.Revision, content, 0)
		if err != nil {
			return err
		}
		// Snapshot konten dan kunci memakai satu revisi dan satu transaksi.
		// RLS menolak INSERT privat dari editor maupun penilai.
		return saveQuizRevision(ctx, tx, scope, current.ID, draft.Revision, input.Config)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, draft)
}

func participantProjection(snapshot VersionSnapshot) (Projection, error) {
	fields, err := participantFields(snapshot.Fields)
	if err != nil {
		return Projection{}, err
	}
	compiled, err := compileLayout(fields, snapshot.Metadata.Layout)
	pdp := shared.EvaluatePDPWithIdentity(snapshot.Fields, snapshot.Metadata.PDPDeclaration, snapshot.Metadata.PDPOverrides, snapshot.Metadata.OwnerPIC,
		snapshot.Settings.CollectName, snapshot.Settings.CollectEmail)
	return Projection{Title: snapshot.Title, Description: snapshot.Metadata.Description, Theme: snapshot.Metadata.Theme,
		Fields: fields, Compiled: compiled, Layout: snapshot.Metadata.Layout, Mode: formMode(snapshot.Metadata),
		PDPNotice: pdp.Notice}, err
}

func participantFields(source []Field) ([]Field, error) {
	raw, err := json.Marshal(source)
	if err != nil {
		return nil, err
	}
	var fields []Field
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil, err
	}
	for i := range fields {
		fields[i].Config.OptionSource = ""
		for _, options := range [][]Option{fields[i].Options, fields[i].Rows, fields[i].Columns} {
			for j := range options {
				options[j].Score = nil
			}
		}
	}
	return fields, nil
}
