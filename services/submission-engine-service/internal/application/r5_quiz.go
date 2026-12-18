package application

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	shared "teman-dinamis/contracts/form"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/quiz"
	"teman-dinamis/submission/internal/domain"
)

type questionGradeItem struct {
	ResponseID string  `json:"response_id"`
	Revision   int64   `json:"revision"`
	Points     float64 `json:"points"`
	Feedback   string  `json:"feedback"`
}

type attemptCapability struct {
	Form           string    `json:"form"`
	Entity         string    `json:"entity"`
	Unit           string    `json:"unit,omitempty"`
	Version        int       `json:"version"`
	AttemptID      string    `json:"attempt_id"`
	ParticipantKey string    `json:"participant_key"`
	Expires        time.Time `json:"expires"`
}

type attemptSessionCapability struct {
	Form           string    `json:"form"`
	Entity         string    `json:"entity"`
	Unit           string    `json:"unit,omitempty"`
	Version        int       `json:"version"`
	ParticipantKey string    `json:"participant_key"`
	Expires        time.Time `json:"expires"`
}

func examRequiresAttempt(exam *quiz.PublicExamSettings) bool {
	if exam == nil {
		return false
	}
	return exam.TimerSeconds > 0 || exam.MaxAttempts > 0 || exam.DrawCount > 0 || exam.RandomizeQuestions || exam.RandomizeOptions
}

func cryptoShuffle[T any](items []T) []T {
	out := slices.Clone(items)
	for i := len(out) - 1; i > 0; i-- {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(i+1)))
		if err != nil {
			continue
		}
		j := int(n.Int64())
		out[i], out[j] = out[j], out[i]
	}
	return out
}

// buildFrozenExamPackage membekukan urutan soal (dan subset draw_count) serta urutan opsi
// per percobaan ujian R5.2 menggunakan sumber acak kriptografis di server.
func buildFrozenExamPackage(fields []shared.Field, exam *quiz.PublicExamSettings) ([]string, map[string][]string) {
	ids := make([]string, len(fields))
	for i, f := range fields {
		ids[i] = f.ID
	}
	if exam != nil && (exam.RandomizeQuestions || exam.DrawCount > 0) {
		ids = cryptoShuffle(ids)
	}
	if exam != nil && exam.DrawCount > 0 && exam.DrawCount < len(ids) {
		ids = ids[:exam.DrawCount]
	}
	optOrders := map[string][]string{}
	if exam != nil && exam.RandomizeOptions {
		drawn := map[string]bool{}
		for _, id := range ids {
			drawn[id] = true
		}
		for _, f := range fields {
			if !drawn[f.ID] || len(f.Options) < 2 {
				continue
			}
			oids := make([]string, len(f.Options))
			for i, o := range f.Options {
				oids[i] = o.ID
			}
			optOrders[f.ID] = cryptoShuffle(oids)
		}
	}
	return ids, optOrders
}

// startOrResumeAttempt memulai atau melanjutkan percobaan ujian R5.2 di server:
// - Refresh/reconnect selalu mengembalikan percobaan ACTIVE yang sama (waktu, urutan soal, dan jumlah percobaan tidak berubah).
// - Percobaan yang melewati deadline jam server otomatis ditandai EXPIRED.
// - Batas max_attempts ditegakkan di server (403 ATTEMPT_LIMIT_REACHED).
func (service *Intake) startOrResumeAttempt(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Ticket     string `json:"ticket"`
		SessionKey string `json:"session_key,omitempty"`
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	formID, err := service.participantRequest(w, r, 8192, &req)
	if err != nil {
		service.fail(w, err)
		return
	}
	ticket, err := openTicket(service.Key, req.Ticket)
	if err != nil || ticket.Form != formID || !intakeID.MatchString(ticket.Entity) || ticket.Unit != "" && !intakeID.MatchString(ticket.Unit) {
		service.fail(w, refuse(403, "INVALID_TICKET", "Tiket formulir tidak sah atau kedaluwarsa."))
		return
	}
	now := time.Now().UTC()
	if !now.Before(ticket.Expires) {
		service.fail(w, refuse(410, "TICKET_EXPIRED", "Sesi pengisian telah berakhir."))
		return
	}

	var output map[string]any
	err = pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if err := setIntakeScope(ctx, tx, ticket.Entity, ticket.Unit); err != nil {
			return err
		}
		if err := lockIntake(ctx, tx, formID); err != nil {
			return err
		}
		gate, err := readGate(ctx, tx, formID)
		if err != nil {
			return err
		}
		if gate.Version != ticket.Version || gate.Hash != ticket.Hash {
			return refuse(409, "VERSION_CHANGED", "Versi kuis berubah. Muat ulang halaman.")
		}
		if err := checkParticipantGate(ctx, tx, gate, ticket, now, false); err != nil {
			return err
		}
		if gate.Projection.Mode != "QUIZ" {
			return refuse(400, "NOT_QUIZ", "Formulir ini bukan kuis.")
		}

		// Tentukan identitas peserta stabil untuk melacak attempt & refresh/reconnect.
		var participantKey string
		if ticket.Grant != "" {
			participantKey = "grant:" + ticket.Grant
		} else if req.SessionKey != "" {
			var sess attemptSessionCapability
			if openCapability(service.Key, "td.attempt_session.v1", req.SessionKey, &sess) == nil &&
				sess.Form == formID && sess.Version == gate.Version && sess.Entity == ticket.Entity && sess.Unit == ticket.Unit && now.Before(sess.Expires) {
				participantKey = sess.ParticipantKey
			}
		}
		if participantKey == "" {
			// A retry after a lost start response must recover the same package and timer.
			// New anonymous tickets still start independent sessions; a saved token resumes across reloads.
			participantKey = "pub:" + ticket.ID
		}
		sessionToken, err := sealCapability(service.Key, "td.attempt_session.v1", attemptSessionCapability{
			Form: formID, Entity: ticket.Entity, Unit: ticket.Unit, Version: gate.Version,
			ParticipantKey: participantKey, Expires: now.Add(24 * time.Hour),
		})
		if err != nil {
			return err
		}

		// Tandai otomatis percobaan aktif yang sudah melewati jam server sebagai EXPIRED.
		_, err = tx.Exec(ctx, `UPDATE submission.quiz_attempts
			SET status = 'EXPIRED'
			WHERE form_id=$1 AND version=$2 AND participant_key=$3 AND status='ACTIVE'
			  AND deadline_at IS NOT NULL AND deadline_at <= $4`,
			formID, gate.Version, participantKey, now)
		if err != nil {
			return err
		}

		// Cek apakah sudah ada percobaan ACTIVE yang belum kedaluwarsa -> lanjutkan paket & timer yang sama!
		var attemptID string
		var attemptNumber int
		var startedAt time.Time
		var deadlineAt *time.Time
		var qOrder []string
		var optOrders map[string][]string
		resumed := false
		err = tx.QueryRow(ctx, `SELECT id::text, attempt_number, question_order, option_orders, started_at, deadline_at
			FROM submission.quiz_attempts
			WHERE form_id=$1 AND version=$2 AND participant_key=$3 AND status='ACTIVE'
			ORDER BY attempt_number DESC LIMIT 1`,
			formID, gate.Version, participantKey).Scan(&attemptID, &attemptNumber, &qOrder, &optOrders, &startedAt, &deadlineAt)
		if err == nil {
			resumed = true
		} else if errors.Is(err, pgx.ErrNoRows) {
			var totalAttempts int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM submission.quiz_attempts
				WHERE form_id=$1 AND version=$2 AND participant_key=$3`,
				formID, gate.Version, participantKey).Scan(&totalAttempts); err != nil {
				return err
			}
			maxAtt := 0
			if gate.Projection.Exam != nil {
				maxAtt = gate.Projection.Exam.MaxAttempts
			}
			if maxAtt > 0 && totalAttempts >= maxAtt {
				return refuse(403, "ATTEMPT_LIMIT_REACHED", "Batas jumlah percobaan ujian telah tercapai.")
			}
			attemptNumber = totalAttempts + 1
			attemptID = randomID()
			startedAt = now
			if gate.Projection.Exam != nil && gate.Projection.Exam.TimerSeconds > 0 {
				dl := now.Add(time.Duration(gate.Projection.Exam.TimerSeconds) * time.Second)
				deadlineAt = &dl
			}
			qOrder, optOrders = buildFrozenExamPackage(gate.Projection.Fields, gate.Projection.Exam)
			_, err = tx.Exec(ctx, `INSERT INTO submission.quiz_attempts
				(id, form_id, entity_id, unit_id, version, participant_key, attempt_number, status, question_order, option_orders, started_at, deadline_at)
				VALUES($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8,$9,$10,$11)`,
				attemptID, formID, ticket.Entity, nullable(ticket.Unit), gate.Version, participantKey, attemptNumber, qOrder, optOrders, startedAt, deadlineAt)
			if err != nil {
				return err
			}
		} else {
			return err
		}

		tokenExp := now.Add(24 * time.Hour)
		if deadlineAt != nil && deadlineAt.Add(30*time.Minute).After(tokenExp) {
			tokenExp = deadlineAt.Add(30 * time.Minute)
		}
		attemptToken, err := sealCapability(service.Key, "td.attempt.v1", attemptCapability{
			Form: formID, Entity: ticket.Entity, Unit: ticket.Unit, Version: gate.Version,
			AttemptID: attemptID, ParticipantKey: participantKey, Expires: tokenExp,
		})
		if err != nil {
			return err
		}
		var remainingSec *int
		if deadlineAt != nil {
			rem := int(deadlineAt.Sub(now).Seconds())
			if rem < 0 {
				rem = 0
			}
			remainingSec = &rem
		}
		maxAtt := 0
		if gate.Projection.Exam != nil {
			maxAtt = gate.Projection.Exam.MaxAttempts
		}
		output = map[string]any{
			"attempt_id":        attemptID,
			"attempt_number":    attemptNumber,
			"max_attempts":      maxAtt,
			"resumed":           resumed,
			"question_order":    qOrder,
			"option_orders":     optOrders,
			"started_at":        startedAt,
			"deadline_at":       deadlineAt,
			"remaining_seconds": remainingSec,
			"server_now":        now,
			"attempt_token":     attemptToken,
			"session_key":       sessionToken,
		}
		return nil
	})
	if err != nil {
		service.fail(w, err)
		return
	}
	_ = json.NewEncoder(w).Encode(output)
}

// validateAttemptAnswers memvalidasi jawaban hanya pada himpunan soal terbeku milik attempt
// ketika draw_count menarik subset pertanyaan dari bank/pool formulir.
func validateAttemptAnswers(projection publicSnapshot, attemptFieldIDs []string, answers map[string]any) error {
	if len(attemptFieldIDs) == 0 || len(attemptFieldIDs) == len(projection.Fields) {
		return validateIntake(projection, answers)
	}
	allowed := map[string]bool{}
	for _, id := range attemptFieldIDs {
		allowed[id] = true
	}
	for k := range answers {
		if !allowed[k] {
			return refuse(422, "INVALID_ANSWERS", "Jawaban memuat pertanyaan di luar paket percobaan ini.")
		}
	}
	subsetFields := make([]shared.Field, 0, len(attemptFieldIDs))
	for _, f := range projection.Fields {
		if allowed[f.ID] {
			subsetFields = append(subsetFields, f)
		}
	}
	compiled, err := shared.Compile(subsetFields)
	if err != nil {
		return err
	}
	subsetProj := projection
	subsetProj.Fields = subsetFields
	subsetProj.Compiled = compiled
	subsetProj.Layout = nil
	return validateIntake(subsetProj, answers)
}

// listQuestionAnswers (R5.1) mengembalikan seluruh jawaban peserta untuk satu soal tertentu
// beserta nilai/feedback saat ini agar pemilik atau penilai dapat menilai lintas peserta per soal.
func listQuestionAnswers(ctx context.Context, tx pgx.Tx, formID string, input responseQuery) (any, error) {
	if !intakeID.MatchString(input.FieldID) {
		return nil, status.Error(codes.InvalidArgument, "Pilih pertanyaan kuis yang valid.")
	}
	version := input.Version
	if version < 1 {
		err := tx.QueryRow(ctx, `SELECT coalesce(max(version),0) FROM submission.form_versions WHERE form_id=$1`, formID).Scan(&version)
		if err != nil || version < 1 {
			return map[string]any{"items": []any{}, "version": 0}, nil
		}
	}
	var projRaw, gradRaw []byte
	err := tx.QueryRow(ctx, `SELECT projection, grading FROM submission.form_versions WHERE form_id=$1 AND version=$2`, formID, version).Scan(&projRaw, &gradRaw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "Versi kuis tidak ditemukan.")
	}
	if err != nil {
		return nil, err
	}
	var projection publicSnapshot
	var cfg quiz.QuizConfig
	if json.Unmarshal(projRaw, &projection) != nil || projection.Mode != "QUIZ" {
		return nil, status.Error(codes.FailedPrecondition, "Penilaian per soal hanya tersedia untuk formulir kuis.")
	}
	_ = json.Unmarshal(gradRaw, &cfg)

	var targetField *shared.Field
	for i := range projection.Fields {
		if projection.Fields[i].ID == input.FieldID {
			targetField = &projection.Fields[i]
			break
		}
	}
	if targetField == nil {
		return nil, status.Error(codes.NotFound, "Pertanyaan tidak ditemukan pada versi tersebut.")
	}
	var targetRule *quiz.QuizQuestion
	for i := range cfg.Questions {
		if cfg.Questions[i].FieldID == input.FieldID {
			targetRule = &cfg.Questions[i]
			break
		}
	}
	if targetRule == nil {
		return nil, status.Error(codes.FailedPrecondition, "Pertanyaan ini tidak termasuk pertanyaan yang dinilai.")
	}

	rows, err := tx.Query(ctx, `SELECT r.id::text, r.received_at, r.answers, coalesce(g.revision, 0), coalesce(g.released, false), g.result
		FROM submission.responses r
		LEFT JOIN submission.response_grades g ON g.response_id = r.id
		WHERE r.form_id=$1 AND r.version=$2
		ORDER BY r.received_at DESC, r.id DESC LIMIT 50`, formID, version)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []map[string]any{}
	for rows.Next() {
		var respID string
		var receivedAt time.Time
		var ansRaw []byte
		var gradeRev int64
		var released bool
		var result *quiz.Result
		if err := rows.Scan(&respID, &receivedAt, &ansRaw, &gradeRev, &released, &result); err != nil {
			return nil, err
		}
		var ans map[string]any
		if domain.Decode(ansRaw, &ans) != nil {
			continue
		}
		masked, _, _ := MaskStoredAnswers(ans)
		var mark *quiz.Mark
		if result != nil {
			for i := range result.Marks {
				if result.Marks[i].FieldID == input.FieldID {
					m := result.Marks[i]
					mark = &m
					break
				}
			}
		}
		if mark != nil && mark.Skipped {
			continue
		}
		var pts *float64
		fb := ""
		maxPts := targetRule.Points
		if mark != nil {
			pts = mark.Points
			fb = mark.Feedback
			maxPts = mark.Maximum
		}
		items = append(items, map[string]any{
			"response_id":    respID,
			"received_at":    receivedAt,
			"answer":         masked[input.FieldID],
			"points":         pts,
			"maximum":        maxPts,
			"feedback":       fb,
			"grade_revision": gradeRev,
			"released":       released,
			"status": func() string {
				if result != nil {
					return result.Status
				}
				return "PENDING_MANUAL"
			}(),
		})
	}
	return map[string]any{
		"version":     version,
		"field":       targetField,
		"maximum":     targetRule.Points,
		"strategy":    targetRule.Strategy,
		"rubric":      targetRule.Rubric,
		"items":       items,
		"total_items": len(items),
	}, rows.Err()
}

// gradeQuestionBatch (R5.1) menyimpan nilai & feedback untuk satu field_id pada banyak respons sekaligus
// dengan pemeriksaan revisi optimistik, idempotensi request_id, dan audit grade_commands/outbox.
func gradeQuestionBatch(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand, input responseQuery) (any, error) {
	if !intakeID.MatchString(input.FieldID) || !intakeID.MatchString(input.RequestID) || len(input.Items) == 0 || len(input.Items) > 50 {
		return nil, status.Error(codes.InvalidArgument, "Parameter penilaian per soal tidak sah.")
	}
	if err := lockIntake(ctx, tx, command.FormId); err != nil {
		return nil, err
	}
	updated := []map[string]any{}
	for _, item := range input.Items {
		if !intakeID.MatchString(item.ResponseID) || item.Revision < 0 {
			return nil, status.Error(codes.InvalidArgument, "Identitas respons atau revisi nilai tidak sah.")
		}
		subInput := responseQuery{
			ResponseID:      item.ResponseID,
			Revision:        item.Revision,
			RequestID:       input.RequestID,
			CorrectReleased: input.CorrectReleased,
			Scores:          []quiz.Override{{FieldID: input.FieldID, Points: item.Points, Feedback: item.Feedback}},
		}
		subCmd := &pb.ResponseCommand{
			Action:   "GRADE",
			FormId:   command.FormId,
			EntityId: command.EntityId,
			UnitId:   command.UnitId,
			ActorId:  command.ActorId,
			Access:   command.Access,
		}
		res, err := mutateGrade(ctx, tx, subCmd, subInput)
		if err != nil {
			return nil, err
		}
		updated = append(updated, map[string]any{"response_id": item.ResponseID, "grade": res})
	}
	return map[string]any{"field_id": input.FieldID, "updated_count": len(updated), "items": updated}, nil
}

// regradeVersion (R5.1) melakukan regrade massal berversi secara eksplisit oleh pemilik:
// - Wajib menyertakan alasan tertulis (reason) & request_id idempoten.
// - Hanya mengubah nilai respons pada versi target (tidak pernah mengubah versi lain diam-diam).
// - Menyimpan salinan nilai sebelum & sesudah pada submission.grade_history untuk audit.
func regradeVersion(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand, input responseQuery) (any, error) {
	if command.Access != "OWNER" {
		return nil, status.Error(codes.PermissionDenied, "Regrade massal berversi khusus pemilik formulir.")
	}
	reason := strings.TrimSpace(input.Reason)
	if input.Version < 1 || !intakeID.MatchString(input.RequestID) || len([]rune(reason)) < 10 || len([]rune(reason)) > 500 || len(input.Questions) == 0 {
		return nil, status.Error(codes.InvalidArgument, "Sertakan versi target, request_id, aturan soal, dan alasan regrade minimal 10 karakter.")
	}
	if err := lockIntake(ctx, tx, command.FormId); err != nil {
		return nil, err
	}

	// Idempotensi: jika request_id sudah pernah dijalankan untuk form ini, kembalikan ringkasan yang sama.
	var priorCount int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM submission.grade_history WHERE form_id=$1 AND request_id=$2`, command.FormId, input.RequestID).Scan(&priorCount); err != nil {
		return nil, err
	}
	if priorCount > 0 {
		return map[string]any{"version": input.Version, "regraded_count": priorCount, "idempotent_replay": true}, nil
	}

	var projRaw, gradRaw []byte
	err := tx.QueryRow(ctx, `SELECT projection, grading FROM submission.form_versions WHERE form_id=$1 AND version=$2`, command.FormId, input.Version).Scan(&projRaw, &gradRaw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "Versi kuis target tidak ditemukan.")
	}
	if err != nil {
		return nil, err
	}
	var projection publicSnapshot
	var cfg quiz.QuizConfig
	if json.Unmarshal(projRaw, &projection) != nil || projection.Mode != "QUIZ" || json.Unmarshal(gradRaw, &cfg) != nil {
		return nil, status.Error(codes.FailedPrecondition, "Versi target bukan kuis yang valid.")
	}

	// Gabungkan pembaruan kunci/poin hanya untuk pertanyaan yang ada pada versi target.
	overrideByField := map[string]quiz.QuizQuestion{}
	for _, q := range input.Questions {
		overrideByField[q.FieldID] = q
	}
	nextCfg := cfg
	nextCfg.Questions = make([]quiz.QuizQuestion, len(cfg.Questions))
	for i, orig := range cfg.Questions {
		if repl, ok := overrideByField[orig.FieldID]; ok {
			if repl.Points < 1 || repl.Points > 1000 || (repl.Strategy != "AUTO" && repl.Strategy != "MANUAL") {
				return nil, status.Error(codes.InvalidArgument, "Aturan regrade tidak sah.")
			}
			nextCfg.Questions[i] = repl
		} else {
			nextCfg.Questions[i] = orig
		}
	}

	// Muat seluruh respons pada versi target ke memori sebelum menulis (hindari pgx conn busy).
	type targetRow struct {
		respID       string
		answers      map[string]any
		prevRev      int64
		prevReleased bool
		prevResult   *quiz.Result
		attemptOrder []string
	}
	rows, err := tx.Query(ctx, `SELECT r.id::text, r.answers, coalesce(g.revision, 0), coalesce(g.released, false), g.result, a.question_order
		FROM submission.responses r
		LEFT JOIN submission.response_grades g ON g.response_id = r.id
		LEFT JOIN submission.quiz_attempts a ON a.response_id = r.id
		WHERE r.form_id=$1 AND r.version=$2`, command.FormId, input.Version)
	if err != nil {
		return nil, err
	}
	targets := []targetRow{}
	for rows.Next() {
		var tr targetRow
		var ansRaw []byte
		if err := rows.Scan(&tr.respID, &ansRaw, &tr.prevRev, &tr.prevReleased, &tr.prevResult, &tr.attemptOrder); err != nil {
			rows.Close()
			return nil, err
		}
		if domain.Decode(ansRaw, &tr.answers) != nil {
			continue
		}
		targets = append(targets, tr)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	regradedCount := 0
	for _, tr := range targets {
		prevResult := quiz.Result{}
		if tr.prevResult != nil {
			prevResult = *tr.prevResult
		} else {
			prevResult, _ = quiz.EvaluateAttempt(cfg, projection.Fields, projection.Layout, tr.answers, tr.attemptOrder)
		}
		nextResult, err := quiz.EvaluateAttempt(nextCfg, projection.Fields, projection.Layout, tr.answers, tr.attemptOrder)
		if err != nil {
			return nil, err
		}
		// Pertahankan nilai manual yang sudah pernah diberikan penilai untuk soal MANUAL.
		prevManual := map[string]quiz.Mark{}
		for _, m := range prevResult.Marks {
			if m.Strategy == "MANUAL" && m.Points != nil {
				prevManual[m.FieldID] = m
			}
		}
		manualOverrides := []quiz.Override{}
		for _, m := range nextResult.Marks {
			if m.Strategy == "MANUAL" && !m.Skipped {
				if pm, ok := prevManual[m.FieldID]; ok && *pm.Points <= float64(m.Maximum) {
					manualOverrides = append(manualOverrides, quiz.Override{FieldID: m.FieldID, Points: *pm.Points, Feedback: pm.Feedback})
				}
			}
		}
		if len(manualOverrides) > 0 {
			nextResult, err = quiz.ApplyOverrides(nextResult, manualOverrides)
			if err != nil {
				return nil, err
			}
			nextResult.ApplyThreshold(nextCfg.Exam)
		}
		newRev := tr.prevRev + 1
		newReleased := false
		if input.KeepReleased && tr.prevReleased && nextResult.Status == "GRADED" {
			newReleased = true
		} else if nextCfg.Release == "WHEN_GRADED" && nextResult.Status == "GRADED" {
			newReleased = true
		}

		_, err = tx.Exec(ctx, `INSERT INTO submission.response_grades(response_id,form_id,entity_id,unit_id,version,revision,result,released)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8)
			ON CONFLICT(response_id) DO UPDATE SET revision=excluded.revision,result=excluded.result,released=excluded.released,updated_at=now()`,
			tr.respID, command.FormId, command.EntityId, nullable(command.UnitId), input.Version, newRev, nextResult, newReleased)
		if err != nil {
			return nil, err
		}
		_, err = tx.Exec(ctx, `INSERT INTO submission.grade_history
			(response_id,form_id,entity_id,unit_id,version,actor_id,request_id,previous_revision,new_revision,reason,previous_result,new_result)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
			tr.respID, command.FormId, command.EntityId, nullable(command.UnitId), input.Version,
			command.ActorId, input.RequestID, tr.prevRev, newRev, reason, prevResult, nextResult)
		if err != nil {
			return nil, err
		}
		_, err = tx.Exec(ctx, `INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload) VALUES($1,$2,$3,$4,$5,$6)`,
			randomID(), command.FormId, command.EntityId, nullable(command.UnitId), "grade.updated.v1",
			map[string]any{"response_id": tr.respID, "actor_id": command.ActorId, "grade_revision": newRev, "version": input.Version, "released": newReleased})
		if err != nil {
			return nil, err
		}
		regradedCount++
	}

	return map[string]any{
		"version":        input.Version,
		"regraded_count": regradedCount,
		"keep_released":  input.KeepReleased,
		"reason":         reason,
	}, nil
}
