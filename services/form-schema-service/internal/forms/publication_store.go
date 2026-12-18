package forms

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	shared "teman-dinamis/contracts/form"
	sharedquiz "teman-dinamis/contracts/quiz"
)

const workflowColumns = `draft_id::text,code,revision,review_required,review_state,review_revision,
approved_revision,coalesce(approved_by::text,''),approved_at,reason,settings,desired_status,
effective_status,desired_version,effective_version,sequence,acked_sequence,updated_at,
EXISTS (SELECT 1 FROM form_schema.commands c WHERE c.draft_id=workflows.draft_id AND c.sequence=workflows.sequence
    AND c.status='PENDING' AND NOT c.owner_authorized)`

func readWorkflow(ctx context.Context, tx pgx.Tx, id string, lock bool) (Workflow, error) {
	query := "SELECT " + workflowColumns + " FROM form_schema.workflows WHERE draft_id=$1"
	if lock {
		query += " FOR UPDATE"
	}
	var w Workflow
	err := tx.QueryRow(ctx, query, id).Scan(&w.DraftID, &w.Code, &w.Revision, &w.ReviewRequired, &w.ReviewState,
		&w.ReviewRevision, &w.ApprovedRevision, &w.ApprovedBy, &w.ApprovedAt, &w.Reason, &w.Settings,
		&w.DesiredStatus, &w.EffectiveStatus, &w.DesiredVersion, &w.EffectiveVersion, &w.Sequence, &w.AckedSequence,
		&w.UpdatedAt, &w.OwnerConfirmationRequired)
	w.Pending = w.Sequence != w.AckedSequence
	return w, err
}

func prepareDraftEdit(ctx context.Context, tx pgx.Tx, id string) error {
	w, err := readWorkflow(ctx, tx, id, true)
	if err != nil {
		return err
	}
	if w.editableStatus() == "ARCHIVED" {
		return requestError{409, "Formulir diarsipkan; draf tidak dapat diubah."}
	}
	// Revisi workflow ikut naik untuk menggagalkan aksi dari draf lama.
	// Simpan tidak menyentuh review historis, snapshot terbit atau outbox.
	_, err = tx.Exec(ctx, `UPDATE form_schema.workflows SET revision=revision+1,updated_at=now()
 WHERE draft_id=$1`, id)
	return err
}

func (s *server) workflow(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var state Workflow
	var pdpAssessment shared.PDPAssessment
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		// Metadata persetujuan lama hanya boleh dibaca pemilik.
		draft, err := scanDraft(tx.QueryRow(r.Context(), "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1 AND created_by=$2",
			r.PathValue("draft"), scope.user.ActorID))
		if err != nil {
			return err
		}
		state, err = readWorkflow(r.Context(), tx, draft.ID, false)
		if err != nil {
			return err
		}
		pdpAssessment = shared.EvaluatePDPWithIdentity(draft.Fields, draft.Metadata.PDPDeclaration, draft.Metadata.PDPOverrides, draft.Metadata.OwnerPIC,
			state.Settings.CollectName, state.Settings.CollectEmail)
		if state.Sequence > 0 {
			var delivery Delivery
			if err = tx.QueryRow(r.Context(), `SELECT id::text,status,attempts,last_error,next_attempt
    FROM form_schema.commands WHERE draft_id=$1 AND sequence=$2`, state.DraftID, state.Sequence).
				Scan(&delivery.ID, &delivery.Status, &delivery.Attempts, &delivery.Error, &delivery.NextAttempt); err != nil {
				return err
			}
			state.Delivery = &delivery
		}
		return nil
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{
		"workflow":       state,
		"pdp_assessment": pdpAssessment,
		"pdp_capabilities": map[string]bool{
			"collect_general":  slices.Contains(scope.user.Permissions, "pdp:collect:general"),
			"collect_specific": slices.Contains(scope.user.Permissions, "pdp:collect:specific"),
		},
		"capabilities": map[string]bool{
			"response_intake": false, "token_access": false, "sso_access": false, "search_index_delivery": false,
		},
	})
}

func readWorkflowInput(w http.ResponseWriter, r *http.Request) (workflowInput, error) {
	var input workflowInput
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		return input, requestError{415, "Gunakan JSON."}
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
		return input, requestError{400, "Permintaan transisi tidak valid."}
	}
	input.Reason = strings.TrimSpace(input.Reason)
	if input.Revision < 1 || input.DraftRevision < 1 || !validID(input.RequestID) || !textLength(input.Reason, 2000, false) {
		return input, requestError{422, "Revisi, ID permintaan atau alasan tidak sah."}
	}
	return input, nil
}

func persistWorkflow(ctx context.Context, tx pgx.Tx, w *Workflow) error {
	w.Revision++
	_, err := tx.Exec(ctx, `UPDATE form_schema.workflows SET revision=$2,settings=$3,desired_status=$4,
 desired_version=$5,sequence=$6,updated_at=now() WHERE draft_id=$1`,
		w.DraftID, w.Revision, w.Settings, w.DesiredStatus, w.DesiredVersion, w.Sequence)
	return err
}

func (s *server) transition(w http.ResponseWriter, r *http.Request, scope requestScope) {
	input, err := readWorkflowInput(w, r)
	if err != nil {
		writeError(w, err)
		return
	}
	action := r.PathValue("action")
	var result json.RawMessage
	err = s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		// Membership internal diperiksa IAM. Hanya pemilik objek yang boleh
		// mengubah publikasi, dengan urutan kunci draf → workflow.
		draft, err := scanDraft(tx.QueryRow(r.Context(), "SELECT "+columns+" FROM form_schema.drafts WHERE id=$1 AND created_by=$2 FOR UPDATE",
			r.PathValue("draft"), scope.user.ActorID))
		if err != nil {
			return err
		}
		if retiredReview(action) {
			return requestError{410, "Alur persetujuan telah dihentikan. Pemilik dapat menerbitkan formulir langsung."}
		}
		current, err := readWorkflow(r.Context(), tx, draft.ID, true)
		if err != nil {
			return err
		}
		requestHash := digest(map[string]any{"action": action, "input": input})
		var previousHash, actor string
		err = tx.QueryRow(r.Context(), `SELECT request_hash,actor_id::text,response FROM form_schema.workflow_events
   WHERE draft_id=$1 AND request_id=$2`, draft.ID, input.RequestID).Scan(&previousHash, &actor, &result)
		if err == nil {
			if previousHash != requestHash || actor != scope.user.ActorID {
				return requestError{409, "ID permintaan sudah dipakai untuk tindakan berbeda."}
			}
			return nil
		}
		if err != pgx.ErrNoRows {
			return err
		}
		if draft.Revision != input.DraftRevision || current.Revision != input.Revision {
			return requestError{409, "Revisi draf atau publikasi berubah. Muat status terbaru; edit lokal tetap tersedia."}
		}
		if err := checkTransition(action, current, time.Now()); err != nil {
			return err
		}
		if input.ReviewRequired != nil && (action != "configure" || *input.ReviewRequired) {
			return requestError{422, "Pengaturan persetujuan sudah tidak berlaku."}
		}
		if action != "configure" && input.Settings != nil {
			return requestError{422, "Simpan pengaturan sebelum menerbitkan formulir."}
		}
		switch action {
		case "configure":
			if input.Settings == nil {
				return requestError{422, "Pengaturan perlu disertakan."}
			}
			if err := input.Settings.validate(); err != nil {
				return requestError{422, err.Error()}
			}
			current.Settings = *input.Settings
		case "publish", "close", "reopen", "archive":
			if action == "publish" {
				// Penegakan kebijakan PDP Fase P1.2: pemilik tetap menerbitkan secara mandiri,
				// namun wajib memiliki kapabilitas PDP unit dan melengkapi deklarasi PDP.
				assessment := shared.EvaluatePDPWithIdentity(draft.Fields, draft.Metadata.PDPDeclaration, draft.Metadata.PDPOverrides, draft.Metadata.OwnerPIC,
					current.Settings.CollectName, current.Settings.CollectEmail)
				if assessment.HasPDPFields {
					missingCaps := make([]string, 0)
					for _, req := range assessment.RequiredCapabilities {
						if !slices.Contains(scope.user.Permissions, req) {
							missingCaps = append(missingCaps, req)
						}
					}
					if len(missingCaps) > 0 {
						return structuredError{status: 403, body: map[string]any{
							"error":                "Unit kerja atau peran Anda belum memiliki izin pengumpulan Data Pribadi (" + strings.Join(missingCaps, ", ") + "). Hapus/ganti pertanyaan PDP atau hubungi pengelola entitas.",
							"code":                 "PDP_SCOPE_FORBIDDEN",
							"missing_capabilities": missingCaps,
							"findings":             assessment.Findings,
						}}
					}
					if !assessment.DeclarationComplete {
						return structuredError{status: 422, body: map[string]any{
							"error":          "Lengkapi deklarasi Pelindungan Data Pribadi (tujuan, dasar pemrosesan, masa retensi, dan kontak privasi) sebelum menerbitkan formulir.",
							"code":           "PDP_METADATA_REQUIRED",
							"missing_fields": assessment.MissingDeclaration,
						}}
					}
				}
				if len(draft.Metadata.PDPOverrides) > 0 && input.Reason == "" {
					input.Reason = fmt.Sprintf("Publikasi dengan %d pengecualian false-positive PDP beralasan.", len(draft.Metadata.PDPOverrides))
				}
			}
			if err := enqueue(r.Context(), tx, draft, &current, action, input.RequestID); err != nil {
				return err
			}
		}
		if err := persistWorkflow(r.Context(), tx, &current); err != nil {
			return err
		}
		current, err = readWorkflow(r.Context(), tx, draft.ID, false)
		if err != nil {
			return err
		}
		result, err = json.Marshal(map[string]any{"workflow": current})
		if err != nil {
			return err
		}
		// Jurnal audit dan hasil idempoten melekat pada transaksi snapshot/outbox.
		_, err = tx.Exec(r.Context(), `INSERT INTO form_schema.workflow_events
   (draft_id,request_id,actor_id,action,request_hash,reason,response) VALUES($1,$2,$3,$4,$5,$6,$7)`,
			draft.ID, input.RequestID, scope.user.ActorID, action, requestHash, input.Reason, result)
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, result)
}

func loadVersion(ctx context.Context, tx pgx.Tx, id string, number int) (Version, error) {
	var v Version
	err := tx.QueryRow(ctx, `SELECT id::text,version,digest,snapshot,created_at FROM form_schema.versions
  WHERE draft_id=$1 AND version=$2`, id, number).Scan(&v.ID, &v.Number, &v.Digest, &v.Snapshot, &v.CreatedAt)
	return v, err
}

func enqueue(ctx context.Context, tx pgx.Tx, d Draft, w *Workflow, action, correlation string) error {
	var version Version
	var err error
	status := map[string]string{"publish": "PUBLISHED", "close": "CLOSED", "reopen": "PUBLISHED", "archive": "ARCHIVED"}[action]
	var quizConfig QuizConfig
	if action == "publish" {
		if formMode(d.Metadata) == quizMode {
			quizConfig, err = readQuiz(ctx, tx, d.ID, d.Revision)
			if err != nil {
				return err
			}
			if err := validateQuiz(&quizConfig, d.Fields); err != nil {
				return requestError{422, "Perbarui pengaturan kuis agar sesuai dengan pertanyaan terkini."}
			}
		}
		if err = tx.QueryRow(ctx, "SELECT coalesce(max(version),0)+1 FROM form_schema.versions WHERE draft_id=$1", d.ID).Scan(&version.Number); err != nil {
			return err
		}
		version.ID = newID()
		version.Snapshot = VersionSnapshot{FormID: d.ID, EntityID: d.EntityID, UnitID: d.UnitID, SourceRevision: d.Revision,
			Title: d.Title, Fields: d.Fields, Metadata: d.Metadata, Compiled: d.Compiled, Settings: w.Settings}
		version.Digest = digest(version.Snapshot)
		_, err = tx.Exec(ctx, "INSERT INTO form_schema.versions(draft_id,version,id,digest,snapshot) VALUES($1,$2,$3,$4,$5)",
			d.ID, version.Number, version.ID, version.Digest, version.Snapshot)
		if err != nil {
			return err
		}
	} else {
		target := w.DesiredVersion
		// Jangan memakai snapshot target yang berasal dari intent lama yang
		// belum terbukti. Gunakan versi efektif saat pemilik menutup/arsip.
		if action == "reopen" || w.OwnerConfirmationRequired {
			target = w.EffectiveVersion
		}
		if target != nil {
			version, err = loadVersion(ctx, tx, d.ID, *target)
			if err != nil {
				return err
			}
		}
		if action == "reopen" && version.Snapshot.Settings.EndsAt != nil && !version.Snapshot.Settings.EndsAt.After(time.Now()) {
			return requestError{422, "Jadwal versi terbit telah berakhir. Terbitkan revisi dengan jadwal baru."}
		}
	}
	w.Sequence++
	w.DesiredVersion = nil
	command := Command{Protocol: "td.activation.v1", ID: newID(), FormID: d.ID, EntityID: d.EntityID, UnitID: d.UnitID,
		Sequence: w.Sequence, Version: version.Number, VersionHash: version.Digest, Status: status, CorrelationID: correlation}
	if version.Number > 0 {
		// Perubahan status mengambil proyeksi yang sudah dibekukan saat terbit.
		// Versi lama dapat memiliki tema draf yang belum dicantumkan di wire.
		var savedProjection []byte
		if action != "publish" {
			err = tx.QueryRow(ctx, `SELECT envelope->'projection' FROM form_schema.commands
                WHERE draft_id=$1 AND envelope->>'version_hash'=$2 AND owner_authorized
                  AND jsonb_typeof(envelope->'projection')='object' ORDER BY sequence LIMIT 1`, d.ID, version.Digest).Scan(&savedProjection)
			if err != nil && err != pgx.ErrNoRows {
				return err
			}
		}
		var projection Projection
		if len(savedProjection) > 0 {
			if err = json.Unmarshal(savedProjection, &projection); err != nil {
				return err
			}
		} else {
			projection, err = participantProjection(version.Snapshot)
			if err != nil {
				return err
			}
			if formMode(d.Metadata) == quizMode && quizConfig.Exam != nil {
				ex := quizConfig.Exam
				projection.Exam = &sharedquiz.PublicExamSettings{
					TimerSeconds:       ex.TimerSeconds,
					MaxAttempts:        ex.MaxAttempts,
					RetryPolicy:        ex.RetryPolicy,
					PassThreshold:      ex.PassThreshold,
					RandomizeQuestions: ex.RandomizeQuestions,
					RandomizeOptions:   ex.RandomizeOptions,
					DrawCount:          ex.DrawCount,
				}
			}
		}
		command.Settings = &version.Snapshot.Settings
		command.Projection = &projection
		w.DesiredVersion = &version.Number
	}
	w.DesiredStatus = status
	// Tutup/arsip boleh mendahului perintah belum diakui; ACK lama akan ditolak.
	if _, err = tx.Exec(ctx, "UPDATE form_schema.commands SET status='SUPERSEDED',lease=NULL,lease_until=NULL WHERE draft_id=$1 AND status='PENDING'", d.ID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO form_schema.commands(id,draft_id,entity_id,unit_id,owner_id,sequence,envelope,owner_authorized)
  VALUES($1,$2,$3,$4,$5,$6,$7,true)`, command.ID, d.ID, d.EntityID, nullable(d.UnitID), d.CreatedBy, w.Sequence, command)
	return err
}

func (s *server) versions(w http.ResponseWriter, r *http.Request, scope requestScope) {
	before := 2147483647
	if value := r.URL.Query().Get("before"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1 {
			writeError(w, requestError{400, "Kursor versi tidak sah."})
			return
		}
		before = n
	}
	items := []Version{}
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		// Membuktikan objek walaupun daftar versi masih kosong.
		var id string
		if err := tx.QueryRow(r.Context(), "SELECT id::text FROM form_schema.drafts WHERE id=$1", r.PathValue("draft")).Scan(&id); err != nil {
			return err
		}
		rows, err := tx.Query(r.Context(), `SELECT id::text,version,digest,snapshot,created_at FROM form_schema.versions
   WHERE draft_id=$1 AND version<$2 ORDER BY version DESC LIMIT 21`, id, before)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var v Version
			if err := rows.Scan(&v.ID, &v.Number, &v.Digest, &v.Snapshot, &v.CreatedAt); err != nil {
				return err
			}
			items = append(items, v)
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
		next = items[19].Number
	}
	writeJSON(w, 200, map[string]any{"items": items, "next_cursor": next})
}

func (s *server) version(w http.ResponseWriter, r *http.Request, scope requestScope) {
	n, err := strconv.Atoi(r.PathValue("version"))
	if err != nil || n < 1 {
		writeError(w, requestError{400, "Versi tidak sah."})
		return
	}
	var v Version
	err = s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		var err error
		v, err = loadVersion(r.Context(), tx, r.PathValue("draft"), n)
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, v)
}
