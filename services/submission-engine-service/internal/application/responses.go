package application

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	shared "teman-dinamis/contracts/form"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/quiz"
	"teman-dinamis/submission/internal/domain"
)

type Responses struct {
	pb.UnimplementedSubmissionResponsesServer
	Pool      *pgxpool.Pool
	PDPCipher *PDPCipher
}
type responseQuery struct {
	Bucket          *responseBucket     `json:"bucket"`
	VersionBefore   int                 `json:"version_before"`
	Search          string              `json:"q"`
	RowID           string              `json:"row_id"`
	Version         int                 `json:"version"`
	Before          string              `json:"before"`
	ResponseID      string              `json:"response_id"`
	FieldID         string              `json:"field_id"`
	Revision        int64               `json:"revision"`
	RequestID       string              `json:"request_id"`
	Scores          []quiz.Override     `json:"scores"`
	CorrectReleased bool                `json:"correct_released"`
	Reason          string              `json:"reason,omitempty"`
	Unmask          bool                `json:"unmask,omitempty"`
	Items           []questionGradeItem `json:"items,omitempty"`
	Questions       []quiz.QuizQuestion `json:"questions,omitempty"`
	KeepReleased    bool                `json:"keep_released,omitempty"`
	Format          string              `json:"format,omitempty"`
	TTLSeconds      int                 `json:"ttl_seconds,omitempty"`
	RecipientLabel  string              `json:"recipient_label,omitempty"`
	CertificateID   string              `json:"certificate_id,omitempty"`
	ConnectorID     string              `json:"connector_id,omitempty"`
	Scopes          []string            `json:"scopes,omitempty"`
	TargetURL       string              `json:"target_url,omitempty"`
	GrantID         string              `json:"grant_id,omitempty"`
	DeliveryKey     string              `json:"delivery_key,omitempty"`
	DryRun          bool                `json:"dry_run,omitempty"`
}
type responseCursor struct {
	Bucket  string `json:",omitempty"`
	Search  string
	Form    string
	Version int
	Time    time.Time
	ID      string
}
type responseBucket struct {
	Field string          `json:"field_id"`
	Row   string          `json:"row_id,omitempty"`
	Value json.RawMessage `json:"value"`
}
type GradeState struct {
	Revision int64       `json:"revision"`
	Released bool        `json:"released"`
	Result   quiz.Result `json:"result"`
}

// Manage menerima hanya peer Form Schema melalui mTLS. Role/aktor/scope adalah
// hasil pemeriksaan IAM dan objek produsen, bukan properti body browser.
func (service *Responses) Manage(ctx context.Context, command *pb.ResponseCommand) (*pb.ResponseResult, error) {
	if !intakeID.MatchString(command.FormId) || !intakeID.MatchString(command.EntityId) || !intakeID.MatchString(command.ActorId) ||
		command.UnitId != "" && !intakeID.MatchString(command.UnitId) || command.Access != "OWNER" && command.Access != "GRADER" || len(command.PayloadJson) > 256*1024 {
		return nil, status.Error(codes.PermissionDenied, "Identitas permintaan tidak sah.")
	}
	switch command.Action {
	case "LINK_GET", "LINK_SET", "LINK_DISABLE":
		return service.manageShortLink(ctx, command)
	case "PARTICIPANT_LINKS_LIST", "PARTICIPANT_LINKS_CREATE", "PARTICIPANT_LINKS_REVOKE":
		return service.manageParticipantLinks(ctx, command)
	}
	var input responseQuery
	if domain.Decode(command.PayloadJson, &input) != nil || input.Version < 0 || input.VersionBefore < 0 || len([]rune(input.Search)) > 200 || len(input.Before) > 1024 ||
		input.ResponseID != "" && !intakeID.MatchString(input.ResponseID) || input.FieldID != "" && !intakeID.MatchString(input.FieldID) {
		return nil, status.Error(codes.InvalidArgument, "Parameter tidak sah.")
	}
	if command.Access == "GRADER" && command.Action != "LIST" && command.Action != "READ" && command.Action != "GRADE" &&
		command.Action != "QUESTION_ANSWERS" && command.Action != "GRADE_QUESTION" {
		return nil, status.Error(codes.PermissionDenied, "Penilai tidak memperoleh hak analitik, ekspor, regrade massal, atau pelepasan nilai.")
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	isolation := pgx.RepeatableRead
	if command.Action == "GRADE" || command.Action == "RELEASE" || command.Action == "DELETE_EMPTY" || command.Action == "UNMASK" ||
		command.Action == "GRADE_QUESTION" || command.Action == "REGRADE_VERSION" || command.Action == "EXPORT_JOB_CREATE" ||
		command.Action == "CERTIFICATE_ISSUE" || command.Action == "CERTIFICATE_REVOKE" ||
		command.Action == "CONNECTOR_GRANT" || command.Action == "CONNECTOR_REVOKE" || command.Action == "CONNECTOR_DISPATCH" {
		isolation = pgx.ReadCommitted
	}
	tx, err := service.Pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: isolation})
	if err != nil {
		return nil, status.Error(codes.Unavailable, "Layanan respons belum tersedia.")
	}
	defer tx.Rollback(ctx)
	if err = setIntakeScope(ctx, tx, command.EntityId, command.UnitId); err != nil {
		return nil, status.Error(codes.Unavailable, "Lingkup belum tersedia.")
	}
	var output any
	switch command.Action {
	case "SUMMARY":
		output, err = summaryResponses(ctx, tx, command.FormId, input)
	case "LIST":
		output, err = listResponses(ctx, tx, command.FormId, input, command.Access == "GRADER")
	case "READ":
		output, err = readManagedResponse(ctx, tx, command.FormId, input.ResponseID, command.Access == "GRADER")
	case "UNMASK":
		if command.Access != "OWNER" {
			err = status.Error(codes.PermissionDenied, "Membuka nilai PDP khusus pemilik berizin.")
		} else {
			output, err = unmaskManagedResponse(ctx, tx, service.PDPCipher, command, input)
		}
	case "GRADE", "RELEASE":
		output, err = mutateGrade(ctx, tx, command, input)
	case "QUESTION_ANSWERS":
		output, err = listQuestionAnswers(ctx, tx, command.FormId, input)
	case "GRADE_QUESTION":
		output, err = gradeQuestionBatch(ctx, tx, command, input)
	case "REGRADE_VERSION":
		output, err = regradeVersion(ctx, tx, command, input)
	case "QUIZ_ANALYTICS":
		output, err = quizAnalytics(ctx, tx, command.FormId, input)
	case "EXPORT_JOB_CREATE":
		output, err = createExportJob(ctx, tx, service.PDPCipher, command, input)
	case "EXPORT_JOB_LIST":
		output, err = listExportJobs(ctx, tx, command.FormId)
	case "CERTIFICATE_LIST":
		output, err = listCertificates(ctx, tx, command.FormId)
	case "CERTIFICATE_ISSUE":
		output, err = issueCertificate(ctx, tx, command, input)
	case "CERTIFICATE_REVOKE":
		output, err = revokeCertificate(ctx, tx, command, input)
	case "CONNECTOR_LIST":
		output, err = listConnectorGrants(ctx, tx, command.FormId)
	case "CONNECTOR_GRANT":
		output, err = grantConnector(ctx, tx, command, input)
	case "CONNECTOR_REVOKE":
		output, err = revokeConnector(ctx, tx, command, input)
	case "CONNECTOR_DISPATCH":
		output, err = dispatchConnector(ctx, tx, command, input)
	case "DELETE_EMPTY":
		output, err = deleteEmptyForm(ctx, tx, command)
	case "LOOKUP_VALUES":
		output, err = lookupFieldValues(ctx, tx, command.FormId, input.FieldID)
	default:
		err = status.Error(codes.InvalidArgument, "Tindakan tidak didukung.")
	}
	if err != nil {
		if err == pgx.ErrNoRows {
			return nil, status.Error(codes.NotFound, "Respons tidak tersedia.")
		}
		if _, known := status.FromError(err); known {
			return nil, err
		}
		return nil, status.Error(codes.Unavailable, "Layanan belum dapat memastikan hasil. Coba permintaan yang sama.")
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, status.Error(codes.Unavailable, "Hasil belum dapat dipastikan. Coba permintaan yang sama.")
	}
	if data, ok := output.(map[string]any); ok {
		data["access"] = command.Access
	}
	raw, err := json.Marshal(output)
	if err != nil {
		return nil, status.Error(codes.Internal, "Hasil tidak dapat dibaca.")
	}
	return &pb.ResponseResult{BodyJson: raw}, nil
}

func listResponses(ctx context.Context, tx pgx.Tx, form string, input responseQuery, quizOnly bool) (any, error) {
	var bucketKey, fieldID, rowID string
	var value json.RawMessage
	if filter := input.Bucket; filter != nil {
		if input.Version < 1 || !intakeID.MatchString(filter.Field) || filter.Row != "" && !intakeID.MatchString(filter.Row) || !json.Valid(filter.Value) {
			return nil, status.Error(codes.InvalidArgument, "Pilih versi dan kategori jawaban yang valid.")
		}
		encoded, _ := json.Marshal(filter)
		bucketKey, fieldID, rowID, value = fingerprint(encoded), filter.Field, filter.Row, filter.Value
	}
	var cursor responseCursor
	if input.Before != "" {
		raw, err := base64.RawURLEncoding.DecodeString(input.Before)
		if err != nil || json.Unmarshal(raw, &cursor) != nil || cursor.Form != form || cursor.Version != input.Version || cursor.Search != input.Search || cursor.Bucket != bucketKey || !intakeID.MatchString(cursor.ID) {
			return nil, status.Error(codes.InvalidArgument, "Kursor tidak sesuai formulir/versi.")
		}
	}
	// Normalisasi pencarian respons memakai tabel Unicode internal PostgreSQL (pg_c_utf8 + NFC + lipat i+U+0307 -> i)
	// agar pencarian lintas kolasi libc (Debian) dan ICU (Alpine) identik dan aman dari wildcard ILIKE.
	rows, err := tx.Query(ctx, `SELECT r.id,r.version,r.received_at,coalesce(v.projection->>'mode','FORM'),g.revision,g.released,g.result
 FROM submission.responses r JOIN submission.form_versions v ON v.form_id=r.form_id AND v.version=r.version LEFT JOIN submission.response_grades g ON g.response_id=r.id
 WHERE r.form_id=$1 AND ($2::integer=0 OR r.version=$2) AND ($3::timestamptz IS NULL OR (r.received_at,r.id)<($3,$4::uuid))
 AND (NOT $6::boolean OR v.projection->>'mode'='QUIZ')
 AND ($7::text='' OR CASE WHEN $8::text='' THEN
   r.answers->$7=$9::jsonb OR (jsonb_typeof(r.answers->$7)='array' AND r.answers->$7 @> jsonb_build_array($9::jsonb))
 ELSE (r.answers->$7)->$8=$9::jsonb OR (jsonb_typeof((r.answers->$7)->$8)='array' AND (r.answers->$7)->$8 @> jsonb_build_array($9::jsonb)) END)
 AND ($5::text=''
   OR strpos(
     normalize(pg_catalog.replace(pg_catalog.lower(normalize(r.id::text, NFC) COLLATE pg_catalog.pg_c_utf8) COLLATE pg_catalog."C", U&'i\0307', 'i'), NFC) COLLATE "C",
     normalize(pg_catalog.replace(pg_catalog.lower(normalize($5, NFC) COLLATE pg_catalog.pg_c_utf8) COLLATE pg_catalog."C", U&'i\0307', 'i'), NFC) COLLATE "C"
   ) > 0
   OR strpos(
     normalize(pg_catalog.replace(pg_catalog.lower(normalize(r.answers::text, NFC) COLLATE pg_catalog.pg_c_utf8) COLLATE pg_catalog."C", U&'i\0307', 'i'), NFC) COLLATE "C",
     normalize(pg_catalog.replace(pg_catalog.lower(normalize($5, NFC) COLLATE pg_catalog.pg_c_utf8) COLLATE pg_catalog."C", U&'i\0307', 'i'), NFC) COLLATE "C"
   ) > 0
 ) ORDER BY r.received_at DESC,r.id DESC LIMIT 21`, form, input.Version, func() any {
		if input.Before == "" {
			return nil
		}
		return cursor.Time
	}(), nullable(cursor.ID), strings.TrimSpace(input.Search), quizOnly, fieldID, rowID, value)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []map[string]any{}
	next := ""
	var lastTime time.Time
	var lastID string
	for rows.Next() {
		var id, mode string
		var version int
		var received time.Time
		var revision *int64
		var released *bool
		var result *quiz.Result
		if err = rows.Scan(&id, &version, &received, &mode, &revision, &released, &result); err != nil {
			return nil, err
		}
		if len(items) == 20 {
			raw, _ := json.Marshal(responseCursor{Form: form, Version: input.Version, Time: lastTime, ID: lastID, Search: input.Search, Bucket: bucketKey})
			next = base64.RawURLEncoding.EncodeToString(raw)
			break
		}
		items = append(items, map[string]any{"id": id, "version": version, "mode": mode, "received_at": received, "grade_revision": revision, "released": released, "grade": result})
		lastTime, lastID = received, id
	}
	return map[string]any{"items": items, "next_cursor": next}, rows.Err()
}

func readRecord(ctx context.Context, tx pgx.Tx, form, id string) (map[string]any, publicSnapshot, quiz.QuizConfig, GradeState, error) {
	var version int
	var received time.Time
	var answersRaw, projectionRaw, configRaw []byte
	var projection publicSnapshot
	var config quiz.QuizConfig
	grade := GradeState{}
	err := tx.QueryRow(ctx, `SELECT r.version,r.received_at,r.answers,v.projection,v.grading FROM submission.responses r
 JOIN submission.form_versions v ON v.form_id=r.form_id AND v.version=r.version WHERE r.form_id=$1 AND r.id=$2`, form, id).
		Scan(&version, &received, &answersRaw, &projectionRaw, &configRaw)
	if err != nil {
		return nil, projection, config, grade, err
	}
	var answers map[string]any
	if domain.Decode(answersRaw, &answers) != nil || json.Unmarshal(projectionRaw, &projection) != nil {
		return nil, projection, config, grade, errors.New("snapshot tidak sah")
	}
	if len(configRaw) > 0 && json.Unmarshal(configRaw, &config) != nil {
		return nil, projection, config, grade, errors.New("konfigurasi privat tidak sah")
	}
	err = tx.QueryRow(ctx, `SELECT revision,released,result FROM submission.response_grades WHERE response_id=$1 AND form_id=$2`, id, form).Scan(&grade.Revision, &grade.Released, &grade.Result)
	if err == pgx.ErrNoRows && projection.Mode == "QUIZ" {
		grade.Result, err = quiz.Evaluate(config, projection.Fields, projection.Layout, answers)
	} else if err == pgx.ErrNoRows {
		err = nil
	}
	return map[string]any{"id": id, "version": version, "received_at": received, "answers": answers, "title": projection.Title, "fields": projection.Fields, "mode": projection.Mode, "grade": grade}, projection, config, grade, err
}
func readManagedResponse(ctx context.Context, tx pgx.Tx, form, id string, quizOnly bool) (any, error) {
	record, projection, config, _, err := readRecord(ctx, tx, form, id)
	if err != nil {
		return nil, err
	}
	// Izin penilai tidak mencakup respons survei/formulir sebelum mode kuis.
	if quizOnly && projection.Mode != "QUIZ" {
		return nil, pgx.ErrNoRows
	}
	var hasIdentity, purgedIdentity bool
	if !quizOnly {
		identity, legacyEmail, err := readParticipantIdentity(ctx, tx, form, id)
		if err != nil {
			return nil, err
		}
		maskedIdentity, encryptedIdentity, _ := MaskStoredAnswers(identity)
		if legacyEmail != nil && maskedIdentity[participantEmailField] == nil {
			maskedIdentity[participantEmailField] = "[TERLINDUNGI · PDP]"
		}
		for _, key := range []string{participantNameField, participantEmailField} {
			if value := maskedIdentity[key]; value != nil {
				record[key] = value
			}
		}
		hasIdentity = encryptedIdentity || legacyEmail != nil
		var edited, piiExpires, piiPurged *time.Time
		var dlpFlagged bool
		err = tx.QueryRow(ctx, `SELECT edited_at,pii_expires_at,pii_purged_at,dlp_flagged FROM submission.responses WHERE form_id=$1 AND id=$2`, form, id).
			Scan(&edited, &piiExpires, &piiPurged, &dlpFlagged)
		if err != nil {
			return nil, err
		}
		record["edited_at"] = edited
		record["pii_expires_at"], record["pii_purged_at"], record["dlp_flagged"] = piiExpires, piiPurged, dlpFlagged
		purgedIdentity = piiPurged != nil
	}
	// Tampilan READ default selalu menyamarkan field terenkripsi tanpa dekripsi.
	if rawAnswers, ok := record["answers"].(map[string]any); ok {
		masked, hasEncrypted, hasPurged := MaskStoredAnswers(rawAnswers)
		record["answers"] = masked
		record["has_encrypted_pdp"] = hasEncrypted || hasIdentity
		record["has_purged_pdp"] = hasPurged || purgedIdentity
	}
	// Rubrik historis hanya untuk pengelola berizin; kunci tetap tidak disalin.
	rubrics := map[string][]quiz.QuizCriterion{}
	for _, question := range config.Questions {
		if len(question.Rubric) > 0 {
			rubrics[question.FieldID] = question.Rubric
		}
	}
	record["rubrics"] = rubrics
	return record, nil
}

// unmaskManagedResponse mendekripsi nilai PDP untuk satu respons setelah mencatat audit wajib.
func unmaskManagedResponse(ctx context.Context, tx pgx.Tx, kek *PDPCipher, command *pb.ResponseCommand, input responseQuery) (any, error) {
	reason := strings.TrimSpace(input.Reason)
	if !intakeID.MatchString(input.ResponseID) || len(reason) < 5 || len(reason) > 300 {
		return nil, status.Error(codes.InvalidArgument, "Alasan pembukaan data PDP wajib 5 hingga 300 karakter.")
	}
	record, _, _, _, err := readRecord(ctx, tx, command.FormId, input.ResponseID)
	if err != nil {
		return nil, err
	}
	stored, _ := record["answers"].(map[string]any)
	version, _ := record["version"].(int)
	identity, legacyEmail, err := readParticipantIdentity(ctx, tx, command.FormId, input.ResponseID)
	if err != nil {
		return nil, err
	}
	keys, err := kek.loadFormKeysMap(ctx, tx, command.EntityId, command.FormId)
	if err != nil {
		return nil, status.Error(codes.Internal, "Gagal memverifikasi integritas enkripsi respons.")
	}
	decrypted, fieldIDs, err := decryptAnswersWithKeys(keys, command.EntityId, command.UnitId, command.FormId, version, input.ResponseID, stored)
	if err != nil {
		return nil, status.Error(codes.Internal, "Gagal memverifikasi integritas enkripsi respons.")
	}
	decryptedIdentity, identityIDs, err := decryptAnswersWithKeys(keys, command.EntityId, command.UnitId, command.FormId, version, input.ResponseID, identity)
	if err != nil {
		return nil, status.Error(codes.Internal, "Gagal memverifikasi integritas identitas peserta.")
	}
	fieldIDs = append(fieldIDs, identityIDs...)
	if legacyEmail != nil && decryptedIdentity[participantEmailField] == nil {
		decryptedIdentity[participantEmailField] = *legacyEmail
		fieldIDs = append(fieldIDs, participantEmailField)
	}
	if fieldIDs == nil {
		fieldIDs = []string{}
	}
	// Catat audit lokal & outbox notifikasi SEBELUM mengembalikan nilai terbuka (bebas plaintext).
	auditID := randomID()
	if _, err := tx.Exec(ctx, `INSERT INTO submission.pdp_access_logs(id,form_id,entity_id,unit_id,actor_id,action,response_id,field_ids,reason)
		VALUES($1,$2,$3,$4,$5,'pdp:response_unmask',$6,$7,$8)`,
		auditID, command.FormId, command.EntityId, nullable(command.UnitId), command.ActorId, input.ResponseID, fieldIDs, reason); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload)
		VALUES($1,$2,$3,$4,'pdp.response_unmask.v1',$5)`,
		auditID, command.FormId, command.EntityId, nullable(command.UnitId),
		map[string]any{"actor_id": command.ActorId, "form_id": command.FormId, "response_id": input.ResponseID, "field_count": len(fieldIDs), "reason": reason, "occurred_at": time.Now().UTC()}); err != nil {
		return nil, err
	}
	return map[string]any{
		"id":              input.ResponseID,
		"version":         version,
		"answers":         decrypted,
		"identity":        decryptedIdentity,
		"unmasked_fields": fieldIDs,
		"audit_id":        auditID,
	}, nil
}

func summaryResponses(ctx context.Context, tx pgx.Tx, form string, input responseQuery) (any, error) {
	var total, pending, released int64
	var average *float64
	err := tx.QueryRow(ctx, `SELECT count(*),count(*) FILTER(WHERE g.result->>'status'='PENDING_MANUAL'),count(*) FILTER(WHERE g.released),
 avg((g.result->>'score')::numeric) FILTER(WHERE g.result->>'status'='GRADED' AND (g.result->>'maximum')::numeric>0)
 FROM submission.responses r LEFT JOIN submission.response_grades g ON g.response_id=r.id
 WHERE r.form_id=$1 AND ($2::integer=0 OR r.version=$2)`, form, input.Version).Scan(&total, &pending, &released, &average)
	if err != nil {
		return nil, err
	}
	versions := []map[string]any{}
	nextVersion := 0
	rows, err := tx.Query(ctx, `SELECT v.version,v.projection->>'title',count(r.id) FROM submission.form_versions v
 LEFT JOIN submission.responses r ON r.form_id=v.form_id AND r.version=v.version WHERE v.form_id=$1 AND ($2::integer=0 OR v.version<$2) GROUP BY v.form_id,v.version ORDER BY v.version DESC LIMIT 21`, form, input.VersionBefore)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var version int
		var title string
		var count int64
		if err = rows.Scan(&version, &title, &count); err != nil {
			rows.Close()
			return nil, err
		}
		if len(versions) == 20 {
			nextVersion = versions[len(versions)-1]["version"].(int)
			break
		}
		versions = append(versions, map[string]any{"version": version, "title": title, "count": count})
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	chosen := input.Version
	if chosen == 0 && len(versions) > 0 {
		chosen = versions[0]["version"].(int)
	}
	var projection publicSnapshot
	if chosen > 0 {
		var raw []byte
		err = tx.QueryRow(ctx, `SELECT projection FROM submission.form_versions WHERE form_id=$1 AND version=$2`, form, chosen).Scan(&raw)
		if err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &projection); err != nil {
			return nil, err
		}
	}
	if projection.Fields == nil {
		projection.Fields = []shared.Field{}
	}
	buckets := []map[string]any{}

	if input.FieldID != "" {
		index := slices.IndexFunc(projection.Fields, func(field shared.Field) bool { return field.ID == input.FieldID })
		if index < 0 {
			return nil, status.Error(codes.InvalidArgument, "Pertanyaan tidak terdapat pada versi tersebut.")
		}
		field := projection.Fields[index]
		sql := `SELECT r.answers->$3,count(*) FROM submission.responses r WHERE r.form_id=$1 AND r.version=$2 AND r.answers ? $3 GROUP BY r.answers->$3 ORDER BY count(*) DESC LIMIT 100`
		args := []any{form, chosen, input.FieldID}
		if field.Type == "checkbox_group" || field.Type == "select_combo" && field.Config.Multiple {
			sql = `SELECT choice,count(*) FROM submission.responses r CROSS JOIN LATERAL jsonb_array_elements(r.answers->$3) choice WHERE r.form_id=$1 AND r.version=$2 GROUP BY choice ORDER BY count(*) DESC LIMIT 100`
		}
		if field.Type == "matrix_grid" || field.Type == "matrix_checkbox" {
			if input.RowID == "" && len(field.Rows) > 0 {
				input.RowID = field.Rows[0].ID
			}
			if !slices.ContainsFunc(field.Rows, func(option shared.Option) bool { return option.ID == input.RowID }) {
				return nil, status.Error(codes.InvalidArgument, "Baris tidak sah.")
			}
			args = append(args, input.RowID)
			sql = `SELECT r.answers->$3->$4,count(*) FROM submission.responses r WHERE r.form_id=$1 AND r.version=$2 AND (r.answers->$3) ? $4 GROUP BY r.answers->$3->$4 ORDER BY count(*) DESC LIMIT 100`
			if field.Type == "matrix_checkbox" {
				sql = `SELECT choice,count(*) FROM submission.responses r CROSS JOIN LATERAL jsonb_array_elements(r.answers->$3->$4) choice WHERE r.form_id=$1 AND r.version=$2 GROUP BY choice ORDER BY count(*) DESC LIMIT 100`
			}
		}
		rows, err = tx.Query(ctx, sql, args...)
		if err != nil {
			return nil, err
		}
		// Cegah kebocoran objek terenkripsi pada agregat distribusi jawaban.
		encCount := int64(0)
		purgedCount := int64(0)
		for rows.Next() {
			var raw json.RawMessage
			var count int64
			if err = rows.Scan(&raw, &count); err != nil {
				rows.Close()
				return nil, err
			}
			var probe map[string]any
			if json.Unmarshal(raw, &probe) == nil {
				if _, isEnc := probe["enc_v"]; isEnc {
					encCount += count
					continue
				}
				if p, _ := probe["purged"].(bool); p {
					purgedCount += count
					continue
				}
			}
			buckets = append(buckets, map[string]any{"answer": raw, "count": count})
		}
		if encCount > 0 {
			buckets = append(buckets, map[string]any{"answer": json.RawMessage(`"[TERENKRIPSI · PDP]"`), "count": encCount})
		}
		if purgedCount > 0 {
			buckets = append(buckets, map[string]any{"answer": json.RawMessage(`"[DATA PDP DIHAPUS · RETENSI]"`), "count": purgedCount})
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}

	return map[string]any{"total": total, "pending_manual": pending, "released": released, "average_score": average, "versions": versions, "next_version": nextVersion,
		"field_id": input.FieldID, "question_version": chosen, "row_id": input.RowID, "fields": projection.Fields, "buckets": buckets, "updated_at": time.Now().UTC()}, nil
}

func mutateGrade(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand, input responseQuery) (any, error) {
	if !intakeID.MatchString(input.ResponseID) || !intakeID.MatchString(input.RequestID) || input.Revision < 0 {
		return nil, status.Error(codes.InvalidArgument, "Identitas/revisi nilai tidak sah.")
	}
	if err := lockIntake(ctx, tx, command.FormId); err != nil {
		return nil, err
	}
	// Urutan JSON dalam request tidak memengaruhi idempotensi. Aktor ikut terikat.
	raw, _ := json.Marshal(struct {
		Actor, Action, Form string
		Input               responseQuery
	}{command.ActorId, command.Action, command.FormId, input})
	payload := fingerprint(raw)
	var oldHash string
	var prior GradeState
	err := tx.QueryRow(ctx, `SELECT payload_hash,result FROM submission.grade_commands WHERE response_id=$1 AND request_id=$2 AND form_id=$3`, input.ResponseID, input.RequestID, command.FormId).Scan(&oldHash, &prior)
	if err == nil {
		if oldHash != payload {
			return nil, status.Error(codes.Aborted, "ID perubahan telah dipakai untuk payload berbeda.")
		}
		return prior, nil
	}
	if err != pgx.ErrNoRows {
		return nil, err
	}
	record, projection, config, grade, err := readRecord(ctx, tx, command.FormId, input.ResponseID)
	if err != nil {
		return nil, err
	}
	if projection.Mode != "QUIZ" {
		return nil, status.Error(codes.FailedPrecondition, "Respons ini bukan kuis.")
	}
	if grade.Revision != input.Revision {
		return nil, status.Error(codes.Aborted, "Nilai telah berubah. Muat ulang sebelum meninjau perubahan lokal.")
	}
	if command.Action == "GRADE" {
		if grade.Released && (command.Access != "OWNER" || !input.CorrectReleased) {
			return nil, status.Error(codes.FailedPrecondition, "Konfirmasikan koreksi nilai yang sudah dilepas sebagai pemilik.")
		}
		grade.Result, err = quiz.ApplyOverrides(grade.Result, input.Scores)
		if err != nil {
			return nil, status.Error(codes.InvalidArgument, err.Error())
		}
		grade.Result.ApplyThreshold(config.Exam)
		grade.Released = config.Release == "WHEN_GRADED" && grade.Result.Status == "GRADED"
	} else {
		if grade.Released {
			return nil, status.Error(codes.FailedPrecondition, "Nilai sudah dilepas.")
		}
		if len(input.Scores) > 0 || grade.Result.Status != "GRADED" {
			return nil, status.Error(codes.FailedPrecondition, "Semua pertanyaan harus selesai dinilai sebelum pelepasan.")
		}
		grade.Released = true
	}
	grade.Revision++
	_, err = tx.Exec(ctx, `INSERT INTO submission.response_grades(response_id,form_id,entity_id,unit_id,version,revision,result,released)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(response_id) DO UPDATE SET revision=excluded.revision,result=excluded.result,released=excluded.released,updated_at=now()`,
		input.ResponseID, command.FormId, command.EntityId, nullable(command.UnitId), record["version"], grade.Revision, grade.Result, grade.Released)
	if err != nil {
		return nil, err
	}
	_, err = tx.Exec(ctx, `INSERT INTO submission.grade_commands(response_id,request_id,form_id,entity_id,unit_id,actor_id,action,payload_hash,result) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		input.ResponseID, input.RequestID, command.FormId, command.EntityId, nullable(command.UnitId), command.ActorId, command.Action, payload, grade)
	if err != nil {
		return nil, err
	}
	event := "grade.updated.v1"
	if command.Action == "RELEASE" {
		event = "grade.released.v1"
	}
	_, err = tx.Exec(ctx, `INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload) VALUES($1,$2,$3,$4,$5,$6)`, randomID(), command.FormId, command.EntityId, nullable(command.UnitId), event,
		map[string]any{"response_id": input.ResponseID, "actor_id": command.ActorId, "grade_revision": grade.Revision, "version": record["version"], "released": grade.Released})
	return grade, err
}

func initialGrade(ctx context.Context, tx pgx.Tx, form string, version int, entity, unit, response string, projection publicSnapshot, answers map[string]any) error {
	return initialGradeWithAttempt(ctx, tx, form, version, entity, unit, response, projection, answers, nil)
}

func initialGradeWithAttempt(ctx context.Context, tx pgx.Tx, form string, version int, entity, unit, response string, projection publicSnapshot, answers map[string]any, attemptFieldIDs []string) error {
	if projection.Mode != "QUIZ" {
		return nil
	}
	var raw []byte
	if err := tx.QueryRow(ctx, `SELECT grading FROM submission.form_versions WHERE form_id=$1 AND version=$2`, form, version).Scan(&raw); err != nil {
		return err
	}
	var config quiz.QuizConfig
	if err := json.Unmarshal(raw, &config); err != nil {
		return err
	}
	result, err := quiz.EvaluateAttempt(config, projection.Fields, projection.Layout, answers, attemptFieldIDs)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO submission.response_grades(response_id,form_id,entity_id,unit_id,version,revision,result,released) VALUES($1,$2,$3,$4,$5,1,$6,$7)`,
		response, form, entity, nullable(unit), version, result, config.Release == "WHEN_GRADED" && result.Status == "GRADED")
	return err
}

// participantResult menerima kemampuan hasil yang terpisah dari izin submit.
// Token hasil disimpan hanya pada ledger privat dan dikirim ke pengisi sendiri.
func (service *Intake) participantResult(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Robots-Tag", "noindex")
	if r.Header.Get("Origin") != service.Origin {
		service.fail(w, refuse(403, "ORIGIN", "Asal permintaan ditolak."))
		return
	}
	var input struct {
		Ticket      string `json:"ticket"`
		RequestID   string `json:"request_id"`
		AccessToken string `json:"access_token"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
		service.fail(w, refuse(400, "INVALID_REQUEST", "Permintaan tidak sah."))
		return
	}
	var entity, unit, form, responseID string
	var proof, grant string
	if input.AccessToken != "" {
		var cap resultCapability
		if input.Ticket != "" || input.RequestID != "" || openCapability(service.Key, "td.results.v1", input.AccessToken, &cap) != nil || cap.Form != r.PathValue("form") || !intakeID.MatchString(cap.Entity) || cap.Unit != "" && !intakeID.MatchString(cap.Unit) || !intakeID.MatchString(cap.ResponseID) || !time.Now().Before(cap.Expires) {
			service.fail(w, refuse(403, "INVALID_TICKET", "Akses hasil tidak sah atau kedaluwarsa."))
			return
		}
		entity, unit, form, responseID, proof, grant = cap.Entity, cap.Unit, cap.Form, cap.ResponseID, input.AccessToken, cap.Grant
	} else {
		ticket, err := openTicket(service.Key, input.Ticket)
		if err != nil || ticket.Form != r.PathValue("form") || !intakeID.MatchString(input.RequestID) {
			service.fail(w, refuse(403, "INVALID_TICKET", "Tiket tidak sah."))
			return
		}
		entity, unit, form, proof, grant = ticket.Entity, ticket.Unit, ticket.Form, input.Ticket, ticket.Grant
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	var output any
	err := pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if err := setIntakeScope(ctx, tx, entity, unit); err != nil {
			return err
		}
		var stored, id string
		var version int
		var until time.Time
		var err error
		if input.AccessToken != "" {
			err = tx.QueryRow(ctx, `SELECT coalesce(result_token,''),response_id,retry_until,(receipt->>'version')::integer FROM submission.intake_ledger WHERE form_id=$1 AND response_id=$2`, form, responseID).Scan(&stored, &id, &until, &version)
			if err == nil && fingerprint([]byte(stored)) != fingerprint([]byte(proof)) {
				return refuse(404, "NOT_FOUND", "Hasil tidak tersedia.")
			}
		} else {
			err = tx.QueryRow(ctx, `SELECT ticket_hash,response_id,retry_until,(receipt->>'version')::integer FROM submission.intake_ledger WHERE form_id=$1 AND request_id=$2`, form, input.RequestID).Scan(&stored, &id, &until, &version)
			if err == nil && stored != fingerprint([]byte(proof)) {
				return refuse(404, "NOT_FOUND", "Hasil tidak tersedia.")
			}
		}
		if err == pgx.ErrNoRows {
			return refuse(404, "NOT_FOUND", "Hasil tidak tersedia.")
		}
		if err != nil {
			return err
		}
		if !time.Now().Before(until) {
			return refuse(410, "RETRY_EXPIRED", "Masa akses hasil berakhir.")
		}
		if grant != "" {
			if err := checkGrant(ctx, tx, intakeTicket{Form: form, Version: version, Grant: grant}, id); err != nil {
				return err
			}
		}
		_, projection, config, grade, err := readRecord(ctx, tx, form, id)
		if err != nil {
			return err
		}
		if projection.Mode != "QUIZ" {
			output = map[string]any{"status": "NOT_QUIZ"}
			return nil
		}
		if grade.Revision == 0 {
			output = map[string]any{"status": "NOT_GRADED", "title": projection.Title}
			return nil
		}
		result := quiz.Participant(config, grade.Result, grade.Released)
		result["title"] = projection.Title
		if grade.Released {
			fields := []map[string]any{}
			for _, field := range projection.Fields {
				fields = append(fields, map[string]any{"id": field.ID, "type": field.Type, "label": field.Label, "options": field.Options, "rows": field.Rows, "columns": field.Columns})
			}
			result["fields"] = fields
			var cNum, cCode, cStatus, cRecipient, cScore string
			var cIssued time.Time
			if err := tx.QueryRow(ctx, `SELECT certificate_number, verify_code, status, recipient_label, score_summary, issued_at
				FROM submission.certificates WHERE form_id=$1 AND response_id=$2`, form, id).Scan(
				&cNum, &cCode, &cStatus, &cRecipient, &cScore, &cIssued); err == nil {
				result["certificate"] = map[string]any{
					"certificate_number": cNum,
					"verify_code":        cCode,
					"status":             cStatus,
					"recipient_label":    cRecipient,
					"score_summary":      cScore,
					"issued_at":          cIssued.UTC().Format(time.RFC3339),
				}
			}
		}
		output = result
		return nil
	})
	if err != nil {
		service.fail(w, err)
		return
	}
	_ = json.NewEncoder(w).Encode(output)
}
