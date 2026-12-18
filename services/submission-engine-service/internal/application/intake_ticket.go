package application

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

type intakeTicket struct {
	Form    string    `json:"form"`
	Entity  string    `json:"entity"`
	Unit    string    `json:"unit"`
	Version int       `json:"version"`
	Hash    string    `json:"hash"`
	ID      string    `json:"id"`
	Grant   string    `json:"grant,omitempty"`
	Expires time.Time `json:"expires"`
}

// Tiket terenkripsi mengikat sesi isian ke snapshot tanpa membocorkan tenant
// atau unit internal. Kunci ini berbeda dari identitas aktivasi antarlayanan.
func purposeCipher(key []byte, purpose string) cipher.AEAD {
	digest := sha256.Sum256(append([]byte(purpose+":"), key...))
	block, _ := aes.NewCipher(digest[:])
	gcm, _ := cipher.NewGCM(block)
	return gcm
}

func sealTicket(key []byte, ticket intakeTicket) (string, error) {
	return sealCapability(key, "td.intake.v1", ticket)
}
func sealCapability(key []byte, purpose string, value any) (string, error) {
	gcm := purposeCipher(key, purpose)
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(gcm.Seal(nonce, nonce, raw, []byte(purpose))), nil
}

func openTicket(key []byte, raw string) (intakeTicket, error) {
	var ticket intakeTicket
	err := openCapability(key, "td.intake.v1", raw, &ticket)
	return ticket, err
}
func openCapability(key []byte, purpose, raw string, target any) error {
	data, err := base64.RawURLEncoding.DecodeString(raw)
	gcm := purposeCipher(key, purpose)
	if err != nil || len(data) < gcm.NonceSize()+gcm.Overhead() {
		return errors.New("tiket tidak valid")
	}
	payload, err := gcm.Open(nil, data[:gcm.NonceSize()], data[gcm.NonceSize():], []byte(purpose))
	if err != nil {
		return err
	}
	return json.Unmarshal(payload, target)
}

type resultCapability struct {
	Form       string    `json:"form"`
	Entity     string    `json:"entity"`
	Unit       string    `json:"unit"`
	ResponseID string    `json:"response"`
	Grant      string    `json:"grant,omitempty"`
	Expires    time.Time `json:"expires"`
}

func fingerprint(value []byte) string { sum := sha256.Sum256(value); return hex.EncodeToString(sum[:]) }
func randomID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic("secure random unavailable")
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}
