package iam

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base32"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"net/mail"
	"net/url"
	"os"
	"strings"
	"time"

	"golang.org/x/crypto/argon2"
)

const sessionLifetime = 8 * time.Hour

type Credentials struct{ aead cipher.AEAD }

func ReadSecret(path string) (string, error) {
	value, err := os.ReadFile(path)
	if err != nil || strings.TrimSpace(string(value)) == "" {
		return "", errors.New("secret file missing or empty")
	}
	return strings.TrimSpace(string(value)), nil
}

func NewCredentials(path string) (Credentials, error) {
	value, err := ReadSecret(path)
	if err != nil {
		return Credentials{}, err
	}
	key, err := hex.DecodeString(value)
	if err != nil || len(key) != 32 {
		return Credentials{}, errors.New("MFA key must contain 32 bytes in hex")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return Credentials{}, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	return Credentials{aead}, err
}

func normalizedEmail(value string) (string, bool) {
	email := strings.ToLower(strings.TrimSpace(value))
	address, err := mail.ParseAddress(email)
	return email, len(email) <= 254 && err == nil && address.Address == email
}

func passwordHash(password string, salt []byte) []byte {
	return argon2.IDKey([]byte(password), salt, 2, 19456, 1, 32)
}

func (c Credentials) prepare(email, password, seed string) (salt, digest, encrypted []byte, err error) {
	if len(password) < 12 || len(password) > 256 {
		return nil, nil, nil, errors.New("password must be 12–256 bytes")
	}
	raw, decodeErr := base32.StdEncoding.WithPadding(base32.NoPadding).
		DecodeString(strings.ToUpper(strings.TrimSpace(seed)))
	if decodeErr != nil || len(raw) != 20 {
		return nil, nil, nil, errors.New("TOTP seed must be 20 bytes encoded in base32")
	}
	salt = make([]byte, 16)
	rand.Read(salt)
	return salt, passwordHash(password, salt), c.aead.Seal(nil, nil, raw, []byte(email)), nil
}

// TOTP memakai SHA-1 untuk interoperabilitas dengan aplikasi autentikator RFC 6238.
func totpCode(secret []byte, step int64) string {
	var counter [8]byte
	binary.BigEndian.PutUint64(counter[:], uint64(step))
	mac := hmac.New(sha1.New, secret)
	_, _ = mac.Write(counter[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 15
	number := (binary.BigEndian.Uint32(sum[offset:offset+4]) & 0x7fffffff) % 1000000
	return fmt.Sprintf("%06d", number)
}

func totpStep(secret []byte, code string, now time.Time) (int64, bool) {
	step := now.Unix() / 30
	for _, candidate := range []int64{step, step - 1} {
		if hmac.Equal([]byte(totpCode(secret, candidate)), []byte(code)) {
			return candidate, true
		}
	}
	return 0, false
}

// generateTOTPSecret menghasilkan seed TOTP acak 20-byte (RFC 6238) dalam base32 tanpa padding.
func generateTOTPSecret() (string, error) {
	raw := make([]byte, 20)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw), nil
}

func totpOTPAuthURI(email, secret string) string {
	const issuer = "Teman Dinamis"
	label := url.PathEscape(issuer + ":" + email)
	q := url.Values{}
	q.Set("secret", secret)
	q.Set("issuer", issuer)
	q.Set("algorithm", "SHA1")
	q.Set("digits", "6")
	q.Set("period", "30")
	return "otpauth://totp/" + label + "?" + q.Encode()
}
