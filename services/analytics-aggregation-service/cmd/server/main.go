package main

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"flag"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"teman-dinamis/contracts/events"
	"teman-dinamis/contracts/obs"
)

var (
	uuidRe        = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
	piiDigitsRe   = regexp.MustCompile(`\b[0-9]{16,18}\b`)
	forbiddenKeys = map[string]bool{
		"answers": true, "answer": true, "ciphertext": true, "ct": true, "nonce": true,
		"masked_preview": true, "signature": true, "email": true, "participant_email": true,
		"nik": true, "nip": true, "phone": true, "address": true, "lat": true, "lng": true,
		"plaintext": true, "answer_key": true, "rubric": true, "payload": true,
	}
)

// ValidateAndDecodeNonPIIEvent memastikan proyeksi analytics-aggregation-service (P3.2 / R6.1)
// tidak pernah menerima atau menyimpan plaintext PII, jawaban responden, tanda tangan, atau kunci kuis.
func ValidateAndDecodeNonPIIEvent(raw []byte) (events.Response, error) {
	var probe map[string]any
	if err := json.Unmarshal(raw, &probe); err != nil {
		return events.Response{}, errors.New("event body must be a JSON object")
	}
	if err := scanMapNoPII(probe, 0); err != nil {
		return events.Response{}, err
	}
	var ev events.Response
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&ev); err != nil || dec.Decode(new(any)) != io.EOF {
		return events.Response{}, errors.New("event envelope contains unknown or invalid fields")
	}
	if !ev.Valid() {
		return events.Response{}, errors.New("invalid response event envelope")
	}
	return ev, nil
}

func scanMapNoPII(m map[string]any, depth int) error {
	if depth > 6 {
		return errors.New("event payload nesting limit exceeded")
	}
	for k, v := range m {
		if forbiddenKeys[strings.ToLower(strings.TrimSpace(k))] {
			return errors.New("PII_PROJECTION_FORBIDDEN: key " + k + " is disallowed in analytics")
		}
		if err := scanValueNoPII(v, depth+1); err != nil {
			return err
		}
	}
	return nil
}

func scanValueNoPII(v any, depth int) error {
	switch typed := v.(type) {
	case string:
		if piiDigitsRe.MatchString(typed) {
			return errors.New("PII_PROJECTION_FORBIDDEN: 16-18 digit identifier detected in analytics event")
		}
	case map[string]any:
		return scanMapNoPII(typed, depth)
	case []any:
		for _, item := range typed {
			if err := scanValueNoPII(item, depth+1); err != nil {
				return err
			}
		}
	}
	return nil
}

type analyticsServer struct {
	pool        *pgxpool.Pool
	iamURL      string
	iamKey      string
	internalKey string
	client      *http.Client
}

func (s *analyticsServer) ingestEvent(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	if s.internalKey != "" {
		got := r.Header.Get("X-Internal-Key")
		if subtle.ConstantTimeCompare([]byte(got), []byte(s.internalKey)) != 1 {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32*1024)
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	ev, err := ValidateAndDecodeNonPIIEvent(raw)
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		code := "INVALID_EVENT"
		if strings.Contains(err.Error(), "PII_PROJECTION_FORBIDDEN") {
			code = "PII_PROJECTION_FORBIDDEN"
		}
		_ = json.NewEncoder(w).Encode(map[string]string{"code": code, "error": err.Error()})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('td.entity_id',$1,true), set_config('td.unit_id',$2,true)`, ev.Entity, ev.Unit); err != nil {
			return err
		}
		var unitVal any
		if ev.Unit != "" {
			unitVal = ev.Unit
		}
		tag, err := tx.Exec(ctx, `INSERT INTO analytics.processed_events(event_id, event_type, entity_id, unit_id, form_id)
			VALUES($1, $2, $3, $4, $5) ON CONFLICT (event_id) DO NOTHING`,
			ev.ID, ev.Type, ev.Entity, unitVal, ev.Form)
		if err != nil {
			return err
		}
		// Replay idempoten: event yang sudah diproses tidak boleh menggandakan angka agregat.
		if tag.RowsAffected() == 0 {
			return nil
		}
		day := ev.Time.UTC().Format("2006-01-02")
		if ev.Time.IsZero() {
			day = time.Now().UTC().Format("2006-01-02")
		}
		var dTotal, dEdited, dDLP, dPurged, dGraded, dReleased int64
		switch ev.Type {
		case "response.accepted.v1":
			dTotal = 1
		case "response.edited.v1":
			dEdited = 1
		case "pdp.dlp_flagged.v1":
			dDLP = 1
		case "pdp.retention_purge.v1":
			dPurged = 1
		case "grade.updated.v1":
			dGraded = 1
		case "grade.released.v1":
			dReleased = 1
		default:
			return nil
		}
		_, err = tx.Exec(ctx, `INSERT INTO analytics.form_daily_aggregates(
				entity_id, unit_id, unit_scope_key, form_id, day,
				total_responses, edited_responses, dlp_flagged_count, pii_purged_count, quiz_graded_count, quiz_released_count, updated_at
			) VALUES($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11, now())
			ON CONFLICT (entity_id, unit_scope_key, form_id, day) DO UPDATE SET
				total_responses     = analytics.form_daily_aggregates.total_responses     + excluded.total_responses,
				edited_responses    = analytics.form_daily_aggregates.edited_responses    + excluded.edited_responses,
				dlp_flagged_count   = analytics.form_daily_aggregates.dlp_flagged_count   + excluded.dlp_flagged_count,
				pii_purged_count    = analytics.form_daily_aggregates.pii_purged_count    + excluded.pii_purged_count,
				quiz_graded_count   = analytics.form_daily_aggregates.quiz_graded_count   + excluded.quiz_graded_count,
				quiz_released_count = analytics.form_daily_aggregates.quiz_released_count + excluded.quiz_released_count,
				updated_at          = now()`,
			ev.Entity, unitVal, ev.Unit, ev.Form, day,
			dTotal, dEdited, dDLP, dPurged, dGraded, dReleased)
		return err
	})
	if err != nil {
		log.Print("analytics ingest failed")
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type analyticsScope struct {
	Units         []string `json:"oversight_units"`
	IncludeEntity bool     `json:"include_entity"`
}

func (s *analyticsServer) authorize(r *http.Request, entityID, unitID string) (analyticsScope, int, error) {
	var scope analyticsScope
	cookie, err := r.Cookie("__Host-td_session")
	if err != nil {
		return scope, http.StatusUnauthorized, errors.New("Masuk untuk melanjutkan.")
	}
	endpoint := s.iamURL + "/internal/entities/" + entityID + "/analytics-scope?" + url.Values{"unit": {unitID}}.Encode()
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, endpoint, nil)
	if err != nil {
		return scope, http.StatusServiceUnavailable, err
	}
	req.AddCookie(cookie)
	req.Header.Set("Authorization", "Bearer "+s.iamKey)
	resp, err := s.client.Do(req)
	if err != nil {
		return scope, http.StatusServiceUnavailable, errors.New("Layanan IAM tidak tersedia.")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return scope, resp.StatusCode, errors.New("Akses analitik ditolak.")
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&scope); err != nil || scope.Units == nil || scope.IncludeEntity != (unitID == "") {
		return scope, http.StatusServiceUnavailable, errors.New("Lingkup analitik tidak dapat diverifikasi.")
	}
	for _, unit := range scope.Units {
		if !uuidRe.MatchString(unit) {
			return scope, http.StatusServiceUnavailable, errors.New("Lingkup analitik tidak dapat diverifikasi.")
		}
	}
	return scope, http.StatusOK, nil
}

func parseAnalyticsDateRange(fromStr, toStr, daysStr string) (fromDate, toDate string, ok bool) {
	if fromStr != "" {
		if _, err := time.Parse("2006-01-02", fromStr); err != nil {
			return "", "", false
		}
		fromDate = fromStr
	}
	if toStr != "" {
		if _, err := time.Parse("2006-01-02", toStr); err != nil {
			return "", "", false
		}
		toDate = toStr
	}
	if fromDate != "" && toDate != "" && fromDate > toDate {
		return "", "", false
	}
	if fromDate == "" && toDate == "" && daysStr != "" {
		d, err := strconv.Atoi(daysStr)
		if err != nil || d < 1 || d > 365 {
			return "", "", false
		}
		now := time.Now().UTC()
		toDate = now.Format("2006-01-02")
		fromDate = now.AddDate(0, 0, -(d - 1)).Format("2006-01-02")
	}
	return fromDate, toDate, true
}

// summary mengembalikan agregat non-PII sesuai RLS entitas/unit aktif tanpa
// membuka jawaban individual, tanda tangan, ataupun kunci kuis.
func (s *analyticsServer) summary(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Robots-Tag", "noindex")

	entityID := r.PathValue("entity")
	unitID := r.URL.Query().Get("unit")
	if !uuidRe.MatchString(entityID) || (unitID != "" && !uuidRe.MatchString(unitID)) {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "ID lingkup tidak valid."})
		return
	}
	fromDate, toDate, dateOK := parseAnalyticsDateRange(
		strings.TrimSpace(r.URL.Query().Get("from")),
		strings.TrimSpace(r.URL.Query().Get("to")),
		strings.TrimSpace(r.URL.Query().Get("days")),
	)
	if !dateOK {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Rentang tanggal analitik tidak valid."})
		return
	}
	scope, status, err := s.authorize(r, entityID, unitID)
	if err != nil {
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()

	var totalResp, editedResp, dlpFlagged, piiPurged, quizGraded, quizReleased int64
	type dailyRow struct {
		Day       string `json:"day"`
		Responses int64  `json:"responses"`
		DLPFlags  int64  `json:"dlp_flagged"`
	}
	type formRow struct {
		FormID       string `json:"form_id"`
		Responses    int64  `json:"responses"`
		QuizGraded   int64  `json:"quiz_graded"`
		QuizReleased int64  `json:"quiz_released"`
		DLPFlags     int64  `json:"dlp_flagged"`
		Purged       int64  `json:"pii_purged"`
	}
	type unitRow struct {
		UnitID       string `json:"unit_id"`
		Responses    int64  `json:"responses"`
		QuizGraded   int64  `json:"quiz_graded"`
		QuizReleased int64  `json:"quiz_released"`
		DLPFlags     int64  `json:"dlp_flagged"`
	}
	daily := []dailyRow{}
	perForm := []formRow{}
	unitBreakdown := []unitRow{}

	var fromArg, toArg any
	if fromDate != "" {
		fromArg = fromDate
	}
	if toDate != "" {
		toArg = toDate
	}

	err = pgx.BeginTxFunc(ctx, s.pool, pgx.TxOptions{AccessMode: pgx.ReadOnly, IsoLevel: pgx.RepeatableRead}, func(tx pgx.Tx) error {
		// Apply IAM's permitted units to all totals and breakdowns in one snapshot.
		if _, err := tx.Exec(ctx, `SELECT set_config('td.entity_id',$1,true), set_config('td.unit_id','',true),
			set_config('td.analytics_summary','1',true),set_config('td.analytics_units',$2,true),
			set_config('td.analytics_include_entity',$3,true)`, entityID, strings.Join(scope.Units, ","), strconv.FormatBool(scope.IncludeEntity)); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT
			coalesce(sum(total_responses),0),
			coalesce(sum(edited_responses),0),
			coalesce(sum(dlp_flagged_count),0),
			coalesce(sum(pii_purged_count),0),
			coalesce(sum(quiz_graded_count),0),
			coalesce(sum(quiz_released_count),0)
			FROM analytics.form_daily_aggregates
			WHERE ($1::date IS NULL OR day >= $1::date) AND ($2::date IS NULL OR day <= $2::date)`, fromArg, toArg).Scan(
			&totalResp, &editedResp, &dlpFlagged, &piiPurged, &quizGraded, &quizReleased); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT day::text, sum(total_responses), sum(dlp_flagged_count)
			FROM analytics.form_daily_aggregates
			WHERE ($1::date IS NULL OR day >= $1::date) AND ($2::date IS NULL OR day <= $2::date)
			GROUP BY day ORDER BY day DESC LIMIT 30`, fromArg, toArg)
		if err != nil {
			return err
		}
		for rows.Next() {
			var d dailyRow
			if err := rows.Scan(&d.Day, &d.Responses, &d.DLPFlags); err != nil {
				rows.Close()
				return err
			}
			daily = append(daily, d)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		frows, err := tx.Query(ctx, `SELECT form_id::text, sum(total_responses), sum(quiz_graded_count), sum(quiz_released_count), sum(dlp_flagged_count), sum(pii_purged_count)
			FROM analytics.form_daily_aggregates
			WHERE ($1::date IS NULL OR day >= $1::date) AND ($2::date IS NULL OR day <= $2::date)
			GROUP BY form_id ORDER BY sum(total_responses) DESC LIMIT 50`, fromArg, toArg)
		if err != nil {
			return err
		}
		for frows.Next() {
			var f formRow
			if err := frows.Scan(&f.FormID, &f.Responses, &f.QuizGraded, &f.QuizReleased, &f.DLPFlags, &f.Purged); err != nil {
				frows.Close()
				return err
			}
			perForm = append(perForm, f)
		}
		frows.Close()
		if err := frows.Err(); err != nil {
			return err
		}
		urows, err := tx.Query(ctx, `SELECT unit_scope_key, sum(total_responses), sum(quiz_graded_count), sum(quiz_released_count), sum(dlp_flagged_count)
			FROM analytics.form_daily_aggregates
			WHERE ($1::date IS NULL OR day >= $1::date) AND ($2::date IS NULL OR day <= $2::date)
			GROUP BY unit_scope_key ORDER BY sum(total_responses) DESC LIMIT 50`, fromArg, toArg)
		if err != nil {
			return err
		}
		for urows.Next() {
			var u unitRow
			if err := urows.Scan(&u.UnitID, &u.Responses, &u.QuizGraded, &u.QuizReleased, &u.DLPFlags); err != nil {
				urows.Close()
				return err
			}
			unitBreakdown = append(unitBreakdown, u)
		}
		urows.Close()
		return urows.Err()
	})
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "Layanan analitik belum tersedia."})
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"entity_id":           entityID,
		"unit_id":             unitID,
		"from":                fromDate,
		"to":                  toDate,
		"pii_isolated":        true,
		"total_responses":     totalResp,
		"edited_responses":    editedResp,
		"dlp_flagged_count":   dlpFlagged,
		"pii_purged_count":    piiPurged,
		"quiz_graded_count":   quizGraded,
		"quiz_released_count": quizReleased,
		"daily_trend":         daily,
		"per_form":            perForm,
		"unit_breakdown":      unitBreakdown,
		"updated_at":          time.Now().UTC().Format(time.RFC3339),
	})
}

func main() {
	probe := flag.Bool("probe", false, "check Analytics readiness")
	flag.Parse()
	if *probe {
		resp, err := (&http.Client{Timeout: 2 * time.Second}).Get("http://127.0.0.1:8085/health/ready")
		if err != nil {
			log.Fatal("Analytics unavailable")
		}
		resp.Body.Close()
		if resp.StatusCode != 200 {
			log.Fatal("Analytics not ready")
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	dbPass, err := os.ReadFile(os.Getenv("ANALYTICS_DB_PASSWORD_FILE"))
	if err != nil || strings.TrimSpace(string(dbPass)) == "" {
		log.Fatal("Analytics DB password missing")
	}
	iamKey, err := os.ReadFile(os.Getenv("FORM_IAM_KEY_FILE"))
	if err != nil || len(strings.TrimSpace(string(iamKey))) < 32 {
		log.Fatal("Analytics IAM service key missing")
	}
	internalKeyRaw, err := os.ReadFile(os.Getenv("ANALYTICS_INTERNAL_KEY_FILE"))
	if err != nil || len(strings.TrimSpace(string(internalKeyRaw))) < 32 {
		log.Fatal("Analytics internal ingest key missing")
	}
	dsn := url.URL{
		Scheme:   "postgres",
		User:     url.UserPassword("analytics_runtime", strings.TrimSpace(string(dbPass))),
		Host:     "postgres:5432",
		Path:     "/teman_dinamis",
		RawQuery: "sslmode=disable",
	}
	pool, err := pgxpool.New(ctx, dsn.String())
	if err != nil {
		log.Fatal("Analytics database configuration failed")
	}
	defer pool.Close()

	app := &analyticsServer{
		pool:        pool,
		iamURL:      "http://iam:8081",
		iamKey:      strings.TrimSpace(string(iamKey)),
		internalKey: strings.TrimSpace(string(internalKeyRaw)),
		client:      &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health/ready", func(w http.ResponseWriter, r *http.Request) {
		check, cancel := context.WithTimeout(r.Context(), time.Second)
		defer cancel()
		var v int
		if err := pool.QueryRow(check, `SELECT max(version) FROM analytics.schema_migrations`).Scan(&v); err != nil || v < 2 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusOK)
	})
	mux.HandleFunc("POST /internal/events", app.ingestEvent)
	mux.HandleFunc("GET /entities/{entity}/summary", app.summary)

	metrics := obs.New("analytics-aggregation-service")
	srv := &http.Server{
		Addr:              ":8085",
		Handler:           metrics.Wrap(mux),
		ReadHeaderTimeout: 3 * time.Second,
		ReadTimeout:       5 * time.Second,
		WriteTimeout:      5 * time.Second,
		IdleTimeout:       30 * time.Second,
	}
	go func() {
		<-ctx.Done()
		finish, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(finish)
	}()
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("Analytics HTTP listener failed")
	}
}
