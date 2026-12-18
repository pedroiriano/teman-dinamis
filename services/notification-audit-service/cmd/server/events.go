package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"teman-dinamis/contracts/events"
)

type service struct {
	pool    *pgxpool.Pool
	targets map[string]webhookTarget
}

var errConflict = errors.New("conflict")
var errCursor = errors.New("cursor")

func scoped(ctx context.Context, pool *pgxpool.Pool, scope events.Scope, run func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('td.entity_id',$1,true),set_config('td.unit_id',$2,true)`, scope.Entity, scope.Unit); err != nil {
			return err
		}
		return run(tx)
	})
}

func lockForm(ctx context.Context, tx pgx.Tx, form string) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,4401))`, form)
	return err
}

func decode(w http.ResponseWriter, r *http.Request, value any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	reader := json.NewDecoder(r.Body)
	reader.DisallowUnknownFields()
	return reader.Decode(value) == nil && reader.Decode(new(any)) == io.EOF
}

func jsonReply(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func (s *service) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), time.Second)
	defer cancel()
	var ready bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM notification.schema_migrations WHERE version=1)`).Scan(&ready); err != nil || !ready {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *service) ingest(w http.ResponseWriter, r *http.Request) {
	var event events.Response
	if !decode(w, r, &event) || !event.Valid() {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	err := s.record(ctx, event)
	if err == nil {
		// Source confirms delivery only after event and webhook queue commit.
		w.WriteHeader(http.StatusNoContent)
	} else if errors.Is(err, errConflict) {
		w.WriteHeader(http.StatusConflict)
	} else {
		w.WriteHeader(http.StatusServiceUnavailable)
	}
}

func (s *service) record(ctx context.Context, event events.Response) error {
	event.Time = event.Time.UTC()
	return scoped(ctx, s.pool, event.Scope, func(tx pgx.Tx) error {
		// Serialize per form so the cursor order follows observable commits.
		if err := lockForm(ctx, tx, event.Form); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `INSERT INTO notification.events(id,form_id,entity_id,unit_id,payload)
			VALUES($1,$2,$3,nullif($4,'')::uuid,$5) ON CONFLICT DO NOTHING`, event.ID, event.Form, event.Entity, event.Unit, event)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			var same bool
			err := tx.QueryRow(ctx, `SELECT payload=$2::jsonb AND form_id=$3 FROM notification.events WHERE id=$1`,
				event.ID, event, event.Form).Scan(&same)
			if err == pgx.ErrNoRows || err == nil && !same {
				return errConflict
			}
			return err
		}
		// Enabling a destination does not replay responses that precede consent.
		// Subscription management and ingestion hold the same per-form lock.
		_, err = tx.Exec(ctx, `INSERT INTO notification.deliveries(event_id,form_id,entity_id,unit_id,target,revision)
			SELECT $1,form_id,entity_id,unit_id,target,revision FROM notification.subscriptions
			WHERE form_id=$2 AND target<>'' AND changed_at<=$3`, event.ID, event.Form, event.Time)
		return err
	})
}

func requestScope(r *http.Request) events.Scope {
	return events.Scope{Form: r.PathValue("form"), Entity: r.Header.Get("X-TD-Entity"), Unit: r.Header.Get("X-TD-Unit")}
}

func (s *service) feed(w http.ResponseWriter, r *http.Request) {
	scope, cursor := requestScope(r), r.URL.Query().Get("after")
	if !scope.Valid() || cursor != "" && !events.ValidID(cursor) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 9*time.Second)
	defer cancel()
	for attempt := range 8 {
		list, err := s.readFeed(ctx, scope, cursor)
		if errors.Is(err, errCursor) {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		if len(list) > 0 || cursor == "" || attempt == 7 {
			jsonReply(w, http.StatusOK, list)
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Second):
		}
	}
}

func (s *service) readFeed(ctx context.Context, scope events.Scope, cursor string) ([]events.Response, error) {
	list := make([]events.Response, 0)
	err := scoped(ctx, s.pool, scope, func(tx pgx.Tx) error {
		if cursor == "" {
			rows, err := tx.Query(ctx, `SELECT payload FROM (
			  SELECT payload,seq FROM notification.events WHERE form_id=$1 ORDER BY seq DESC LIMIT 30
			) recent ORDER BY seq`, scope.Form)
			if err != nil {
				return err
			}
			list, err = pgx.AppendRows(list, rows, pgx.RowTo[events.Response])
			return err
		}
		var seq int64
		if err := tx.QueryRow(ctx, `SELECT seq FROM notification.events WHERE form_id=$1 AND id=$2`, scope.Form, cursor).Scan(&seq); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return errCursor
			}
			return err
		}
		rows, err := tx.Query(ctx, `SELECT payload FROM notification.events WHERE form_id=$1 AND seq>$2 ORDER BY seq LIMIT 30`, scope.Form, seq)
		if err != nil {
			return err
		}
		list, err = pgx.AppendRows(list, rows, pgx.RowTo[events.Response])
		return err
	})
	return list, err
}
