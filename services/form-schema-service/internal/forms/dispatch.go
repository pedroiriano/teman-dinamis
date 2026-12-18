package forms

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Acknowledgement struct {
	Protocol    string `json:"protocol"`
	CommandID   string `json:"command_id"`
	FormID      string `json:"form_id"`
	EntityID    string `json:"entity_id"`
	UnitID      string `json:"unit_id"`
	Sequence    int64  `json:"sequence"`
	Version     int    `json:"version"`
	VersionHash string `json:"version_hash"`
	Status      string `json:"status"`
	Result      string `json:"result"`
	Signature   string `json:"signature"`
}

func ackSignature(ack Acknowledgement, key []byte) string {
	message := strings.Join([]string{ack.Protocol, ack.CommandID, ack.FormID, ack.EntityID, ack.UnitID,
		strconv.FormatInt(ack.Sequence, 10), strconv.Itoa(ack.Version), ack.VersionHash, ack.Status, ack.Result}, "\n")
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(message))
	return hex.EncodeToString(mac.Sum(nil))
}

func validateAck(command Command, ack Acknowledgement, key []byte) error {
	expected := ackSignature(ack, key)
	signature, err := hex.DecodeString(ack.Signature)
	if err != nil {
		return errors.New("BAD_SIGNATURE")
	}
	wanted, _ := hex.DecodeString(expected)
	if !hmac.Equal(signature, wanted) {
		return errors.New("BAD_SIGNATURE")
	}
	if ack.Protocol != command.Protocol || ack.CommandID != command.ID || ack.FormID != command.FormID ||
		ack.EntityID != command.EntityID || ack.UnitID != command.UnitID || ack.Sequence != command.Sequence ||
		ack.Version != command.Version || ack.VersionHash != command.VersionHash || ack.Status != command.Status {
		return errors.New("MISMATCHED_ACK")
	}
	if ack.Result != "APPLIED" {
		return errors.New("REJECTED")
	}
	return nil
}

type claimedCommand struct {
	ID       string  `json:"id"`
	EntityID string  `json:"entity_id"`
	UnitID   string  `json:"unit_id"`
	OwnerID  string  `json:"owner_id"`
	Lease    string  `json:"lease"`
	Envelope Command `json:"envelope"`
}

// DispatchOne menjalankan harness produsen F2.3 untuk SATU entitas sintetis.
// Jalur gRPC aktual menggunakan PublishOne. Harness HTTP ini memverifikasi
// lease, retry, signature dan penerapan ACK dengan consumer sintetis terisolasi.
func DispatchOne(ctx context.Context, pool *pgxpool.Pool, endpoint string, key []byte, entity string) error {
	u, err := url.Parse(endpoint)
	if err != nil || u.User != nil || u.Fragment != "" || u.Scheme != "http" ||
		(u.Hostname() != "127.0.0.1" && u.Hostname() != "localhost" && u.Hostname() != "host.docker.internal") ||
		!validID(entity) || len(key) < 32 {
		return errors.New("invalid scoped test-consumer configuration")
	}
	var raw json.RawMessage
	if err = pool.QueryRow(ctx, "SELECT form_schema.claim_command($1)", entity).Scan(&raw); err != nil {
		return err
	}
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var claim claimedCommand
	if err = json.Unmarshal(raw, &claim); err != nil {
		return err
	}
	payload, err := json.Marshal(claim.Envelope)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	mac := hmac.New(sha256.New, key)
	mac.Write(payload)
	request.Header.Set("X-TD-Signature", hex.EncodeToString(mac.Sum(nil)))
	request.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	response, deliveryErr := client.Do(request)
	var ack Acknowledgement
	failure := ""
	if deliveryErr != nil {
		failure = "UNAVAILABLE"
	} else {
		decoder := json.NewDecoder(io.LimitReader(response.Body, 8192))
		decoder.DisallowUnknownFields()
		if response.StatusCode != 200 || decoder.Decode(&ack) != nil || decoder.Decode(new(any)) != io.EOF {
			failure = "INVALID_RESPONSE"
		}
		response.Body.Close()
		if failure == "" {
			if err := validateAck(claim.Envelope, ack, key); err != nil {
				failure = err.Error()
			}
		}
	}
	return completeDelivery(ctx, pool, claim, failure)
}

func completeDelivery(ctx context.Context, pool *pgxpool.Pool, claim claimedCommand, failure string) error {
	app := server{pool: pool}
	// Lingkup berasal dari item antrean yang telah diotorisasi saat dibuat,
	// bukan masukan consumer. Kepemilikan draf tidak dapat diubah runtime.
	scope := requestScope{entity: claim.EntityID, unit: claim.UnitID, user: principal{ActorID: claim.OwnerID}}
	return app.scoped(ctx, scope, func(tx pgx.Tx) error {
		var id string
		if err := tx.QueryRow(ctx, "SELECT id::text FROM form_schema.drafts WHERE id=$1 FOR UPDATE", claim.Envelope.FormID).Scan(&id); err != nil {
			return err
		}
		current, err := readWorkflow(ctx, tx, id, true)
		if err != nil {
			return err
		}
		var status string
		var lease *string
		var leaseUntil *time.Time
		var ownerAuthorized bool
		if err = tx.QueryRow(ctx, "SELECT status,lease::text,lease_until,owner_authorized FROM form_schema.commands WHERE id=$1 FOR UPDATE",
			claim.ID).Scan(&status, &lease, &leaseUntil, &ownerAuthorized); err != nil {
			return err
		}
		if !ownerAuthorized || status != "PENDING" || lease == nil || *lease != claim.Lease || leaseUntil == nil || !leaseUntil.After(time.Now()) {
			return nil
		}
		// ACK terlambat tidak boleh menghidupkan command yang telah didahului tutup/arsip.
		version := 0
		if current.DesiredVersion != nil {
			version = *current.DesiredVersion
		}
		if current.Sequence != claim.Envelope.Sequence || current.DesiredStatus != claim.Envelope.Status || version != claim.Envelope.Version {
			_, err = tx.Exec(ctx, "UPDATE form_schema.commands SET status='SUPERSEDED',lease=NULL,lease_until=NULL WHERE id=$1", claim.ID)
			return err
		}
		if failure != "" {
			_, err = tx.Exec(ctx, `UPDATE form_schema.commands SET last_error=$2,lease=NULL,lease_until=NULL,
    next_attempt=now()+make_interval(secs=>least(60,power(2,least(attempts,6))::integer))
    WHERE id=$1`, claim.ID, failure)
			return err
		}
		// Versi/status efektif HANYA bergerak bersama ACK sah untuk urutan terkini.
		if _, err = tx.Exec(ctx, `UPDATE form_schema.workflows SET effective_status=$2,effective_version=$3,
   acked_sequence=$4,revision=revision+1,updated_at=now() WHERE draft_id=$1`,
			id, claim.Envelope.Status, nullableVersion(claim.Envelope.Version), claim.Envelope.Sequence); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE form_schema.commands SET status='ACKED',last_error='',lease=NULL,lease_until=NULL,acknowledged_at=now() WHERE id=$1", claim.ID)
		return err
	})
}

func nullableVersion(version int) any {
	if version == 0 {
		return nil
	}
	return version
}
