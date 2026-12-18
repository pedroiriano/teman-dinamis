package iam

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// ProfileCipher mengenkripsi dan mengindeks buta kolom profil sensitif (NIP & kontak)
// memakai kunci terpisah dari kunci MFA (IAM_PROFILE_KEY_FILE) dan AAD per-akun/kolom.
type ProfileCipher struct {
	aead     cipher.AEAD
	blindKey []byte
}

func deriveSubkey(master []byte, purpose string) []byte {
	mac := hmac.New(sha256.New, master)
	_, _ = mac.Write([]byte(purpose))
	return mac.Sum(nil)
}

func NewProfileCipherFromHex(hexKey string) (*ProfileCipher, error) {
	master, err := hex.DecodeString(strings.TrimSpace(hexKey))
	if err != nil || len(master) != 32 {
		return nil, errors.New("profile encryption key must contain 32 bytes in hex")
	}
	encKey := deriveSubkey(master, "teman-dinamis:iam-profile-enc:v1")
	blindKey := deriveSubkey(master, "teman-dinamis:iam-profile-blind:v1")
	block, err := aes.NewCipher(encKey)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &ProfileCipher{aead: aead, blindKey: blindKey}, nil
}

func NewProfileCipher(path string) (*ProfileCipher, error) {
	raw, err := ReadSecret(path)
	if err != nil {
		return nil, err
	}
	return NewProfileCipherFromHex(raw)
}

func profileAAD(accountID, column string) []byte {
	return []byte("iam-profile|" + accountID + "|" + column)
}

// Seal mengenkripsi nilai profil menjadi v1:<nonce_b64url>.<ct_b64url> dengan AAD terikat account_id|column.
func (c *ProfileCipher) Seal(accountID, column, plaintext string) (string, error) {
	trimmed := strings.TrimSpace(plaintext)
	if trimmed == "" {
		return "", nil
	}
	if c == nil || c.aead == nil {
		return "", errors.New("profile cipher is not initialized")
	}
	nonce := make([]byte, c.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	ct := c.aead.Seal(nil, nonce, []byte(trimmed), profileAAD(accountID, column))
	return "v1:" + base64.RawURLEncoding.EncodeToString(nonce) + "." + base64.RawURLEncoding.EncodeToString(ct), nil
}

// Open mendekripsi nilai profil terenkripsi dan menolak ciphertext yang dipindahkan antar-akun/kolom.
func (c *ProfileCipher) Open(accountID, column, encoded string) (string, error) {
	if strings.TrimSpace(encoded) == "" {
		return "", nil
	}
	if c == nil || c.aead == nil {
		return "", errors.New("profile cipher is not initialized")
	}
	if !strings.HasPrefix(encoded, "v1:") {
		return "", errors.New("unsupported ciphertext format")
	}
	parts := strings.SplitN(strings.TrimPrefix(encoded, "v1:"), ".", 2)
	if len(parts) != 2 {
		return "", errors.New("malformed ciphertext")
	}
	nonce, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || len(nonce) != c.aead.NonceSize() {
		return "", errors.New("invalid ciphertext nonce")
	}
	ct, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", errors.New("invalid ciphertext payload")
	}
	plain, err := c.aead.Open(nil, nonce, ct, profileAAD(accountID, column))
	if err != nil {
		return "", fmt.Errorf("profile decrypt failed: %w", err)
	}
	return string(plain), nil
}

// BlindHash menghasilkan HMAC-SHA256 deterministik untuk pencarian/pencocokan tepat tanpa menyimpan plaintext.
func (c *ProfileCipher) BlindHash(column, plaintext string) string {
	norm := strings.ToLower(strings.TrimSpace(plaintext))
	if norm == "" || c == nil || len(c.blindKey) == 0 {
		return ""
	}
	mac := hmac.New(sha256.New, c.blindKey)
	_, _ = mac.Write([]byte(column + "|" + norm))
	return hex.EncodeToString(mac.Sum(nil))
}

// BackfillPlaintextProfiles memindahkan nilai plaintext lama (employee_id/phone) ke kolom terenkripsi
// lalu membersihkan kolom plaintext secara atomik agar tidak ada PII terbuka tersisa di database.
func BackfillPlaintextProfiles(ctx context.Context, pool *pgxpool.Pool, pc *ProfileCipher) (int, error) {
	if pc == nil {
		return 0, nil
	}
	rows, err := pool.Query(ctx, `SELECT account_id::text, coalesce(employee_id,''), coalesce(phone,'')
		FROM iam.account_profiles
		WHERE employee_id <> '' OR phone <> ''`)
	if err != nil {
		return 0, err
	}
	type legacyRow struct {
		accountID string
		empID     string
		phone     string
	}
	var todo []legacyRow
	for rows.Next() {
		var r legacyRow
		if err := rows.Scan(&r.accountID, &r.empID, &r.phone); err != nil {
			rows.Close()
			return 0, err
		}
		todo = append(todo, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	migrated := 0
	for _, r := range todo {
		empEnc, err := pc.Seal(r.accountID, "employee_id", r.empID)
		if err != nil {
			return migrated, err
		}
		phoneEnc, err := pc.Seal(r.accountID, "phone", r.phone)
		if err != nil {
			return migrated, err
		}
		_, err = pool.Exec(ctx, `UPDATE iam.account_profiles
			SET employee_id_enc = CASE WHEN $2 <> '' THEN $2 ELSE employee_id_enc END,
			    employee_id_masked = CASE WHEN $3 <> '' THEN $3 ELSE employee_id_masked END,
			    employee_id_blind = CASE WHEN $4 <> '' THEN $4 ELSE employee_id_blind END,
			    phone_enc = CASE WHEN $5 <> '' THEN $5 ELSE phone_enc END,
			    phone_masked = CASE WHEN $6 <> '' THEN $6 ELSE phone_masked END,
			    phone_blind = CASE WHEN $7 <> '' THEN $7 ELSE phone_blind END,
			    employee_id = '',
			    phone = '',
			    updated_at = now()
			WHERE account_id = $1`,
			r.accountID,
			empEnc, maskEmployeeID(r.empID), pc.BlindHash("employee_id", r.empID),
			phoneEnc, maskPhone(r.phone), pc.BlindHash("phone", r.phone),
		)
		if err != nil {
			return migrated, err
		}
		migrated++
	}
	return migrated, nil
}


// RewrapProfileField memutar kunci enkripsi profil akun dari kunci lama ke kunci baru
// sambil mempertahankan AAD account_id|column.
func RewrapProfileField(oldCipher, newCipher *ProfileCipher, accountID, column, encoded string) (string, string, error) {
	if strings.TrimSpace(encoded) == "" {
		return "", "", nil
	}
	plain, err := oldCipher.Open(accountID, column, encoded)
	if err != nil {
		return "", "", err
	}
	nextEnc, err := newCipher.Seal(accountID, column, plain)
	if err != nil {
		return "", "", err
	}
	return nextEnc, newCipher.BlindHash(column, plain), nil
}
