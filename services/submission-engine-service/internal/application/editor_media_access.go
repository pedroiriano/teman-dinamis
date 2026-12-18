package application

import (
	"context"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	shared "teman-dinamis/contracts/form"
)

func (service *Intake) editorMediaAccess(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Robots-Tag", "noindex")
	formID, asset := r.PathValue("form"), r.PathValue("asset")
	if !intakeID.MatchString(formID) || !intakeID.MatchString(asset) {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	rawTicket := r.Header.Get("X-Intake-Ticket")
	rawEdit := r.Header.Get("X-Edit-Media-Ticket")
	var ticket intakeTicket
	var edit editCapability
	if rawTicket != "" {
		var err error
		ticket, err = openTicket(service.Key, rawTicket)
		if err != nil || ticket.Form != formID || !time.Now().Before(ticket.Expires) {
			w.WriteHeader(http.StatusForbidden)
			return
		}
	} else if rawEdit != "" {
		if openCapability(service.Key, "td.edit-media.v1", rawEdit, &edit) != nil ||
			edit.Ticket.Form != formID || !time.Now().Before(edit.Expires) {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		ticket = edit.Ticket
	}
	err := pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		entity, unit := ticket.Entity, ticket.Unit
		if ticket.Form == "" {
			err := tx.QueryRow(ctx, `SELECT entity_id,coalesce(unit_id::text,'') FROM submission.public_scope($1)`,
				formID).Scan(&entity, &unit)
			if err == pgx.ErrNoRows {
				return refuse(404, "NOT_FOUND", "Gambar tidak tersedia.")
			}
			if err != nil {
				return err
			}
		}
		if err := setIntakeScope(ctx, tx, entity, unit); err != nil {
			return err
		}
		gate, err := readGate(ctx, tx, formID)
		if err != nil {
			return err
		}
		if ticket.Form == "" {
			if err := gate.available(time.Now()); err != nil {
				return err
			}
		} else {
			if err := checkParticipantGate(ctx, tx, gate, ticket, time.Now(), rawEdit != ""); err != nil {
				return err
			}
			if rawEdit != "" && ticket.Grant != "" {
				if err := checkGrant(ctx, tx, ticket, edit.ResponseID); err != nil {
					return err
				}
			}
		}
		if !slices.Contains(shared.EditorMediaIDs(gate.Projection.Layout, gate.Projection.Theme), asset) {
			return refuse(404, "NOT_FOUND", "Gambar tidak tersedia.")
		}
		return nil
	})
	if err != nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		service.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
