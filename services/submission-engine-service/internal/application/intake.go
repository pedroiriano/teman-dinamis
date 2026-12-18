package application

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	jsonschema "github.com/santhosh-tekuri/jsonschema/v6"
	"github.com/santhosh-tekuri/jsonschema/v6/kind"
	shared "teman-dinamis/contracts/form"
	"teman-dinamis/contracts/quiz"
)

type projectionCacheKey struct {
	FormID  string
	Version int
	Hash    string
}

// projectionCache meng-cache hasil unmarshal publicSnapshot yang immutable per (form_id, version, version_hash)
// sehingga jalur submit berfrekuensi tinggi tidak mengulang alokasi JSON besar pada setiap permintaan.
var (
	projectionCacheMu sync.RWMutex
	projectionCache   = map[projectionCacheKey]publicSnapshot{}
)

const maxProjectionCacheEntries = 256

func decodeCachedProjection(formID string, version int, hash string, raw []byte) (publicSnapshot, error) {
	key := projectionCacheKey{FormID: formID, Version: version, Hash: hash}
	projectionCacheMu.RLock()
	cached, ok := projectionCache[key]
	projectionCacheMu.RUnlock()
	if ok {
		return cached, nil
	}
	var parsed publicSnapshot
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return parsed, err
	}
	projectionCacheMu.Lock()
	if len(projectionCache) >= maxProjectionCacheEntries {
		clear(projectionCache)
	}
	projectionCache[key] = parsed
	projectionCacheMu.Unlock()
	return parsed, nil
}

var intakeID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// Intake adalah batas HTTP publik. Identitas tenant hanya berasal dari routing
// PUBLIC milik layanan atau tiket terenkripsi, tidak dari payload responden.
type Intake struct {
	Pool           *pgxpool.Pool
	Key            []byte
	PDPCipher      *PDPCipher
	Origin         string
	ScannerAddress string
	uploadSlots    chan struct{}
}
type intakeError struct {
	Status        int
	Code, Message string
	Fields        map[string]string
}

func (err intakeError) Error() string { return err.Code }
func refuse(status int, code, message string) error {
	return intakeError{Status: status, Code: code, Message: message}
}

type responseInput struct {
	Name               string         `json:"name,omitempty"`
	Email              string         `json:"email,omitempty"`
	Ticket             string         `json:"ticket"`
	RequestID          string         `json:"request_id"`
	Version            int            `json:"version"`
	Hash               string         `json:"version_hash"`
	Answers            map[string]any `json:"answers"`
	PDPConsentAccepted bool           `json:"pdp_consent_accepted,omitempty"`
	PDPNoticeHash      string         `json:"pdp_notice_hash,omitempty"`
	AttemptToken       string         `json:"attempt_token,omitempty"`
}
type Receipt struct {
	EditToken   string    `json:"-"`
	ResultToken string    `json:"-"`
	ID          string    `json:"id"`
	FormID      string    `json:"form_id"`
	Version     int       `json:"version"`
	ReceivedAt  time.Time `json:"received_at"`
	RetryUntil  time.Time `json:"retry_until"`
}
type publicSnapshot struct {
	Theme       *shared.Theme            `json:"theme,omitempty"`
	Title       string                   `json:"title"`
	Description string                   `json:"description"`
	Fields      []shared.Field           `json:"fields"`
	Compiled    json.RawMessage          `json:"compiled_schema"`
	Layout      *shared.Layout           `json:"layout,omitempty"`
	Mode        string                   `json:"mode,omitempty"`
	PDPNotice   *shared.PDPNotice        `json:"pdp_notice,omitempty"`
	Exam        *quiz.PublicExamSettings `json:"exam,omitempty"`
}
type intakeSettings struct {
	Indexable    bool       `json:"indexable"`
	CollectEmail bool       `json:"collect_email"`
	CollectName  bool       `json:"collect_name"`
	AllowEdit    bool       `json:"allow_response_edit"`
	EmbedOrigins []string   `json:"embed_origins,omitempty"`
	Mode         string     `json:"access_mode"`
	Starts       *time.Time `json:"starts_at"`
	Ends         *time.Time `json:"ends_at"`
	Quota        *int64     `json:"quota"`
}
type intakeGate struct {
	Version      int
	Hash, Status string
	Count        int64
	Projection   publicSnapshot
	Settings     intakeSettings
}

func (service *Intake) Register(mux *http.ServeMux) {
	service.uploadSlots = make(chan struct{}, 2)
	mux.HandleFunc("GET /forms/{form}", service.handle(false))
	mux.HandleFunc("POST /forms/{form}/access", service.openParticipant)
	mux.HandleFunc("POST /forms/{form}/edit-session", service.editParticipant(false))
	mux.HandleFunc("POST /forms/{form}/edit", service.editParticipant(true))
	mux.HandleFunc("GET /s/{slug}", service.redirectShortLink)
	mux.HandleFunc("GET /frame-policy", service.framePolicy)
	mux.HandleFunc("GET /internal/seo/{form}", service.indexablePage)
	mux.HandleFunc("GET /internal/sitemap", service.publicSitemap)
	mux.HandleFunc("GET /editor-media-access/{form}/{asset}", service.editorMediaAccess)
	mux.HandleFunc("POST /forms/{form}/responses", service.handle(true))
	mux.HandleFunc("POST /forms/{form}/attempt", service.startOrResumeAttempt)
	mux.HandleFunc("POST /forms/{form}/geo-address", service.geoAddress)
	mux.HandleFunc("POST /forms/{form}/result", service.participantResult)
	mux.HandleFunc("GET /certificates/verify/{code}", service.verifyCertificate)
	mux.HandleFunc("POST /forms/{form}/attachments/{field}", service.uploadAttachment)
	mux.HandleFunc("DELETE /forms/{form}/attachments/{asset}", service.discardAttachment)
}
func (service *Intake) handle(submit bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
		w.Header().Set("Referrer-Policy", "no-referrer")
		id := r.PathValue("form")
		if !intakeID.MatchString(id) {
			service.fail(w, refuse(404, "NOT_FOUND", "Formulir tidak tersedia."))
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		var data any
		var err error
		status := 200
		if submit {
			if r.Header.Get("Origin") != service.Origin {
				service.fail(w, refuse(403, "ORIGIN", "Asal permintaan tidak diizinkan."))
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, 256*1024)
			var input responseInput
			decoder := json.NewDecoder(r.Body)
			decoder.DisallowUnknownFields()
			decoder.UseNumber()
			if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF || input.Answers == nil || !intakeID.MatchString(input.RequestID) {
				service.fail(w, refuse(400, "INVALID_REQUEST", "Permintaan jawaban tidak sesuai kontrak."))
				return
			}
			var receipt Receipt
			var replay bool
			receipt, replay, err = service.accept(ctx, id, input)
			data = map[string]any{"receipt": receipt}
			if receipt.EditToken != "" {
				data.(map[string]any)["edit_token"] = receipt.EditToken
			}
			if receipt.ResultToken != "" {
				data.(map[string]any)["result_access_token"] = receipt.ResultToken
			}
			if !replay {
				status = 201
			}
		} else {
			data, err = service.load(ctx, id, "", "")
		}
		if err != nil {
			service.fail(w, err)
			return
		}
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(data)
	}
}
func (service *Intake) fail(w http.ResponseWriter, err error) {
	var problem intakeError
	if !errors.As(err, &problem) {
		// Tidak menulis jawaban, tiket, SQL atau identitas responden ke log.
		log.Print("Intake transaction unavailable")
		problem = intakeError{Status: 503, Code: "UNAVAILABLE", Message: "Layanan belum dapat memastikan hasil. Coba kirim ulang permintaan yang sama."}
	}
	w.WriteHeader(problem.Status)
	_ = json.NewEncoder(w).Encode(map[string]any{"code": problem.Code, "message": problem.Message, "fields": problem.Fields})
}

func setIntakeScope(ctx context.Context, tx pgx.Tx, entity, unit string) error {
	_, err := tx.Exec(ctx, `SELECT set_config('td.entity_id',$1,true),set_config('td.unit_id',$2,true)`, entity, unit)
	return err
}
func lockIntake(ctx context.Context, tx pgx.Tx, id string) error {
	// Sama dengan ApplyCommand: penutupan/aktivasi dan perebutan slot berurutan.
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,4101))`, id)
	return err
}
func readGate(ctx context.Context, tx pgx.Tx, id string) (intakeGate, error) {
	var gate intakeGate
	var projection, settings []byte
	err := tx.QueryRow(ctx, `SELECT g.version,g.version_hash,g.status,g.accepted_count,v.projection,v.settings
 FROM submission.form_gates g JOIN submission.form_versions v ON v.form_id=g.form_id AND v.version=g.version
 WHERE g.form_id=$1`, id).Scan(&gate.Version, &gate.Hash, &gate.Status, &gate.Count, &projection, &settings)
	if err == pgx.ErrNoRows {
		return gate, refuse(404, "NOT_FOUND", "Formulir tidak tersedia.")
	}
	if err != nil {
		return gate, err
	}
	if err = json.Unmarshal(projection, &gate.Projection); err != nil {
		return gate, err
	}
	if err = json.Unmarshal(settings, &gate.Settings); err != nil {
		return gate, err
	}
	return gate, nil
}
func (gate intakeGate) available(now time.Time) error {
	if gate.Settings.Mode != "PUBLIC" {
		return refuse(403, "ACCESS_MODE_UNAVAILABLE", "Akses formulir ini belum tersedia pada jalur publik.")
	}
	if err := gate.open(now); err != nil {
		return err
	}
	if gate.Settings.Quota != nil && gate.Count >= *gate.Settings.Quota {
		return refuse(409, "QUOTA_FULL", "Kuota jawaban sudah terpenuhi.")
	}
	return nil
}

func (gate intakeGate) open(now time.Time) error {
	if gate.Status != "PUBLISHED" {
		return refuse(410, "CLOSED", "Formulir sudah ditutup.")
	}
	if gate.Settings.Starts != nil && now.Before(*gate.Settings.Starts) {
		return refuse(403, "NOT_STARTED", "Jadwal pengisian belum dimulai.")
	}
	if gate.Settings.Ends != nil && !now.Before(*gate.Settings.Ends) {
		return refuse(410, "ENDED", "Jadwal pengisian sudah berakhir.")
	}
	return nil
}
func (service *Intake) load(ctx context.Context, id, token, prefill string) (map[string]any, error) {
	var result map[string]any
	err := pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		var entity string
		var unit *string
		var grant string
		var err error
		if token == "" {
			err = tx.QueryRow(ctx, `SELECT entity_id,unit_id FROM submission.public_scope($1)`, id).Scan(&entity, &unit)
		} else {
			err = tx.QueryRow(ctx, `SELECT id,entity_id,unit_id FROM submission.participant_token_scope($1,$2)`, id, fingerprint([]byte(token))).Scan(&grant, &entity, &unit)
		}
		if err == pgx.ErrNoRows {
			return refuse(404, "NOT_FOUND", "Formulir atau undangan tidak tersedia.")
		}
		if err != nil {
			return err
		}
		unitID := ""
		if unit != nil {
			unitID = *unit
		}
		if err = setIntakeScope(ctx, tx, entity, unitID); err != nil {
			return err
		}
		if err = lockIntake(ctx, tx, id); err != nil {
			return err
		}
		gate, err := readGate(ctx, tx, id)
		if err != nil {
			return err
		}
		now := time.Now().UTC()
		claims := intakeTicket{Form: id, Entity: entity, Unit: unitID, Version: gate.Version, Hash: gate.Hash, ID: randomID(), Grant: grant, Expires: now.Add(24 * time.Hour)}
		if err = checkParticipantGate(ctx, tx, gate, claims, now, false); err != nil {
			return err
		}
		sealed, err := sealTicket(service.Key, claims)
		if err != nil {
			return err
		}
		result = service.participantSnapshot(gate, id)
		result["ticket"], result["ticket_expires_at"] = sealed, claims.Expires
		if prefill != "" {
			var defaults map[string]any
			err = tx.QueryRow(ctx, `SELECT defaults FROM submission.participant_links WHERE form_id=$1 AND id=$2 AND version=$3
				AND kind='PREFILL' AND revoked_at IS NULL AND expires_at>now()`, id, prefill, gate.Version).Scan(&defaults)
			if err != nil && err != pgx.ErrNoRows {
				return err
			}
			if err == nil && validPrefill(gate.Projection, defaults) {
				result["initial_answers"] = defaults
			} else {
				result["prefill_unavailable"] = true
			}
		}
		return nil
	})
	return result, err
}

func (service *Intake) participantSnapshot(gate intakeGate, id string) map[string]any {
	// Snapshot privat dan grading tidak dibaca oleh kueri HTTP peserta.
	snapshot := map[string]any{"form_id": id, "version": gate.Version, "version_hash": gate.Hash, "form": gate.Projection,
		"attachment_max_bytes": attachmentLimit, "access_mode": gate.Settings.Mode, "collect_email": gate.Settings.CollectEmail,
		"collect_name": gate.Settings.CollectName,
		"capabilities": map[string]bool{"uploads": service.ScannerAddress != "", "signature": service.ScannerAddress != "", "grading": gate.Projection.Mode == "QUIZ"}}
	if gate.Projection.PDPNotice != nil && gate.Projection.PDPNotice.HasPDPFields {
		snapshot["pdp_notice"] = gate.Projection.PDPNotice
	}
	return snapshot
}

func (service *Intake) openParticipant(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Token   string `json:"token"`
		Prefill string `json:"prefill"`
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	form, err := service.participantRequest(w, r, 4096, &input)
	if err == nil && (input.Token != "" && !validInvitation(input.Token) || input.Prefill != "" && !intakeID.MatchString(input.Prefill)) {
		err = refuse(404, "NOT_FOUND", "Formulir atau undangan tidak tersedia.")
	}
	if err == nil {
		var output map[string]any
		output, err = service.load(ctx, form, input.Token, input.Prefill)
		if err == nil {
			_ = json.NewEncoder(w).Encode(output)
			return
		}
	}
	service.fail(w, err)
}

func (service *Intake) participantRequest(w http.ResponseWriter, r *http.Request, limit int64, target any) (string, error) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
	w.Header().Set("Referrer-Policy", "no-referrer")
	form := r.PathValue("form")
	if r.Header.Get("Origin") != service.Origin || !intakeID.MatchString(form) {
		return "", refuse(403, "ORIGIN", "Asal atau formulir tidak sah.")
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	decoder.UseNumber()
	if decoder.Decode(target) != nil || decoder.Decode(new(any)) != io.EOF {
		return "", refuse(400, "INVALID_REQUEST", "Permintaan tidak sah.")
	}
	return form, nil
}

func (service *Intake) accept(ctx context.Context, id string, input responseInput) (Receipt, bool, error) {
	var receipt Receipt
	replay := false
	ticket, err := openTicket(service.Key, input.Ticket)
	if err != nil || ticket.Form != id || !intakeID.MatchString(ticket.Entity) || ticket.Unit != "" && !intakeID.MatchString(ticket.Unit) {
		return receipt, false, refuse(403, "INVALID_TICKET", "Tiket pengisian tidak valid.")
	}
	input.Email = strings.TrimSpace(input.Email)
	input.Name = strings.TrimSpace(input.Name)
	// Append an optional key so replays from legacy ledgers retain the same hash.
	payload, _ := json.Marshal(struct {
		Version      int
		Hash         string
		Answers      map[string]any
		Email        string `json:"Email,omitempty"`
		Consent      bool   `json:"Consent,omitempty"`
		Notice       string `json:"Notice,omitempty"`
		AttemptToken string `json:"AttemptToken,omitempty"`
		Name         string `json:"Name,omitempty"`
	}{input.Version, input.Hash, input.Answers, input.Email, input.PDPConsentAccepted, input.PDPNoticeHash, input.AttemptToken, input.Name})
	payloadHash, ticketHash := fingerprint(payload), fingerprint([]byte(input.Ticket))
	err = pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		// Pipelining fase baca dalam satu batch pada transaksi yang sama:
		// 1) tetapkan scope RLS dan advisory lock per formulir,
		// 2) periksa idempotency ledger,
		// 3) baca gate dan snapshot versi aktif.
		// PostgreSQL mengeksekusi statement dalam batch secara berurutan ketat sehingga RLS dan lock tetap berlaku penuh.
		var readBatch pgx.Batch
		readBatch.Queue(`SELECT set_config('td.entity_id',$1,true),set_config('td.unit_id',$2,true),pg_advisory_xact_lock(hashtextextended($3,4101))`, ticket.Entity, ticket.Unit, id)
		readBatch.Queue(`SELECT ticket_hash,payload_hash,receipt,retry_until,coalesce(result_token,''),coalesce(edit_token,'') FROM submission.intake_ledger WHERE form_id=$1 AND request_id=$2`, id, input.RequestID)
		readBatch.Queue(`SELECT g.version,g.version_hash,g.status,g.accepted_count,v.projection,v.settings
 FROM submission.form_gates g JOIN submission.form_versions v ON v.form_id=g.form_id AND v.version=g.version
 WHERE g.form_id=$1`, id)

		br := tx.SendBatch(ctx, &readBatch)
		_, scopeErr := br.Exec()
		var priorTicket, priorPayload string
		var until time.Time
		ledgerErr := br.QueryRow().Scan(&priorTicket, &priorPayload, &receipt, &until, &receipt.ResultToken, &receipt.EditToken)
		var gate intakeGate
		var rawProjection, rawSettings []byte
		gateErr := br.QueryRow().Scan(&gate.Version, &gate.Hash, &gate.Status, &gate.Count, &rawProjection, &rawSettings)
		closeErr := br.Close()

		if scopeErr != nil {
			return scopeErr
		}
		now := time.Now().UTC()
		// Replay sah mendahului kebijakan yang mungkin berubah sesudah commit.
		// Tombstone tidak dihapus bersama partisi; ID lama tidak menjadi request baru.
		if ledgerErr == nil {
			if closeErr != nil && !errors.Is(gateErr, pgx.ErrNoRows) {
				return closeErr
			}
			if priorTicket != ticketHash || priorPayload != payloadHash {
				return refuse(409, "IDEMPOTENCY_CONFLICT", "ID pengiriman sudah dipakai untuk permintaan berbeda.")
			}
			if !now.Before(until) {
				return refuse(410, "RETRY_EXPIRED", "Masa pengambilan ulang tanda terima berakhir.")
			}
			replay = true
			return nil
		}
		if !errors.Is(ledgerErr, pgx.ErrNoRows) {
			return ledgerErr
		}
		if !now.Before(ticket.Expires) {
			return refuse(410, "TICKET_EXPIRED", "Sesi pengisian berakhir. Buka formulir kembali sebelum membuat pengiriman baru.")
		}
		if errors.Is(gateErr, pgx.ErrNoRows) {
			return refuse(404, "NOT_FOUND", "Formulir tidak tersedia.")
		}
		if gateErr != nil {
			return gateErr
		}
		if closeErr != nil {
			return closeErr
		}
		var err error
		if gate.Projection, err = decodeCachedProjection(id, gate.Version, gate.Hash, rawProjection); err != nil {
			return err
		}
		if err = json.Unmarshal(rawSettings, &gate.Settings); err != nil {
			return err
		}
		if ticket.Version != input.Version || ticket.Hash != input.Hash {
			return refuse(409, "VERSION_CHANGED", "Versi formulir berubah. Buka kembali tautan peserta.")
		}
		if err = checkParticipantGate(ctx, tx, gate, ticket, now, false); err != nil {
			return err
		}
		if err := validateIdentity(gate.Settings, input); err != nil {
			return err
		}
		var activeAttemptID string
		var attemptFieldIDs []string
		if gate.Projection.Mode == "QUIZ" && (examRequiresAttempt(gate.Projection.Exam) || input.AttemptToken != "") {
			var attCap attemptCapability
			if input.AttemptToken == "" || openCapability(service.Key, "td.attempt.v1", input.AttemptToken, &attCap) != nil ||
				attCap.Form != id || attCap.Version != gate.Version || attCap.Entity != ticket.Entity || attCap.Unit != ticket.Unit {
				return refuse(403, "ATTEMPT_REQUIRED", "Mulai sesi ujian resmi terlebih dahulu sebelum mengirim jawaban.")
			}
			var attStatus string
			var attDeadline *time.Time
			err := tx.QueryRow(ctx, `SELECT status, question_order, deadline_at
				FROM submission.quiz_attempts WHERE id=$1 AND form_id=$2 AND version=$3 FOR UPDATE`,
				attCap.AttemptID, id, gate.Version).Scan(&attStatus, &attemptFieldIDs, &attDeadline)
			if errors.Is(err, pgx.ErrNoRows) {
				return refuse(403, "ATTEMPT_INVALID", "Sesi percobaan ujian tidak ditemukan.")
			}
			if err != nil {
				return err
			}
			if attStatus == "SUBMITTED" {
				return refuse(409, "ATTEMPT_ALREADY_SUBMITTED", "Percobaan ujian ini sudah dikirim.")
			}
			if attStatus == "EXPIRED" || (attDeadline != nil && !now.Before(*attDeadline)) {
				return refuse(409, "ATTEMPT_EXPIRED", "Waktu pengerjaan ujian telah habis menurut jam server.")
			}
			activeAttemptID = attCap.AttemptID
		}
		if err = validateAttemptAnswers(gate.Projection, attemptFieldIDs, input.Answers); err != nil {
			return err
		}
		var consentedAt *time.Time
		var consentHash string
		if gate.Projection.PDPNotice != nil && gate.Projection.PDPNotice.HasPDPFields {
			// Penegakan persetujuan eksplisit responden UU PDP di server.
			if !input.PDPConsentAccepted || strings.TrimSpace(input.PDPNoticeHash) != gate.Projection.PDPNotice.NoticeHash {
				return refuse(422, "PDP_CONSENT_REQUIRED", "Persetujuan Pemberitahuan Pelindungan Data Pribadi wajib dicentang sebelum mengirim jawaban.")
			}
			t := now
			consentedAt = &t
			consentHash = gate.Projection.PDPNotice.NoticeHash
		}
		receipt = Receipt{ID: randomID(), FormID: id, Version: gate.Version, ReceivedAt: now, RetryUntil: now.Add(30 * 24 * time.Hour)}
		if gate.Projection.Mode == "QUIZ" {
			receipt.ResultToken, err = sealCapability(service.Key, "td.results.v1", resultCapability{Form: id, Entity: ticket.Entity, Unit: ticket.Unit, ResponseID: receipt.ID, Grant: ticket.Grant, Expires: receipt.RetryUntil})
			if err != nil {
				return err
			}
		}
		if gate.Settings.AllowEdit && editableResponse(gate.Projection) {
			receipt.EditToken, err = sealCapability(service.Key, "td.edit.v1", editCapability{
				Ticket: ticket, ResponseID: receipt.ID, Expires: receipt.RetryUntil,
			})
			if err != nil {
				return err
			}
		}
		// Jawaban, satu slot kuota, ledger, blind index, receipt dan event keluar adalah satu commit.
		// Konsumen berikutnya menerima ID/versi saja, tanpa salinan jawaban/PII.
		storedAnswers, dlpFlagged, hasPDP, err := ProtectAnswers(ctx, tx, service.PDPCipher, ticket, gate, receipt.ID, input.Answers)
		if err != nil {
			return err
		}
		identity, err := sealParticipantIdentity(ctx, tx, service.PDPCipher, ticket.Entity, ticket.Unit, id, gate.Version, receipt.ID, input.Name, input.Email)
		if err != nil {
			return err
		}
		var piiExpiresAt *time.Time
		if gate.Projection.PDPNotice != nil && gate.Projection.PDPNotice.RetentionDays > 0 {
			exp := now.Add(time.Duration(gate.Projection.PDPNotice.RetentionDays) * 24 * time.Hour)
			piiExpiresAt = &exp
		} else if hasPDP || dlpFlagged || len(identity) > 0 {
			exp := now.Add(90 * 24 * time.Hour)
			piiExpiresAt = &exp
		}

		// Pipelining seluruh DML inti dalam satu batch transaksi untuk memangkas round-trip jaringan
		// tanpa mengubah atomisitas commit atau urutan ketergantungan FK.
		var writeBatch pgx.Batch
		writeBatch.Queue(`INSERT INTO submission.intake_ledger(form_id,request_id,entity_id,unit_id,ticket_hash,payload_hash,receipt,retry_until,result_token,edit_token) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
			id, input.RequestID, ticket.Entity, nullable(ticket.Unit), ticketHash, payloadHash, receipt, receipt.RetryUntil, nullable(receipt.ResultToken), nullable(receipt.EditToken))
		writeBatch.Queue(`INSERT INTO submission.responses(received_at,id,form_id,entity_id,unit_id,version,version_hash,answers,participant_identity,pdp_consent_accepted,pdp_notice_hash,pdp_consented_at,pii_expires_at,dlp_flagged) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
			now, receipt.ID, id, ticket.Entity, nullable(ticket.Unit), gate.Version, gate.Hash, storedAnswers, identity, consentedAt != nil, nullable(consentHash), consentedAt, piiExpiresAt, dlpFlagged)
		if ticket.Grant != "" {
			writeBatch.Queue(`UPDATE submission.participant_links SET response_id=$3 WHERE form_id=$1 AND id=$2`, id, ticket.Grant, receipt.ID)
		}
		if activeAttemptID != "" {
			writeBatch.Queue(`UPDATE submission.quiz_attempts SET status='SUBMITTED', submitted_at=$2, response_id=$3 WHERE id=$1`, activeAttemptID, now, receipt.ID)
		}
		writeBatch.Queue(`UPDATE submission.form_gates SET accepted_count=accepted_count+1 WHERE form_id=$1`, id)
		if dlpFlagged {
			writeBatch.Queue(`INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload) VALUES($1,$2,$3,$4,'pdp.dlp_flagged.v1',$5)`,
				randomID(), id, ticket.Entity, nullable(ticket.Unit), map[string]any{"response_id": receipt.ID, "form_id": id, "version": gate.Version, "detected_at": now})
		}
		writeBatch.Queue(`INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload) VALUES($1,$2,$3,$4,'response.accepted.v1',$5)`,
			receipt.ID, id, ticket.Entity, nullable(ticket.Unit), map[string]any{"response_id": receipt.ID, "form_id": id, "version": gate.Version, "version_hash": gate.Hash, "received_at": now})

		wbr := tx.SendBatch(ctx, &writeBatch)
		writeCount := writeBatch.Len()
		var firstWriteErr error
		for i := 0; i < writeCount; i++ {
			if _, execErr := wbr.Exec(); execErr != nil && firstWriteErr == nil {
				firstWriteErr = execErr
			}
		}
		if closeErr := wbr.Close(); firstWriteErr != nil {
			return firstWriteErr
		} else if closeErr != nil {
			return closeErr
		}

		if err = bindAttachments(ctx, tx, ticket, gate.Projection, input.Answers, receipt.ID); err != nil {
			return err
		}
		return initialGradeWithAttempt(ctx, tx, id, gate.Version, ticket.Entity, ticket.Unit, receipt.ID, gate.Projection, input.Answers, attemptFieldIDs)
	})
	return receipt, replay, err
}

func validateIntake(projection publicSnapshot, answers map[string]any) error {
	err := shared.ValidateAnswers(projection.Fields, projection.Compiled, answers)
	if err == nil {
		return nil
	}
	fields := map[string]string{}
	var fieldError shared.FieldAnswerError
	if errors.As(err, &fieldError) {
		fields[fieldError.ID] = "Periksa nilai isian ini."
	}
	var validation *jsonschema.ValidationError
	if errors.As(err, &validation) {
		var walk func(*jsonschema.ValidationError)
		walk = func(problem *jsonschema.ValidationError) {
			if len(problem.InstanceLocation) > 0 {
				fields[problem.InstanceLocation[0]] = "Periksa nilai isian ini."
			}
			if required, ok := problem.ErrorKind.(*kind.Required); ok && len(problem.InstanceLocation) == 0 {
				for _, id := range required.Missing {
					fields[id] = "Isian wajib belum diisi."
				}
			}
			for _, child := range problem.Causes {
				walk(child)
			}
		}
		walk(validation)
	}
	return intakeError{Status: 422, Code: "VALIDATION", Message: "Periksa isian sesuai aturan formulir. Jawaban belum disimpan.", Fields: fields}
}
