package application

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	shared "teman-dinamis/contracts/form"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/submission/internal/domain"
)

type participantLink struct {
	ID        string    `json:"id"`
	Version   int       `json:"version"`
	Kind      string    `json:"kind"`
	Label     string    `json:"label"`
	ExpiresAt time.Time `json:"expires_at"`
	Revoked   bool      `json:"revoked"`
	Used      bool      `json:"used"`
}

func (service *Responses) manageParticipantLinks(ctx context.Context, command *pb.ResponseCommand) (*pb.ResponseResult, error) {
	if command.Access != "OWNER" {
		return nil, status.Error(codes.PermissionDenied, "Tautan peserta hanya dapat dikelola pemilik.")
	}
	var input struct {
		ID       string         `json:"id"`
		Before   string         `json:"before"`
		Version  int            `json:"version"`
		Kind     string         `json:"kind"`
		Label    string         `json:"label"`
		Hours    int            `json:"hours"`
		Defaults map[string]any `json:"defaults"`
	}
	if len(command.PayloadJson) > 16384 || domain.Decode(command.PayloadJson, &input) != nil ||
		input.Before != "" && !intakeID.MatchString(input.Before) {
		return nil, status.Error(codes.InvalidArgument, "Permintaan tautan tidak valid.")
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	var result any
	err := pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if err := setIntakeScope(ctx, tx, command.EntityId, command.UnitId); err != nil {
			return err
		}
		formID := command.FormId
		if command.Action == "PARTICIPANT_LINKS_LIST" {
			var err error
			result, err = listParticipantLinks(ctx, tx, formID, input.Before)
			return err
		}
		// Revokasi, penerbitan, dan submit menggunakan kunci yang sama.
		if err := lockIntake(ctx, tx, formID); err != nil {
			return err
		}
		if command.Action == "PARTICIPANT_LINKS_REVOKE" {
			if !intakeID.MatchString(input.ID) {
				return status.Error(codes.InvalidArgument, "ID tautan tidak valid.")
			}
			tag, err := tx.Exec(ctx, `UPDATE submission.participant_links SET revoked_at=coalesce(revoked_at,now()) WHERE form_id=$1 AND id=$2`, formID, input.ID)
			if err == nil && tag.RowsAffected() != 1 {
				return status.Error(codes.NotFound, "Tautan tidak tersedia.")
			}
			result = map[string]bool{"revoked": true}
			return err
		}
		label := strings.TrimSpace(input.Label)
		if input.Hours < 1 || input.Hours > 30*24 || label == "" || len([]rune(label)) > 100 ||
			input.Kind != "TOKEN" && input.Kind != "PREFILL" {
			return status.Error(codes.InvalidArgument, "Isi label dan masa berlaku 1–720 jam.")
		}
		gate, err := readGate(ctx, tx, formID)
		if err != nil || gate.Status != "PUBLISHED" || input.Version != gate.Version || gate.Settings.Mode != "PUBLIC" && gate.Settings.Mode != "TOKEN" {
			return status.Error(codes.FailedPrecondition, "Muat ulang versi efektif yang sudah terbit.")
		}
		link := participantLink{ID: randomID(), Version: gate.Version, Kind: input.Kind, Label: label, ExpiresAt: time.Now().UTC().Add(time.Duration(input.Hours) * time.Hour)}
		var secret, digest string
		var defaults any
		if input.Kind == "TOKEN" {
			if gate.Settings.Mode != "TOKEN" || len(input.Defaults) != 0 {
				return status.Error(codes.InvalidArgument, "Undangan hanya untuk versi akses token.")
			}
			var raw [32]byte
			if _, err := rand.Read(raw[:]); err != nil {
				return err
			}
			secret = base64.RawURLEncoding.EncodeToString(raw[:])
			digest = fingerprint([]byte(secret))
		} else if !validPrefill(gate.Projection, input.Defaults) {
			return status.Error(codes.InvalidArgument, "Isian awal hanya menerima pilihan yang sah pada versi ini.")
		} else {
			defaults = input.Defaults
		}
		_, err = tx.Exec(ctx, `INSERT INTO submission.participant_links
			(id,form_id,entity_id,unit_id,version,actor_id,kind,label,expires_at,secret_hash,defaults)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
			link.ID, formID, command.EntityId, nullable(command.UnitId), link.Version, command.ActorId, link.Kind,
			link.Label, link.ExpiresAt, nullable(digest), defaults)
		result = map[string]any{"link": link, "token": secret}
		return err
	})
	if err != nil {
		if _, ok := status.FromError(err); ok {
			return nil, err
		}
		return nil, status.Error(codes.Unavailable, "Tautan belum dapat diproses.")
	}
	raw, err := json.Marshal(result)
	return &pb.ResponseResult{BodyJson: raw}, err
}

func listParticipantLinks(ctx context.Context, tx pgx.Tx, formID, before string) (any, error) {
	rows, err := tx.Query(ctx, `SELECT l.id,l.version,l.kind,l.label,l.expires_at,l.revoked_at IS NOT NULL,l.response_id IS NOT NULL
		FROM submission.participant_links l WHERE l.form_id=$1 AND
		($2::uuid IS NULL OR (l.created_at,l.id)<(SELECT created_at,id FROM submission.participant_links WHERE form_id=$1 AND id=$2))
		ORDER BY l.created_at DESC,l.id DESC LIMIT 31`, formID, nullable(before))
	if err != nil {
		return nil, err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (participantLink, error) {
		var item participantLink
		err := row.Scan(&item.ID, &item.Version, &item.Kind, &item.Label, &item.ExpiresAt, &item.Revoked, &item.Used)
		return item, err
	})
	if err != nil {
		return nil, err
	}
	next := ""
	if len(items) > 30 {
		next = items[29].ID
		items = items[:30]
	}
	return map[string]any{"items": items, "next": next}, nil
}

func validPrefill(projection publicSnapshot, defaults map[string]any) bool {
	if len(defaults) == 0 || len(defaults) > 20 {
		return false
	}
	remaining := maps.Clone(defaults)
	for _, field := range projection.Fields {
		answer, ok := remaining[field.ID]
		if !ok {
			continue
		}
		if !shared.ChoiceField(field) || field.Config.OptionSource != "" || field.Config.Mask {
			return false
		}
		switch answer.(type) {
		case string, []any:
		default:
			// Objek 'Lainnya' dapat berisi teks pribadi.
			return false
		}
		field.Condition = nil
		raw, err := shared.Compile([]shared.Field{field})
		if err != nil || shared.ValidateAnswers([]shared.Field{field}, raw, map[string]any{field.ID: answer}) != nil {
			return false
		}
		delete(remaining, field.ID)
	}
	return len(remaining) == 0
}

func validInvitation(raw string) bool {
	if len(raw) != 43 {
		return false
	}
	token, err := base64.RawURLEncoding.Strict().DecodeString(raw)
	return err == nil && len(token) == 32
}

func checkGrant(ctx context.Context, tx pgx.Tx, ticket intakeTicket, responseID string) error {
	var used string
	err := tx.QueryRow(ctx, `SELECT coalesce(response_id::text,'') FROM submission.participant_links
		WHERE form_id=$1 AND id=$2 AND version=$3 AND kind='TOKEN' AND revoked_at IS NULL AND expires_at>now()`,
		ticket.Form, ticket.Grant, ticket.Version).Scan(&used)
	if err == pgx.ErrNoRows {
		return refuse(403, "INVITATION_INVALID", "Undangan tidak tersedia atau sudah kedaluwarsa.")
	}
	if err != nil {
		return err
	}
	if used != responseID {
		return refuse(409, "INVITATION_USED", "Undangan ini sudah digunakan untuk mengirim jawaban.")
	}
	return nil
}

func checkParticipantGate(ctx context.Context, tx pgx.Tx, gate intakeGate, ticket intakeTicket, now time.Time, editing bool) error {
	if gate.Version != ticket.Version || gate.Hash != ticket.Hash {
		return refuse(409, "VERSION_CHANGED", "Versi formulir berubah. Buka kembali tautan peserta.")
	}
	if !slices.Contains([]string{"PUBLIC", "TOKEN"}, gate.Settings.Mode) ||
		(gate.Settings.Mode == "TOKEN") != (ticket.Grant != "") {
		return refuse(403, "ACCESS_MODE_UNAVAILABLE", "Akses formulir ini tidak tersedia.")
	}
	if editing {
		return gate.open(now)
	}
	if err := gate.open(now); err != nil {
		return err
	}
	if ticket.Grant != "" {
		if err := checkGrant(ctx, tx, ticket, ""); err != nil {
			return err
		}
	}
	if gate.Settings.Quota != nil && gate.Count >= *gate.Settings.Quota {
		return refuse(409, "QUOTA_FULL", "Kuota jawaban sudah terpenuhi.")
	}
	return nil
}
