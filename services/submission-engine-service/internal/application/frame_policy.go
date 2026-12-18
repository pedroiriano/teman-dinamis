package application

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	shared "teman-dinamis/contracts/form"
)

// framePolicy adalah subrequest gateway. Kebijakan berasal dari snapshot
// PUBLIC efektif, bukan draf atau header pengunjung. Header hanya dirakit dari
// origin tervalidasi; kegagalan database menolak pemuatan, bukan membuka '*'.
func (service *Intake) framePolicy(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Frame-Ancestors", "'none'")
	raw := r.Header.Get("X-Original-URI")
	if len(raw) > 2048 {
		return
	}
	parsed, err := url.ParseRequestURI(raw)
	if err != nil {
		return
	}
	parts := strings.Split(strings.Trim(parsed.Path, "/"), "/")
	if len(parts) != 2 || parts[0] != "f" || !intakeID.MatchString(parts[1]) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), time.Second)
	defer cancel()
	ancestors := "'none'"
	err = pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		var entity string
		var unit *string
		err := tx.QueryRow(ctx, `SELECT entity_id,unit_id FROM submission.public_scope($1)`, parts[1]).Scan(&entity, &unit)
		if err == pgx.ErrNoRows {
			return nil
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
		var bytes []byte
		if err = tx.QueryRow(ctx, `SELECT v.settings FROM submission.form_gates g JOIN submission.form_versions v ON v.form_id=g.form_id AND v.version=g.version WHERE g.form_id=$1 AND g.status='PUBLISHED'`, parts[1]).Scan(&bytes); err != nil {
			if err == pgx.ErrNoRows {
				return nil
			}
			return err
		}
		var settings intakeSettings
		if err = json.Unmarshal(bytes, &settings); err != nil {
			return err
		}
		if settings.Mode != "PUBLIC" || !shared.ValidEmbedOrigins(settings.EmbedOrigins) {
			return nil
		}
		ancestors = "'self'"
		if len(settings.EmbedOrigins) > 0 {
			ancestors += " " + strings.Join(settings.EmbedOrigins, " ")
		}
		return nil
	})
	if err != nil {
		w.WriteHeader(503)
		return
	}
	w.Header().Set("X-Frame-Ancestors", ancestors)
	w.WriteHeader(200)
}
