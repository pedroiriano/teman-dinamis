package application

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

type editCapability struct {
	Ticket     intakeTicket `json:"session"`
	ResponseID string       `json:"response"`
	Expires    time.Time    `json:"expires"`
}

func editableResponse(projection publicSnapshot) bool {
	return projection.Mode != "QUIZ"
}

func (service *Intake) editParticipant(save bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			Token     string         `json:"edit_token"`
			RequestID string         `json:"request_id,omitempty"`
			Revision  int            `json:"revision,omitempty"`
			Answers   map[string]any `json:"answers,omitempty"`
		}
		formID, err := service.participantRequest(w, r, 256*1024, &input)
		if err != nil {
			service.fail(w, err)
			return
		}
		var claims editCapability
		if len(input.Token) > 4096 || openCapability(service.Key, "td.edit.v1", input.Token, &claims) != nil ||
			claims.Ticket.Form != formID || !intakeID.MatchString(claims.ResponseID) {
			service.fail(w, refuse(403, "EDIT_INVALID", "Tautan edit tidak sah."))
			return
		}
		if save && (!intakeID.MatchString(input.RequestID) || input.Revision < 1 || input.Answers == nil) {
			service.fail(w, refuse(400, "INVALID_REQUEST", "Permintaan edit tidak sah."))
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		tokenHash := fingerprint([]byte(input.Token))
		payload, _ := json.Marshal(input)
		editHash := fingerprint(payload)
		var output map[string]any
		err = pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
			ticket := claims.Ticket
			if err := setIntakeScope(ctx, tx, ticket.Entity, ticket.Unit); err != nil {
				return err
			}
			if err := lockIntake(ctx, tx, formID); err != nil {
				return err
			}
			// Gunakan presisi timestamptz agar replay mengembalikan waktu edit yang sama.
			now := time.Now().UTC().Truncate(time.Microsecond)
			var receipt Receipt
			var stored string
			err := tx.QueryRow(ctx, `SELECT coalesce(edit_token,''),receipt FROM submission.intake_ledger WHERE form_id=$1 AND response_id=$2`,
				formID, claims.ResponseID).Scan(&stored, &receipt)
			if err == pgx.ErrNoRows || err == nil && fingerprint([]byte(stored)) != tokenHash {
				return refuse(404, "EDIT_INVALID", "Respons tidak tersedia.")
			}
			if err != nil {
				return err
			}
			if save {
				var priorID, priorHash string
				var revision int
				var edited time.Time
				err := tx.QueryRow(ctx, `SELECT response_id,payload_hash,revision,edited_at FROM submission.response_edits
					WHERE form_id=$1 AND request_id=$2`, formID, input.RequestID).Scan(&priorID, &priorHash, &revision, &edited)
				if err == nil {
					if priorID != claims.ResponseID || priorHash != editHash {
						return refuse(409, "IDEMPOTENCY_CONFLICT", "ID edit sudah dipakai untuk permintaan berbeda.")
					}
					if !now.Before(claims.Expires) {
						return refuse(410, "EDIT_EXPIRED", "Masa edit respons sudah berakhir.")
					}
					output = map[string]any{"receipt": receipt, "revision": revision, "edited_at": edited}
					return nil
				}
				if err != pgx.ErrNoRows {
					return err
				}
			}
			if !now.Before(claims.Expires) {
				return refuse(410, "EDIT_EXPIRED", "Masa edit respons sudah berakhir.")
			}
			gate, err := readGate(ctx, tx, formID)
			if err != nil {
				return err
			}
			if err := checkParticipantGate(ctx, tx, gate, ticket, now, true); err != nil {
				return err
			}
			if !gate.Settings.AllowEdit || !editableResponse(gate.Projection) {
				return refuse(403, "EDIT_DISABLED", "Formulir ini tidak membuka edit respons.")
			}
			if ticket.Grant != "" {
				if err := checkGrant(ctx, tx, ticket, claims.ResponseID); err != nil {
					return err
				}
			}
			var old map[string]any
			var revision int
			err = tx.QueryRow(ctx, `SELECT answers,edit_revision FROM submission.responses WHERE form_id=$1 AND id=$2 AND version=$3`,
				formID, claims.ResponseID, ticket.Version).Scan(&old, &revision)
			if err == pgx.ErrNoRows {
				return refuse(404, "EDIT_INVALID", "Respons tidak tersedia.")
			}
			if err != nil {
				return err
			}
			if !save {
				output = service.participantSnapshot(gate, formID)
				output["initial_answers"], output["revision"] = old, revision
				output["collect_email"] = false
				output["collect_name"] = false
				// Tiket media hanya berlaku untuk aset editor pada respons ini.
				media, err := sealCapability(service.Key, "td.edit-media.v1", claims)
				output["media_ticket"] = media
				return err
			}
			if input.Revision != revision {
				return refuse(409, "EDIT_CONFLICT", "Respons berubah pada tab lain. Salin perubahan Anda sebelum memuat respons terbaru.")
			}
			if err := validateIntake(gate.Projection, input.Answers); err != nil {
				return err
			}
			for _, field := range gate.Projection.Fields {
				if field.Type == "signature" || field.Type == "file_attachment" {
					prior, _ := json.Marshal(old[field.ID])
					next, _ := json.Marshal(input.Answers[field.ID])
					if !bytes.Equal(prior, next) {
						return refuse(422, "EDIT_ASSET_LOCKED", "Lampiran dan tanda tangan yang sudah dikirim harus dipertahankan.")
					}
				}
			}
			// Edit mengubah jawaban pada respons yang sama. Kuota, aset,
			// waktu penerimaan awal, dan identitas sudah terikat saat submit.
			if _, err := tx.Exec(ctx, `UPDATE submission.responses SET answers=$4,edit_revision=edit_revision+1,edited_at=$5
				WHERE form_id=$1 AND id=$2 AND version=$3`, formID, claims.ResponseID, ticket.Version, input.Answers, now); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO submission.response_edits(form_id,request_id,entity_id,unit_id,response_id,payload_hash,revision,edited_at)
				VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, formID, input.RequestID, ticket.Entity, nullable(ticket.Unit),
				claims.ResponseID, editHash, revision+1, now); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload)
				VALUES($1,$2,$3,$4,'response.edited.v1',$5)`, randomID(), formID, ticket.Entity, nullable(ticket.Unit),
				map[string]any{"response_id": claims.ResponseID, "version": ticket.Version}); err != nil {
				return err
			}
			output = map[string]any{"receipt": receipt, "revision": revision + 1, "edited_at": now}
			return nil
		})
		if err != nil {
			service.fail(w, err)
			return
		}
		_ = json.NewEncoder(w).Encode(output)
	}
}
