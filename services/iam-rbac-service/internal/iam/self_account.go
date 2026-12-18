package iam

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	"net/http"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
)

type selfAccountProfile struct {
	Email       string `json:"email"`
	FullName    string `json:"full_name"`
	JobTitle    string `json:"job_title"`
	PhoneMasked string `json:"phone_masked"`
}

var contactPhonePattern = regexp.MustCompile(`^\+?[0-9][0-9 ().-]*$`)

func (s *server) selfProfile(w http.ResponseWriter, r *http.Request, user actor) {
	w.Header().Set("X-Robots-Tag", "noindex")
	profile := selfAccountProfile{Email: user.email}
	err := s.pool.QueryRow(r.Context(), `SELECT full_name,job_title,phone_masked FROM iam.account_profiles WHERE account_id=$1`, user.id).
		Scan(&profile.FullName, &profile.JobTitle, &profile.PhoneMasked)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		unavailable(w, "read self profile")
		return
	}
	respond(w, http.StatusOK, profile)
}

func (s *server) updateSelfProfile(w http.ResponseWriter, r *http.Request, user actor) {
	var input struct {
		FullName *string `json:"full_name"`
		Phone    *string `json:"phone"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		handleRBACError(w, "decode self profile", err)
		return
	}
	if input.FullName == nil && input.Phone == nil {
		fail(w, http.StatusBadRequest, "Isi nama atau nomor kontak yang ingin diubah.")
		return
	}
	value := func(field *string) string {
		if field == nil {
			return ""
		}
		return *field
	}
	fullName, phone := value(input.FullName), value(input.Phone)
	var employeeID, jobTitle, notes string
	if err := validateProfileFields(&fullName, &employeeID, &jobTitle, &phone, &notes); err != nil {
		handleRBACError(w, "validate self profile", err)
		return
	}
	var phoneCipher, phoneMask, phoneBlind string
	if phone != "" {
		if !contactPhonePattern.MatchString(phone) {
			fail(w, http.StatusBadRequest, "Gunakan angka, spasi, tanda kurung, titik, atau setrip pada nomor kontak. Tanda + hanya di awal.")
			return
		}
		var err error
		phoneCipher, err = s.profileCipher.Seal(user.id, "phone", phone)
		if err != nil {
			unavailable(w, "encrypt own phone")
			return
		}
		phoneMask, phoneBlind = maskPhone(phone), s.profileCipher.BlindHash("phone", phone)
	}
	profile := selfAccountProfile{Email: user.email}
	ctx := r.Context()
	err := s.scoped(ctx, user, "", func(tx pgx.Tx) error {
		// Actor comes from the session. Update only the supplied personal fields;
		// a missing phone must preserve the existing ciphertext and blind index.
		err := tx.QueryRow(ctx, `INSERT INTO iam.account_profiles (account_id,full_name,phone_enc,phone_masked,phone_blind)
			VALUES ($1,$2,$3,$4,$5) ON CONFLICT (account_id) DO UPDATE SET
			full_name=CASE WHEN $6 THEN EXCLUDED.full_name ELSE account_profiles.full_name END,
			phone=CASE WHEN $7 THEN '' ELSE account_profiles.phone END,
			phone_enc=CASE WHEN $7 THEN EXCLUDED.phone_enc ELSE account_profiles.phone_enc END,
			phone_masked=CASE WHEN $7 THEN EXCLUDED.phone_masked ELSE account_profiles.phone_masked END,
			phone_blind=CASE WHEN $7 THEN EXCLUDED.phone_blind ELSE account_profiles.phone_blind END, updated_at=now()
			RETURNING full_name,job_title,phone_masked`, user.id, fullName, phoneCipher, phoneMask, phoneBlind,
			input.FullName != nil, input.Phone != nil).Scan(&profile.FullName, &profile.JobTitle, &profile.PhoneMasked)
		if err != nil {
			return err
		}
		return recordSelfAccountEvent(ctx, tx, user.id, "PROFILE_UPDATE")
	})
	if err != nil {
		handleRBACError(w, "write self profile", err)
		return
	}
	respond(w, http.StatusOK, profile)
}

func (s *server) changeSelfPassword(w http.ResponseWriter, r *http.Request, user actor) {
	var input struct {
		Current string `json:"current_password"`
		New     string `json:"new_password"`
		Code    string `json:"code"`
	}
	if err := decodeJSON(w, r, &input); err != nil {
		handleRBACError(w, "decode self password", err)
		return
	}
	if len(input.Current) == 0 || len(input.Current) > 256 || len(input.New) < 12 || len(input.New) > 256 || input.Current == input.New || !otpPattern.MatchString(input.Code) {
		fail(w, http.StatusBadRequest, "Isi kata sandi saat ini, kata sandi baru yang berbeda (12–256 karakter), dan kode autentikator 6 digit.")
		return
	}
	now := time.Now()
	if !s.attempts.allow("password:"+user.id, now) {
		w.Header().Set("Retry-After", "300")
		fail(w, http.StatusTooManyRequests, "Terlalu banyak percobaan. Coba lagi dalam lima menit.")
		return
	}
	ctx := r.Context()
	currentToken, _ := requestToken(r)
	err := s.scoped(ctx, user, "", func(tx pgx.Tx) error {
		var salt, digest, encrypted []byte
		var lastStep int64
		err := tx.QueryRow(ctx, `SELECT password_salt,password_hash,totp_encrypted,last_totp_step FROM iam.accounts
			WHERE id=$1 AND enabled AND EXISTS (SELECT 1 FROM iam.sessions WHERE account_id=$1 AND token_hash=$2 AND expires_at>now()) FOR UPDATE`,
			user.id, currentToken[:]).Scan(&salt, &digest, &encrypted, &lastStep)
		if errors.Is(err, pgx.ErrNoRows) {
			return errDenied
		}
		if err != nil {
			return err
		}
		if subtle.ConstantTimeCompare(passwordHash(input.Current, salt), digest) != 1 {
			return errDenied
		}
		secret, err := s.credentials.aead.Open(nil, nil, encrypted, []byte(user.email))
		if err != nil {
			return err
		}
		step, valid := totpStep(secret, input.Code, now)
		if !valid || step <= lastStep {
			return errDenied
		}
		newSalt := make([]byte, 16)
		rand.Read(newSalt)
		// Password, consumed TOTP step, audit and revocation commit together.
		if _, err := tx.Exec(ctx, `UPDATE iam.accounts SET password_salt=$2,password_hash=$3,last_totp_step=$4 WHERE id=$1`,
			user.id, newSalt, passwordHash(input.New, newSalt), step); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM iam.sessions WHERE account_id=$1 AND token_hash<>$2`, user.id, currentToken[:]); err != nil {
			return err
		}
		return recordSelfAccountEvent(ctx, tx, user.id, "PASSWORD_CHANGE")
	})
	if errors.Is(err, errDenied) {
		fail(w, http.StatusForbidden, "Kata sandi atau kode autentikator tidak valid. Jika kode baru saja dipakai, tunggu kode berikutnya.")
		return
	}
	if err != nil {
		unavailable(w, "change self password")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func recordSelfAccountEvent(ctx context.Context, tx pgx.Tx, accountID, action string) error {
	_, err := tx.Exec(ctx, `INSERT INTO iam.self_account_events (account_id,action) VALUES ($1,$2)`, accountID, action)
	return err
}
