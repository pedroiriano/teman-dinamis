package application

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	shared "teman-dinamis/contracts/form"
)

// PDPCipher membungkus DEK & Blind Index Key per form memakai KEK dari SUBMISSION_PDP_KEK_FILE.
type PDPCipher struct {
	kek cipher.AEAD
}

func NewPDPCipherFromHex(hexKey string) (*PDPCipher, error) {
	raw, err := hex.DecodeString(strings.TrimSpace(hexKey))
	if err != nil || len(raw) != 32 {
		return nil, errors.New("PDP KEK must contain 32 bytes in hex")
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &PDPCipher{kek: aead}, nil
}

type formKeyMaterial struct {
	KeyID    string
	DEK      []byte
	BlindKey []byte
}

func (c *PDPCipher) wrapKey(aad string, key []byte) (string, error) {
	nonce := make([]byte, c.kek.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	ct := c.kek.Seal(nil, nonce, key, []byte(aad))
	return "v1:" + base64.RawURLEncoding.EncodeToString(nonce) + "." + base64.RawURLEncoding.EncodeToString(ct), nil
}

func (c *PDPCipher) unwrapKey(aad, encoded string) ([]byte, error) {
	if !strings.HasPrefix(encoded, "v1:") {
		return nil, errors.New("unsupported wrapped key")
	}
	parts := strings.SplitN(strings.TrimPrefix(encoded, "v1:"), ".", 2)
	if len(parts) != 2 {
		return nil, errors.New("malformed wrapped key")
	}
	nonce, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || len(nonce) != c.kek.NonceSize() {
		return nil, errors.New("invalid key nonce")
	}
	ct, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("invalid wrapped key bytes")
	}
	return c.kek.Open(nil, nonce, ct, []byte(aad))
}

func (c *PDPCipher) ensureFormKey(ctx context.Context, tx pgx.Tx, entityID, unitID, formID string) (formKeyMaterial, error) {
	if c == nil || c.kek == nil {
		return formKeyMaterial{}, errors.New("PDP KEK is not configured")
	}
	var keyID, wrappedDEK, wrappedBlind string
	err := tx.QueryRow(ctx, `SELECT key_id, wrapped_dek, wrapped_blind_key
		FROM submission.form_keys WHERE form_id=$1 ORDER BY key_epoch DESC LIMIT 1`, formID).
		Scan(&keyID, &wrappedDEK, &wrappedBlind)
	if err == nil {
		dek, err := c.unwrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID, wrappedDEK)
		if err != nil {
			return formKeyMaterial{}, err
		}
		blind, err := c.unwrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID, wrappedBlind)
		if err != nil {
			return formKeyMaterial{}, err
		}
		return formKeyMaterial{KeyID: keyID, DEK: dek, BlindKey: blind}, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return formKeyMaterial{}, err
	}
	dek := make([]byte, 32)
	blind := make([]byte, 32)
	if _, err := rand.Read(dek); err != nil {
		return formKeyMaterial{}, err
	}
	if _, err := rand.Read(blind); err != nil {
		return formKeyMaterial{}, err
	}
	keyID = "dek-" + time.Now().UTC().Format("200601") + "-" + randomID()
	wDEK, err := c.wrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID, dek)
	if err != nil {
		return formKeyMaterial{}, err
	}
	wBlind, err := c.wrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID, blind)
	if err != nil {
		return formKeyMaterial{}, err
	}
	_, err = tx.Exec(ctx, `INSERT INTO submission.form_keys(entity_id, unit_id, form_id, key_epoch, key_id, wrapped_dek, wrapped_blind_key)
		VALUES($1, $2, $3, 1, $4, $5, $6)`,
		entityID, nullable(unitID), formID, keyID, wDEK, wBlind)
	if err != nil {
		return formKeyMaterial{}, err
	}
	return formKeyMaterial{KeyID: keyID, DEK: dek, BlindKey: blind}, nil
}

func (c *PDPCipher) loadFormKeyByID(ctx context.Context, tx pgx.Tx, entityID, formID, keyID string) (formKeyMaterial, error) {
	if c == nil || c.kek == nil {
		return formKeyMaterial{}, errors.New("PDP KEK is not configured")
	}
	var wrappedDEK, wrappedBlind string
	err := tx.QueryRow(ctx, `SELECT wrapped_dek, wrapped_blind_key FROM submission.form_keys WHERE form_id=$1 AND key_id=$2`,
		formID, keyID).Scan(&wrappedDEK, &wrappedBlind)
	if err != nil {
		return formKeyMaterial{}, err
	}
	dek, err := c.unwrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID, wrappedDEK)
	if err != nil {
		return formKeyMaterial{}, err
	}
	blind, err := c.unwrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID, wrappedBlind)
	if err != nil {
		return formKeyMaterial{}, err
	}
	return formKeyMaterial{KeyID: keyID, DEK: dek, BlindKey: blind}, nil
}

// FieldAAD membangun AAD kontekstual sesuai Kontrak PDP §4.1 agar ciphertext tidak dapat dipindah
// antar-tenant, antar-unit, antar-formulir, antar-versi, antar-respons, maupun antar-field.
func FieldAAD(entityID, unitID, formID string, version int, submissionID, fieldID, piiClass string) []byte {
	return []byte(fmt.Sprintf("%s|%s|%s|%d|%s|%s|%s", entityID, unitID, formID, version, submissionID, fieldID, piiClass))
}

func SealFieldValue(dek []byte, keyID string, aad []byte, piiClass, pattern string, value any) (map[string]any, error) {
	block, err := aes.NewCipher(dek)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	plainJSON, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	ct := aead.Seal(nil, nonce, plainJSON, aad)
	return map[string]any{
		"enc_v":          1,
		"alg":            "AES-256-GCM",
		"key_id":         keyID,
		"pii_class":      piiClass,
		"pattern":        pattern,
		"nonce":          base64.RawURLEncoding.EncodeToString(nonce),
		"ct":             base64.RawURLEncoding.EncodeToString(ct),
		"masked_preview": MaskPDPValue(pattern, piiClass, value),
	}, nil
}

func OpenFieldValue(dek []byte, aad []byte, enc map[string]any) (any, error) {
	nonceStr, _ := enc["nonce"].(string)
	ctStr, _ := enc["ct"].(string)
	if nonceStr == "" || ctStr == "" {
		return nil, errors.New("malformed encrypted field")
	}
	block, err := aes.NewCipher(dek)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce, err := base64.RawURLEncoding.DecodeString(nonceStr)
	if err != nil || len(nonce) != aead.NonceSize() {
		return nil, errors.New("invalid encrypted field nonce")
	}
	ct, err := base64.RawURLEncoding.DecodeString(ctStr)
	if err != nil {
		return nil, errors.New("invalid encrypted field payload")
	}
	plainJSON, err := aead.Open(nil, nonce, ct, aad)
	if err != nil {
		return nil, fmt.Errorf("field decrypt failed: %w", err)
	}
	var decoded any
	if err := json.Unmarshal(plainJSON, &decoded); err != nil {
		return nil, err
	}
	return decoded, nil
}

func BlindIndexHash(blindKey []byte, formID, fieldID string, value any) string {
	raw, err := json.Marshal(value)
	if err != nil {
		return ""
	}
	norm := strings.ToLower(strings.TrimSpace(string(raw)))
	if s, ok := value.(string); ok {
		norm = strings.ToLower(strings.TrimSpace(s))
	}
	if norm == "" {
		return ""
	}
	mac := hmac.New(sha256.New, blindKey)
	_, _ = mac.Write([]byte(formID + "|" + fieldID + "|" + norm))
	return hex.EncodeToString(mac.Sum(nil))
}

// MaskPDPValue menghasilkan pratinjau tersamar deterministik sesuai Kontrak PDP §4.3.
func MaskPDPValue(pattern, piiClass string, value any) string {
	if piiClass == shared.PDPClassSpecific {
		return "[TERENKRIPSI · PDP SPESIFIK]"
	}
	switch pattern {
	case "PDP_NIK", "PDP_KK":
		s := strings.TrimSpace(fmt.Sprint(value))
		if len(s) >= 12 {
			return s[:4] + "********" + s[len(s)-4:]
		}
		return "[TERENKRIPSI · PDP]"
	case "PDP_NIP":
		s := strings.TrimSpace(fmt.Sprint(value))
		if len(s) >= 14 {
			return s[:4] + "**********" + s[len(s)-4:]
		}
		return "[TERENKRIPSI · PDP]"
	case "PDP_PHONE":
		s := strings.TrimSpace(fmt.Sprint(value))
		if len(s) >= 8 {
			return s[:4] + "****" + s[len(s)-4:]
		}
		return "****"
	case "PDP_EMAIL":
		s := strings.TrimSpace(fmt.Sprint(value))
		if at := strings.Index(s, "@"); at > 0 && at < len(s)-1 {
			return s[:1] + "***@" + s[at+1:]
		}
		return "[TERENKRIPSI · PDP]"
	case "PDP_GEO_EXACT":
		if m, ok := value.(map[string]any); ok {
			lat, ok1 := asFloat(m["lat"])
			lng, ok2 := asFloat(m["lng"])
			if ok1 && ok2 {
				return fmt.Sprintf("%.2f, %.2f (disamarkan ~1 km)", math.Round(lat*100)/100, math.Round(lng*100)/100)
			}
		}
		return "[KOORDINAT TERENKRIPSI]"
	default:
		return "[TERENKRIPSI · PDP]"
	}
}

func asFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	case int:
		return float64(n), true
	default:
		return 0, false
	}
}

// Pola runtime DLP RE2-safe untuk menangkap NIK 16-digit (kode provinsi 11–99) & NIP 18-digit (19xx/20xx)
// yang tidak sengaja diketik responden pada kolom teks bebas berklasifikasi NONE.
var (
	dlpNIKRegex = regexp.MustCompile(`\b[1-9][0-9]{5}(?:0[1-9]|[12][0-9]|3[01]|4[1-9]|[56][0-9]|7[01])(?:0[1-9]|1[0-2])[0-9]{6}\b`)
	dlpNIPRegex = regexp.MustCompile(`\b(?:19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])(?:19|20)[0-9]{2}(?:0[1-9]|1[0-2])[12][0-9]{3}\b`)
)

func DetectRuntimeDLP(value any) (string, bool) {
	text, ok := value.(string)
	if !ok || len(text) < 16 {
		return "", false
	}
	if dlpNIPRegex.MatchString(text) {
		return "PDP_NIP", true
	}
	if dlpNIKRegex.MatchString(text) {
		return "PDP_NIK", true
	}
	return "", false
}

func isEncryptedFieldMap(v any) (map[string]any, bool) {
	m, ok := v.(map[string]any)
	if !ok {
		return nil, false
	}
	_, hasV := m["enc_v"]
	_, hasCT := m["ct"]
	return m, hasV && hasCT
}

func isPurgedFieldMap(v any) bool {
	m, ok := v.(map[string]any)
	if !ok {
		return false
	}
	purged, _ := m["purged"].(bool)
	return purged
}

// MaskStoredAnswers mengonversi field terenkripsi menjadi pratinjau tersamar tanpa dekripsi
// untuk tampilan default READ/LIST/Export tersamar.
func MaskStoredAnswers(answers map[string]any) (masked map[string]any, hasEncrypted bool, hasPurged bool) {
	masked = make(map[string]any, len(answers))
	for k, v := range answers {
		if enc, ok := isEncryptedFieldMap(v); ok {
			hasEncrypted = true
			preview, _ := enc["masked_preview"].(string)
			if preview == "" {
				preview = "[TERENKRIPSI · PDP]"
			}
			masked[k] = preview
			continue
		}
		if isPurgedFieldMap(v) {
			hasPurged = true
			masked[k] = "[DATA PDP TELAH DIHAPUS · RETENSI]"
			continue
		}
		masked[k] = v
	}
	return masked, hasEncrypted, hasPurged
}

func (c *PDPCipher) loadFormKeysMap(ctx context.Context, tx pgx.Tx, entityID, formID string) (map[string]formKeyMaterial, error) {
	keys := map[string]formKeyMaterial{}
	if c == nil || c.kek == nil {
		return keys, nil
	}
	rows, err := tx.Query(ctx, `SELECT key_id, wrapped_dek, wrapped_blind_key FROM submission.form_keys WHERE form_id=$1`, formID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var keyID, wrappedDEK, wrappedBlind string
		if err := rows.Scan(&keyID, &wrappedDEK, &wrappedBlind); err != nil {
			return nil, err
		}
		dek, err := c.unwrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID, wrappedDEK)
		if err != nil {
			return nil, err
		}
		blind, err := c.unwrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID, wrappedBlind)
		if err != nil {
			return nil, err
		}
		keys[keyID] = formKeyMaterial{KeyID: keyID, DEK: dek, BlindKey: blind}
	}
	return keys, rows.Err()
}

func decryptAnswersWithKeys(keyCache map[string]formKeyMaterial, entityID, unitID, formID string, version int, responseID string, stored map[string]any) (map[string]any, []string, error) {
	out := make(map[string]any, len(stored))
	var decryptedFields []string
	for fieldID, v := range stored {
		if isPurgedFieldMap(v) {
			out[fieldID] = "[DATA PDP TELAH DIHAPUS · RETENSI]"
			continue
		}
		enc, ok := isEncryptedFieldMap(v)
		if !ok {
			out[fieldID] = v
			continue
		}
		keyID, _ := enc["key_id"].(string)
		piiClass, _ := enc["pii_class"].(string)
		km, ok := keyCache[keyID]
		if !ok {
			return nil, nil, errors.New("form encryption key not found")
		}
		aad := FieldAAD(entityID, unitID, formID, version, responseID, fieldID, piiClass)
		plain, err := OpenFieldValue(km.DEK, aad, enc)
		if err != nil {
			return nil, nil, err
		}
		out[fieldID] = plain
		decryptedFields = append(decryptedFields, fieldID)
	}
	return out, decryptedFields, nil
}

// DecryptStoredAnswers mendekripsi seluruh field terenkripsi milik satu respons dengan verifikasi AAD penuh.
func DecryptStoredAnswers(ctx context.Context, tx pgx.Tx, kek *PDPCipher, entityID, unitID, formID string, version int, responseID string, stored map[string]any) (map[string]any, []string, error) {
	keys, err := kek.loadFormKeysMap(ctx, tx, entityID, formID)
	if err != nil {
		return nil, nil, err
	}
	return decryptAnswersWithKeys(keys, entityID, unitID, formID, version, responseID, stored)
}

// ProtectAnswers menerapkan unique_numbering atomik, enkripsi per-field (AES-256-GCM + AAD),
// runtime DLP pada teks bebas, dan Blind Index keunikan pada transaksi penerimaan yang sama.
func ProtectAnswers(ctx context.Context, tx pgx.Tx, kek *PDPCipher, ticket intakeTicket, gate intakeGate, submissionID string, rawAnswers map[string]any) (stored map[string]any, dlpFlagged bool, hasPDP bool, err error) {
	stored = make(map[string]any, len(rawAnswers)+2)
	for k, v := range rawAnswers {
		stored[k] = v
	}
	assessment := shared.EvaluatePDP(gate.Projection.Fields, nil, nil, "")
	findingsByField := map[string]shared.PDPFinding{}
	for _, f := range assessment.Findings {
		findingsByField[f.FieldID] = f
	}

	var km *formKeyMaterial
	ensureKey := func() (formKeyMaterial, error) {
		if km != nil {
			return *km, nil
		}
		loaded, err := kek.ensureFormKey(ctx, tx, ticket.Entity, ticket.Unit, ticket.Form)
		if err != nil {
			return formKeyMaterial{}, err
		}
		km = &loaded
		return loaded, nil
	}

	for _, field := range gate.Projection.Fields {
		// 1. Pembangkitan nomor urut atomik non-PII untuk blok unique_numbering.
		if field.Type == "unique_numbering" {
			var seq int64
			err := tx.QueryRow(ctx, `INSERT INTO submission.field_sequences(form_id, field_id, entity_id, unit_id, last_value)
				VALUES($1, $2, $3, $4, 1)
				ON CONFLICT (form_id, field_id) DO UPDATE SET last_value = submission.field_sequences.last_value + 1
				RETURNING last_value`,
				ticket.Form, field.ID, ticket.Entity, nullable(ticket.Unit)).Scan(&seq)
			if err != nil {
				return nil, false, false, err
			}
			prefix := field.Config.Prefix
			if prefix == "" {
				prefix = "REG"
			}
			padding := field.Config.Padding
			if padding < 3 || padding > 8 {
				padding = 5
			}
			stored[field.ID] = fmt.Sprintf("%s-%0*d", prefix, padding, seq)
			continue
		}

		val, exists := rawAnswers[field.ID]
		if !exists || val == nil {
			continue
		}
		// Aset berkas/signature/audio disimpan pada attachment_assets; hanya tandai hasPDP bila termasuk PDP.
		if field.Type == "file_attachment" || field.Type == "signature" || field.Type == "audio" {
			if _, isPDP := findingsByField[field.ID]; isPDP {
				hasPDP = true
			}
			continue
		}

		finding, isPDP := findingsByField[field.ID]
		piiClass := finding.EffectiveClass
		pattern := finding.PatternCode

		// 2. Runtime DLP pada kolom teks bebas berstatus NONE (termasuk rich_text P3.1).
		if !isPDP && (field.Type == "text_short" || field.Type == "text_long" || field.Type == "rich_text") {
			if dlpPattern, hit := DetectRuntimeDLP(val); hit {
				isPDP = true
				dlpFlagged = true
				piiClass = shared.PDPClassGeneral
				pattern = dlpPattern
			}
		}

		// 3. Blind Index keunikan (bisa dipakai oleh field PII maupun text_short dengan unique_value).
		if field.Config.UniqueValue && kek != nil {
			keyMat, err := ensureKey()
			if err != nil {
				return nil, false, false, err
			}
			hash := BlindIndexHash(keyMat.BlindKey, ticket.Form, field.ID, val)
			if hash != "" {
				_, err = tx.Exec(ctx, `INSERT INTO submission.pdp_blind_indexes(form_id, field_id, blind_hash, response_id, entity_id, unit_id)
					VALUES($1, $2, $3, $4, $5, $6)`,
					ticket.Form, field.ID, hash, submissionID, ticket.Entity, nullable(ticket.Unit))
				if err != nil {
					var pgErr *pgconn.PgError
					if errors.As(err, &pgErr) && pgErr.Code == "23505" {
						return nil, false, false, intakeError{
							Status:  409,
							Code:    "DUPLICATE_VALUE",
							Message: "Nilai pada salah satu isian unik sudah pernah digunakan untuk pengiriman sebelumnya.",
							Fields:  map[string]string{field.ID: "Nilai ini sudah terdaftar pada respons lain."},
						}
					}
					return nil, false, false, err
				}
			}
		}

		if !isPDP {
			continue
		}
		hasPDP = true
		if kek == nil {
			continue
		}
		keyMat, err := ensureKey()
		if err != nil {
			return nil, false, false, err
		}
		aad := FieldAAD(ticket.Entity, ticket.Unit, ticket.Form, gate.Version, submissionID, field.ID, piiClass)
		sealed, err := SealFieldValue(keyMat.DEK, keyMat.KeyID, aad, piiClass, pattern, val)
		if err != nil {
			return nil, false, false, err
		}
		stored[field.ID] = sealed
	}
	return stored, dlpFlagged, hasPDP, nil
}

// RunPDPRetentionCleanup menjalankan pembersihan periodik data PDP yang melewati pii_expires_at.
func RunPDPRetentionCleanup(ctx context.Context, pool *pgxpool.Pool) {
	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()
	for {
		work, cancel := context.WithTimeout(ctx, 10*time.Second)
		_, _ = pool.Exec(work, `SELECT submission.purge_expired_pdp(200)`)
		cancel()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}


// RotateFormDEK membuat DEK 256-bit baru pada key_epoch berikutnya secara aditif
// sambil mempertahankan BlindKey aktif agar indeks keunikan historis tetap konsisten.
// Respons lama tetap dapat didekripsi memakai key_id epoch sebelumnya.
func (c *PDPCipher) RotateFormDEK(ctx context.Context, tx pgx.Tx, entityID, unitID, formID string) (formKeyMaterial, int, error) {
	if c == nil || c.kek == nil {
		return formKeyMaterial{}, 0, errors.New("PDP KEK is not configured")
	}
	var currentEpoch int
	var prevKeyID, prevWrappedBlind string
	err := tx.QueryRow(ctx, `SELECT key_epoch, key_id, wrapped_blind_key
		FROM submission.form_keys WHERE form_id=$1 ORDER BY key_epoch DESC LIMIT 1`, formID).
		Scan(&currentEpoch, &prevKeyID, &prevWrappedBlind)
	var blind []byte
	if err == nil {
		blind, err = c.unwrapKey("form-blind|"+entityID+"|"+formID+"|"+prevKeyID, prevWrappedBlind)
		if err != nil {
			return formKeyMaterial{}, 0, err
		}
	} else if errors.Is(err, pgx.ErrNoRows) {
		blind = make([]byte, 32)
		if _, err := rand.Read(blind); err != nil {
			return formKeyMaterial{}, 0, err
		}
	} else {
		return formKeyMaterial{}, 0, err
	}
	nextEpoch := currentEpoch + 1
	dek := make([]byte, 32)
	if _, err := rand.Read(dek); err != nil {
		return formKeyMaterial{}, 0, err
	}
	keyID := fmt.Sprintf("dek-e%d-%s-%s", nextEpoch, time.Now().UTC().Format("200601"), randomID())
	wDEK, err := c.wrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID, dek)
	if err != nil {
		return formKeyMaterial{}, 0, err
	}
	wBlind, err := c.wrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID, blind)
	if err != nil {
		return formKeyMaterial{}, 0, err
	}
	_, err = tx.Exec(ctx, `INSERT INTO submission.form_keys(entity_id, unit_id, form_id, key_epoch, key_id, wrapped_dek, wrapped_blind_key)
		VALUES($1, $2, $3, $4, $5, $6, $7)`,
		entityID, nullable(unitID), formID, nextEpoch, keyID, wDEK, wBlind)
	if err != nil {
		return formKeyMaterial{}, 0, err
	}
	return formKeyMaterial{KeyID: keyID, DEK: dek, BlindKey: blind}, nextEpoch, nil
}

// RewrapFormKeyMaterial membungkus ulang DEK & BlindKey dari KEK lama ke KEK baru
// tanpa membuka atau menulis ulang seluruh baris respons terenkripsi.
func RewrapFormKeyMaterial(oldCipher, newCipher *PDPCipher, entityID, formID, keyID, wrappedDEK, wrappedBlind string) (string, string, error) {
	if oldCipher == nil || newCipher == nil {
		return "", "", errors.New("both old and new KEK ciphers are required")
	}
	dekAAD := "form-dek|" + entityID + "|" + formID + "|" + keyID
	blindAAD := "form-blind|" + entityID + "|" + formID + "|" + keyID
	dek, err := oldCipher.unwrapKey(dekAAD, wrappedDEK)
	if err != nil {
		return "", "", fmt.Errorf("unwrap DEK with old KEK failed: %w", err)
	}
	blind, err := oldCipher.unwrapKey(blindAAD, wrappedBlind)
	if err != nil {
		return "", "", fmt.Errorf("unwrap BlindKey with old KEK failed: %w", err)
	}
	newWrappedDEK, err := newCipher.wrapKey(dekAAD, dek)
	if err != nil {
		return "", "", err
	}
	newWrappedBlind, err := newCipher.wrapKey(blindAAD, blind)
	if err != nil {
		return "", "", err
	}
	return newWrappedDEK, newWrappedBlind, nil
}
