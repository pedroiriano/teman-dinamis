package application

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/quiz"
)

// R7.2 (U13): Ledger sertifikat kelulusan/penyelesaian dengan verifikasi QR minimal
// dan pencabutan segera. Sertifikat kuis hanya dapat diterbitkan bila respons
// berstatus GRADED, nilai sudah dilepas, dan memenuhi ambang kelulusan (jika ada).

var certCodeRe = regexp.MustCompile(`^[a-f0-9]{24,64}$`)
var certPIIRe = regexp.MustCompile(`\b[0-9]{16,18}\b`)

type CertificateRecord struct {
	ID                string     `json:"id"`
	CertificateNumber string     `json:"certificate_number"`
	VerifyCode        string     `json:"verify_code"`
	FormID            string     `json:"form_id"`
	ResponseID        string     `json:"response_id"`
	Version           int        `json:"version"`
	RecipientLabel    string     `json:"recipient_label"`
	FormTitle         string     `json:"form_title"`
	ScoreSummary      string     `json:"score_summary"`
	Status            string     `json:"status"`
	IssuedAt          time.Time  `json:"issued_at"`
	RevokedAt         *time.Time `json:"revoked_at,omitempty"`
	RevokeReason      string     `json:"revoke_reason,omitempty"`
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func issueCertificate(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand, input responseQuery) (CertificateRecord, error) {
	if command.Access != "OWNER" {
		return CertificateRecord{}, status.Error(codes.PermissionDenied, "Penerbitan sertifikat khusus pemilik.")
	}
	if !intakeID.MatchString(input.ResponseID) {
		return CertificateRecord{}, status.Error(codes.InvalidArgument, "ID respons wajib valid.")
	}
	recipient := strings.TrimSpace(input.RecipientLabel)
	if recipient == "" {
		recipient = "Peserta Terverifikasi #" + input.ResponseID[:8]
	}
	if len([]rune(recipient)) > 120 || certPIIRe.MatchString(recipient) {
		return CertificateRecord{}, status.Error(codes.InvalidArgument, "Label penerima sertifikat maksimal 120 karakter dan tidak boleh memuat NIK/NIP 16–18 digit.")
	}

	// Idempoten: bila sertifikat untuk respons ini sudah terbit, kembalikan catatan yang ada.
	var existing CertificateRecord
	err := tx.QueryRow(ctx, `SELECT id, certificate_number, verify_code, form_id, response_id, version,
		recipient_label, form_title, score_summary, status, issued_at, revoked_at, revoke_reason
		FROM submission.certificates WHERE form_id=$1 AND response_id=$2`,
		command.FormId, input.ResponseID).Scan(
		&existing.ID, &existing.CertificateNumber, &existing.VerifyCode, &existing.FormID, &existing.ResponseID, &existing.Version,
		&existing.RecipientLabel, &existing.FormTitle, &existing.ScoreSummary, &existing.Status, &existing.IssuedAt, &existing.RevokedAt, &existing.RevokeReason)
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return CertificateRecord{}, err
	}

	// Muat respons, versi, dan nilai (jika mode QUIZ).
	var version int
	var projRaw, gradingRaw []byte
	var gradeRes *quiz.Result
	var released *bool
	err = tx.QueryRow(ctx, `SELECT r.version, v.projection, v.grading, g.result, g.released
		FROM submission.responses r
		JOIN submission.form_versions v ON v.form_id=r.form_id AND v.version=r.version
		LEFT JOIN submission.response_grades g ON g.response_id=r.id
		WHERE r.form_id=$1 AND r.id=$2`, command.FormId, input.ResponseID).Scan(&version, &projRaw, &gradingRaw, &gradeRes, &released)
	if errors.Is(err, pgx.ErrNoRows) {
		return CertificateRecord{}, status.Error(codes.NotFound, "Respons tidak ditemukan.")
	}
	if err != nil {
		return CertificateRecord{}, err
	}
	var proj publicSnapshot
	if json.Unmarshal(projRaw, &proj) != nil {
		return CertificateRecord{}, status.Error(codes.Internal, "Snapshot versi tidak dapat dibaca.")
	}

	scoreSummary := "Penyelesaian formulir terverifikasi"
	if proj.Mode == "QUIZ" {
		if gradeRes == nil || gradeRes.Status != "GRADED" || gradeRes.Score == nil {
			return CertificateRecord{}, status.Error(codes.FailedPrecondition, "CERTIFICATE_NOT_ELIGIBLE: Sertifikat kuis hanya diterbitkan setelah penilaian selesai.")
		}
		if released == nil || !*released {
			return CertificateRecord{}, status.Error(codes.FailedPrecondition, "CERTIFICATE_NOT_ELIGIBLE: Lepaskan nilai peserta terlebih dahulu sebelum menerbitkan sertifikat.")
		}
		var cfg quiz.QuizConfig
		if len(gradingRaw) > 0 && json.Unmarshal(gradingRaw, &cfg) == nil {
			gradeRes.ApplyThreshold(cfg.Exam)
		}
		if gradeRes.Passed != nil && !*gradeRes.Passed {
			return CertificateRecord{}, status.Error(codes.FailedPrecondition, "CERTIFICATE_NOT_ELIGIBLE: Skor peserta belum memenuhi ambang kelulusan.")
		}
		if gradeRes.Percentage != nil {
			scoreSummary = fmt.Sprintf("Lulus · %.2f/%d poin (%.2f%%)", *gradeRes.Score, gradeRes.Maximum, *gradeRes.Percentage)
		} else {
			scoreSummary = fmt.Sprintf("Selesai · %.2f/%d poin", *gradeRes.Score, gradeRes.Maximum)
		}
	}

	certID := randomID()
	now := time.Now().UTC()
	certNum := fmt.Sprintf("TD-CERT-%d-%s", now.Year(), strings.ToUpper(randomHex(4)))
	verifyCode := randomHex(16)

	var rec CertificateRecord
	err = tx.QueryRow(ctx, `INSERT INTO submission.certificates(
		id, certificate_number, verify_code, form_id, entity_id, unit_id, response_id, version,
		recipient_label, form_title, score_summary, status, issued_by
	) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'ACTIVE',$12)
	RETURNING id, certificate_number, verify_code, form_id, response_id, version, recipient_label, form_title, score_summary, status, issued_at`,
		certID, certNum, verifyCode, command.FormId, command.EntityId, nullable(command.UnitId),
		input.ResponseID, version, recipient, proj.Title, scoreSummary, command.ActorId).Scan(
		&rec.ID, &rec.CertificateNumber, &rec.VerifyCode, &rec.FormID, &rec.ResponseID, &rec.Version,
		&rec.RecipientLabel, &rec.FormTitle, &rec.ScoreSummary, &rec.Status, &rec.IssuedAt)
	if err != nil {
		return CertificateRecord{}, err
	}
	return rec, nil
}

func listCertificates(ctx context.Context, tx pgx.Tx, formID string) (map[string]any, error) {
	rows, err := tx.Query(ctx, `SELECT id, certificate_number, verify_code, form_id, response_id, version,
		recipient_label, form_title, score_summary, status, issued_at, revoked_at, revoke_reason
		FROM submission.certificates WHERE form_id=$1 ORDER BY issued_at DESC LIMIT 100`, formID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []CertificateRecord{}
	for rows.Next() {
		var r CertificateRecord
		if err := rows.Scan(&r.ID, &r.CertificateNumber, &r.VerifyCode, &r.FormID, &r.ResponseID, &r.Version,
			&r.RecipientLabel, &r.FormTitle, &r.ScoreSummary, &r.Status, &r.IssuedAt, &r.RevokedAt, &r.RevokeReason); err != nil {
			return nil, err
		}
		items = append(items, r)
	}
	return map[string]any{"items": items}, rows.Err()
}

func revokeCertificate(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand, input responseQuery) (CertificateRecord, error) {
	if command.Access != "OWNER" {
		return CertificateRecord{}, status.Error(codes.PermissionDenied, "Pencabutan sertifikat khusus pemilik.")
	}
	certID := strings.TrimSpace(input.CertificateID)
	reason := strings.TrimSpace(input.Reason)
	if !intakeID.MatchString(certID) {
		return CertificateRecord{}, status.Error(codes.InvalidArgument, "ID sertifikat tidak valid.")
	}
	if len([]rune(reason)) < 5 || len([]rune(reason)) > 300 {
		return CertificateRecord{}, status.Error(codes.InvalidArgument, "Alasan pencabutan sertifikat wajib 5–300 karakter.")
	}
	var rec CertificateRecord
	err := tx.QueryRow(ctx, `UPDATE submission.certificates
		SET status='REVOKED', revoked_by=$3, revoked_at=coalesce(revoked_at, now()), revoke_reason=$4
		WHERE form_id=$1 AND id=$2
		RETURNING id, certificate_number, verify_code, form_id, response_id, version, recipient_label, form_title, score_summary, status, issued_at, revoked_at, revoke_reason`,
		command.FormId, certID, command.ActorId, reason).Scan(
		&rec.ID, &rec.CertificateNumber, &rec.VerifyCode, &rec.FormID, &rec.ResponseID, &rec.Version,
		&rec.RecipientLabel, &rec.FormTitle, &rec.ScoreSummary, &rec.Status, &rec.IssuedAt, &rec.RevokedAt, &rec.RevokeReason)
	if errors.Is(err, pgx.ErrNoRows) {
		return CertificateRecord{}, status.Error(codes.NotFound, "Sertifikat tidak ditemukan.")
	}
	return rec, err
}

// verifyCertificate melayani verifikasi QR publik minimal (GET /certificates/verify/{code})
// tanpa sesi IAM dan tanpa pernah membocorkan data pribadi maupun jawaban peserta.
func (intake *Intake) verifyCertificate(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")

	code := strings.ToLower(strings.TrimSpace(r.PathValue("code")))
	if !certCodeRe.MatchString(code) {
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]any{"valid": false, "error": "Kode verifikasi sertifikat tidak ditemukan."})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	var certNum, recipient, formTitle, scoreSummary, certStatus, revokeReason string
	var issuedAt time.Time
	var revokedAt *time.Time
	err := intake.Pool.QueryRow(ctx, `SELECT certificate_number, recipient_label, form_title, score_summary, status, issued_at, revoked_at, revoke_reason
		FROM submission.verify_certificate($1)`, code).Scan(
		&certNum, &recipient, &formTitle, &scoreSummary, &certStatus, &issuedAt, &revokedAt, &revokeReason)
	if errors.Is(err, pgx.ErrNoRows) {
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]any{"valid": false, "error": "Sertifikat tidak ditemukan."})
		return
	}
	if err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]any{"valid": false, "error": "Layanan verifikasi belum tersedia."})
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"valid":              certStatus == "ACTIVE",
		"status":             certStatus,
		"certificate_number": certNum,
		"recipient_label":    recipient,
		"form_title":         formTitle,
		"score_summary":      scoreSummary,
		"issued_at":          issuedAt.UTC().Format(time.RFC3339),
		"revoked_at":         revokedAt,
		"revoke_reason":      revokeReason,
	})
}
