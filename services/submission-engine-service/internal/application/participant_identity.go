package application

import (
	"context"
	"errors"
	"log"
	"net/mail"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	shared "teman-dinamis/contracts/form"
)

const (
	participantNameField  = "participant_name"
	participantEmailField = "participant_email"
	legacyIdentityDays    = 90
)

func validateIdentity(settings intakeSettings, input responseInput) error {
	if settings.CollectName {
		if input.Name == "" || utf8.RuneCountInString(input.Name) > 120 || strings.ContainsFunc(input.Name, unicode.IsControl) {
			return refuse(422, "INVALID_NAME", "Isi nama lengkap dengan 1 hingga 120 karakter.")
		}
	} else if input.Name != "" {
		return refuse(422, "INVALID_NAME", "Formulir ini tidak meminta nama.")
	}
	if settings.CollectEmail {
		address, err := mail.ParseAddress(input.Email)
		if err != nil || address.Address != input.Email || len(input.Email) > 254 || strings.ContainsAny(input.Email, "\r\n") {
			return refuse(422, "INVALID_EMAIL", "Masukkan alamat email yang valid.")
		}
	} else if input.Email != "" {
		return refuse(422, "INVALID_EMAIL", "Formulir ini tidak meminta email.")
	}
	return nil
}

func sealParticipantIdentity(ctx context.Context, tx pgx.Tx, kek *PDPCipher, entity, unit, form string, version int, responseID, name, email string) (map[string]any, error) {
	identity := map[string]any{}
	if name == "" && email == "" {
		return identity, nil
	}
	key, err := kek.ensureFormKey(ctx, tx, entity, unit, form)
	if err != nil {
		return nil, err
	}
	for _, identityField := range []struct{ id, pattern, value string }{
		{participantNameField, "PDP_PARTICIPANT_NAME", name},
		{participantEmailField, "PDP_EMAIL", email},
	} {
		if identityField.value == "" {
			continue
		}
		// Namespace identity separately from answer IDs to bind each value to this response.
		aad := FieldAAD(entity, unit, form, version, responseID, identityField.id, shared.PDPClassGeneral)
		sealed, err := SealFieldValue(key.DEK, key.KeyID, aad, shared.PDPClassGeneral, identityField.pattern, identityField.value)
		if err != nil {
			return nil, err
		}
		identity[identityField.id] = sealed
	}
	return identity, nil
}

func readParticipantIdentity(ctx context.Context, tx pgx.Tx, form, id string) (map[string]any, *string, error) {
	var identity map[string]any
	var legacyEmail *string
	err := tx.QueryRow(ctx, `SELECT
		CASE WHEN pii_expires_at IS NULL OR pii_expires_at>now() THEN participant_identity ELSE '{}'::jsonb END,
		CASE WHEN pii_expires_at IS NULL OR pii_expires_at>now() THEN participant_email END
		FROM submission.responses WHERE form_id=$1 AND id=$2`, form, id).Scan(&identity, &legacyEmail)
	return identity, legacyEmail, err
}

type legacyEmailCandidate struct {
	entity, unit, form, id string
	receivedAt             time.Time
}

// Backfill only replaces plaintext after the encrypted value and deadline are ready.
// Existing deadlines are preserved; unscheduled legacy rows receive a transition period.
func backfillLegacyEmails(ctx context.Context, pool *pgxpool.Pool, kek *PDPCipher) (int, error) {
	rows, err := pool.Query(ctx, `SELECT entity_id::text,coalesce(unit_id::text,''),form_id::text,response_id::text,received_at
		FROM submission.legacy_email_candidates()`)
	if err != nil {
		return 0, err
	}
	candidates, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (legacyEmailCandidate, error) {
		var candidate legacyEmailCandidate
		err := row.Scan(&candidate.entity, &candidate.unit, &candidate.form, &candidate.id, &candidate.receivedAt)
		return candidate, err
	})
	if err != nil {
		return 0, err
	}
	for _, row := range candidates {
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			if err := setIntakeScope(ctx, tx, row.entity, row.unit); err != nil {
				return err
			}
			// Match intake's lock order so the first DEK is created once per form.
			if err := lockIntake(ctx, tx, row.form); err != nil {
				return err
			}
			var email string
			var version int
			var identity map[string]any
			err := tx.QueryRow(ctx, `SELECT version,participant_email,participant_identity
				FROM submission.responses WHERE received_at=$1 AND id=$2 AND participant_email IS NOT NULL
				AND pii_purged_at IS NULL FOR UPDATE`, row.receivedAt, row.id).Scan(&version, &email, &identity)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			// Keep an already sealed email if a retried migration sees a mixed row.
			if _, exists := identity[participantEmailField]; !exists && email != "" {
				sealed, err := sealParticipantIdentity(ctx, tx, kek, row.entity, row.unit, row.form, version, row.id, "", email)
				if err != nil {
					return err
				}
				identity[participantEmailField] = sealed[participantEmailField]
			}
			_, err = tx.Exec(ctx, `UPDATE submission.responses SET participant_identity=$3,participant_email=NULL,
				pii_expires_at=coalesce(pii_expires_at,$4) WHERE received_at=$1 AND id=$2`,
				row.receivedAt, row.id, identity, time.Now().UTC().AddDate(0, 0, legacyIdentityDays))
			return err
		})
		if err != nil {
			return 0, err
		}
	}
	return len(candidates), nil
}

// RunLegacyEmailBackfill retries scoped, row-locked conversions without logging identity values.
func RunLegacyEmailBackfill(ctx context.Context, pool *pgxpool.Pool, kek *PDPCipher) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		work, cancel := context.WithTimeout(ctx, 30*time.Second)
		count, err := backfillLegacyEmails(work, pool, kek)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			log.Print("participant email backfill deferred; will retry")
		}
		if err == nil && count == 100 {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
