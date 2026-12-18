package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/quiz"
	"teman-dinamis/submission/internal/domain"
)

// R6.2: Siklus hidup job snapshot ekspor berizin (CSV/XLSX/JSON/PDF/ATTENDANCE_PDF)
// dengan pemeriksaan izin ulang saat unduh, masa kedaluwarsa, audit aset tanda tangan,
// dan audit ekspor PDP terbuka.

type ExportJobMeta struct {
	ID          string    `json:"id"`
	FormID      string    `json:"form_id"`
	Version     int       `json:"version"`
	Format      string    `json:"format"`
	Unmask      bool      `json:"unmask"`
	Status      string    `json:"status"`
	RowCount    int       `json:"row_count"`
	Filename    string    `json:"filename"`
	ContentType string    `json:"content_type"`
	SHA256      string    `json:"sha256"`
	SnapshotAt  time.Time `json:"snapshot_at"`
	ExpiresAt   time.Time `json:"expires_at"`
	Expired     bool      `json:"expired"`
}

func normalizeExportFormat(raw string) (format, ext, contentType string, ok bool) {
	switch strings.ToUpper(strings.TrimSpace(raw)) {
	case "", "CSV":
		return "CSV", "csv", "text/csv; charset=utf-8", true
	case "XLSX", "EXCEL":
		return "XLSX", "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", true
	case "JSON":
		return "JSON", "json", "application/json; charset=utf-8", true
	case "PDF":
		return "PDF", "pdf", "application/pdf", true
	case "ATTENDANCE_PDF":
		return "ATTENDANCE_PDF", "pdf", "application/pdf", true
	default:
		return "", "", "", false
	}
}

func collectExportSnapshot(ctx context.Context, tx pgx.Tx, pdpCipher *PDPCipher, command *pb.ResponseCommand, version int, search string, unmask bool, includeSignatures bool) (ExportSnapshot, []string, error) {
	var rawProj []byte
	if err := tx.QueryRow(ctx, `SELECT projection FROM submission.form_versions WHERE form_id=$1 AND version=$2`, command.FormId, version).Scan(&rawProj); err != nil {
		return ExportSnapshot{}, nil, status.Error(codes.NotFound, "Versi tidak tersedia.")
	}
	var proj publicSnapshot
	if json.Unmarshal(rawProj, &proj) != nil {
		return ExportSnapshot{}, nil, status.Error(codes.Internal, "Snapshot tidak dapat dibaca.")
	}
	var keyCache map[string]formKeyMaterial
	var err error
	if unmask {
		keyCache, err = pdpCipher.loadFormKeysMap(ctx, tx, command.EntityId, command.FormId)
		if err != nil {
			return ExportSnapshot{}, nil, status.Error(codes.Internal, "Kunci dekripsi formulir tidak dapat dimuat.")
		}
	}

	// Temukan field tanda tangan untuk muat aset berizin bila diminta (PDF/ATTENDANCE_PDF).
	sigFields := map[string]bool{}
	if includeSignatures {
		for _, f := range proj.Fields {
			if f.Type == "signature" {
				sigFields[f.ID] = true
			}
		}
	}

	rows, err := tx.Query(ctx, `SELECT r.id, r.received_at, r.answers, g.result, g.released
		FROM submission.responses r
		LEFT JOIN submission.response_grades g ON g.response_id=r.id
		WHERE r.form_id=$1 AND r.version=$2
		ORDER BY r.received_at, r.id`, command.FormId, version)
	if err != nil {
		return ExportSnapshot{}, nil, status.Error(codes.Unavailable, "Data ekspor belum tersedia.")
	}
	snap := ExportSnapshot{
		FormID:      command.FormId,
		Title:       proj.Title,
		Mode:        proj.Mode,
		Version:     version,
		SnapshotAt:  time.Now().UTC(),
		Unmasked:    unmask,
		SearchQuery: strings.TrimSpace(search),
		Fields:      proj.Fields,
		Rows:        []ExportSnapshotRow{},
	}
	searchLower := strings.ToLower(strings.TrimSpace(search))
	type sigLookup struct {
		rowIdx  int
		fieldID string
		assetID string
	}
	var pendingSigs []sigLookup

	for rows.Next() {
		var id string
		var received time.Time
		var ansRaw []byte
		var grade *quiz.Result
		var released *bool
		if err := rows.Scan(&id, &received, &ansRaw, &grade, &released); err != nil {
			rows.Close()
			return ExportSnapshot{}, nil, status.Error(codes.Internal, "Baris tidak dapat dibaca.")
		}
		var answers map[string]any
		if domain.Decode(ansRaw, &answers) != nil {
			rows.Close()
			return ExportSnapshot{}, nil, status.Error(codes.Internal, "Jawaban tidak dapat dibaca.")
		}
		if unmask {
			decrypted, _, err := decryptAnswersWithKeys(keyCache, command.EntityId, command.UnitId, command.FormId, version, id, answers)
			if err != nil {
				rows.Close()
				return ExportSnapshot{}, nil, status.Error(codes.Internal, "Dekripsi jawaban gagal.")
			}
			answers = decrypted
		} else {
			answers, _, _ = MaskStoredAnswers(answers)
		}
		if searchLower != "" {
			matched := strings.Contains(strings.ToLower(id), searchLower)
			if !matched {
				for _, f := range proj.Fields {
					if strings.Contains(strings.ToLower(answerText(f, answers[f.ID])), searchLower) {
						matched = true
						break
					}
				}
			}
			if !matched {
				continue
			}
		}
		rowIdx := len(snap.Rows)
		snapRow := ExportSnapshotRow{
			ID:            id,
			Version:       version,
			ReceivedAt:    received,
			Answers:       answers,
			Grade:         grade,
			Released:      released != nil && *released,
			SignaturePNGs: map[string][]byte{},
		}
		for fid := range sigFields {
			if m, ok := answers[fid].(map[string]any); ok {
				if aid, ok := m["asset_id"].(string); ok && intakeID.MatchString(aid) {
					pendingSigs = append(pendingSigs, sigLookup{rowIdx: rowIdx, fieldID: fid, assetID: aid})
				}
			} else if aid, ok := answers[fid].(string); ok && intakeID.MatchString(aid) {
				pendingSigs = append(pendingSigs, sigLookup{rowIdx: rowIdx, fieldID: fid, assetID: aid})
			}
		}
		snap.Rows = append(snap.Rows, snapRow)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return ExportSnapshot{}, nil, err
	}

	// Muat hanya aset tanda tangan yang sah terikat form_id + response_id + version ini.
	auditedAssets := []string{}
	for _, sl := range pendingSigs {
		var body []byte
		var mime string
		err := tx.QueryRow(ctx, `SELECT a.mime, a.body FROM submission.attachment_assets a
			WHERE a.form_id=$1 AND a.id=$2 AND a.response_id=$3 AND a.version=$4`,
			command.FormId, sl.assetID, snap.Rows[sl.rowIdx].ID, version).Scan(&mime, &body)
		if err == nil && mime == "image/png" && len(body) > 0 {
			snap.Rows[sl.rowIdx].SignaturePNGs[sl.fieldID] = body
			auditedAssets = append(auditedAssets, sl.assetID)
		}
	}
	return snap, auditedAssets, nil
}

func renderExportBytes(snap ExportSnapshot, format string) ([]byte, error) {
	switch format {
	case "CSV":
		return BuildCSVExport(snap)
	case "XLSX":
		return BuildXLSXExport(snap)
	case "JSON":
		return BuildJSONExport(snap)
	case "PDF":
		return BuildPDFExport(snap, false)
	case "ATTENDANCE_PDF":
		return BuildPDFExport(snap, true)
	default:
		return nil, status.Error(codes.InvalidArgument, "Format ekspor tidak didukung.")
	}
}

func createExportJob(ctx context.Context, tx pgx.Tx, pdpCipher *PDPCipher, command *pb.ResponseCommand, input responseQuery) (ExportJobMeta, error) {
	if command.Access != "OWNER" {
		return ExportJobMeta{}, status.Error(codes.PermissionDenied, "Job ekspor khusus pemilik.")
	}
	if input.Version < 1 {
		return ExportJobMeta{}, status.Error(codes.InvalidArgument, "Pilih satu versi untuk ekspor.")
	}
	format, ext, contentType, ok := normalizeExportFormat(input.Format)
	if !ok {
		return ExportJobMeta{}, status.Error(codes.InvalidArgument, "Format ekspor harus CSV, XLSX, JSON, PDF, atau ATTENDANCE_PDF.")
	}
	reason := strings.TrimSpace(input.Reason)
	if input.Unmask && (len(reason) < 5 || len(reason) > 300) {
		return ExportJobMeta{}, status.Error(codes.InvalidArgument, "Ekspor data PDP terbuka wajib menyertakan alasan 5–300 karakter.")
	}
	ttl := input.TTLSeconds
	if ttl <= 0 {
		ttl = 900
	}
	if ttl > 3600 {
		ttl = 3600
	}

	if input.Unmask {
		auditID := randomID()
		if _, err := tx.Exec(ctx, `INSERT INTO submission.pdp_access_logs(id,form_id,entity_id,unit_id,actor_id,action,reason)
			VALUES($1,$2,$3,$4,$5,'pdp:response_export',$6)`,
			auditID, command.FormId, command.EntityId, nullable(command.UnitId), command.ActorId, reason); err != nil {
			return ExportJobMeta{}, status.Error(codes.Unavailable, "Gagal mencatat audit ekspor PDP.")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload)
			VALUES($1,$2,$3,$4,'pdp.response_export.v1',$5)`,
			auditID, command.FormId, command.EntityId, nullable(command.UnitId),
			map[string]any{"actor_id": command.ActorId, "form_id": command.FormId, "version": input.Version, "format": format, "unmask": true, "reason": reason, "occurred_at": time.Now().UTC()}); err != nil {
			return ExportJobMeta{}, status.Error(codes.Unavailable, "Gagal mencatat event ekspor PDP.")
		}
	}

	includeSigs := format == "PDF" || format == "ATTENDANCE_PDF"
	snap, auditedAssets, err := collectExportSnapshot(ctx, tx, pdpCipher, command, input.Version, input.Search, input.Unmask, includeSigs)
	if err != nil {
		return ExportJobMeta{}, err
	}
	// Catat audit pembacaan aset tanda tangan tanpa menyalin byte gambar.
	for _, aid := range auditedAssets {
		_, _ = tx.Exec(ctx, `INSERT INTO submission.asset_reads(asset_id,form_id,entity_id,unit_id,actor_id)
			VALUES($1,$2,$3,$4,$5)`, aid, command.FormId, command.EntityId, nullable(command.UnitId), command.ActorId)
	}

	payload, err := renderExportBytes(snap, format)
	if err != nil {
		return ExportJobMeta{}, status.Error(codes.Internal, "Gagal menyusun berkas ekspor.")
	}
	sum := sha256.Sum256(payload)
	hashHex := hex.EncodeToString(sum[:])
	prefix := "respons"
	if format == "ATTENDANCE_PDF" {
		prefix = "rekap-daftar-hadir"
	}
	filename := fmt.Sprintf("%s-%s-v%d.%s", prefix, command.FormId[:8], input.Version, ext)
	now := time.Now().UTC()
	expiresAt := now.Add(time.Duration(ttl) * time.Second)
	jobID := randomID()

	if _, err := tx.Exec(ctx, `INSERT INTO submission.export_jobs(
		id, form_id, entity_id, unit_id, actor_id, version, format, unmask, reason, search_filter,
		status, row_count, filename, content_type, sha256, payload, snapshot_at, expires_at
	) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'READY',$11,$12,$13,$14,$15,$16,$17)`,
		jobID, command.FormId, command.EntityId, nullable(command.UnitId), command.ActorId,
		input.Version, format, input.Unmask, reason, strings.TrimSpace(input.Search),
		len(snap.Rows), filename, contentType, hashHex, payload, snap.SnapshotAt, expiresAt); err != nil {
		return ExportJobMeta{}, status.Error(codes.Unavailable, "Gagal menyimpan job snapshot ekspor.")
	}

	return ExportJobMeta{
		ID:          jobID,
		FormID:      command.FormId,
		Version:     input.Version,
		Format:      format,
		Unmask:      input.Unmask,
		Status:      "READY",
		RowCount:    len(snap.Rows),
		Filename:    filename,
		ContentType: contentType,
		SHA256:      hashHex,
		SnapshotAt:  snap.SnapshotAt,
		ExpiresAt:   expiresAt,
		Expired:     false,
	}, nil
}

func listExportJobs(ctx context.Context, tx pgx.Tx, formID string) (map[string]any, error) {
	rows, err := tx.Query(ctx, `SELECT id, version, format, unmask, status, row_count, filename, content_type, sha256, snapshot_at, expires_at
		FROM submission.export_jobs
		WHERE form_id=$1
		ORDER BY created_at DESC LIMIT 20`, formID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	now := time.Now().UTC()
	items := []ExportJobMeta{}
	for rows.Next() {
		var m ExportJobMeta
		m.FormID = formID
		if err := rows.Scan(&m.ID, &m.Version, &m.Format, &m.Unmask, &m.Status, &m.RowCount, &m.Filename, &m.ContentType, &m.SHA256, &m.SnapshotAt, &m.ExpiresAt); err != nil {
			return nil, err
		}
		if m.Status == "READY" && now.After(m.ExpiresAt) {
			m.Status = "EXPIRED"
			m.Expired = true
		}
		items = append(items, m)
	}
	return map[string]any{"items": items}, rows.Err()
}

func (service *Responses) downloadExportJob(command *pb.ResponseCommand, stream grpc.ServerStreamingServer[pb.AttachmentChunk]) error {
	var input struct {
		JobID string `json:"job_id"`
	}
	if len(command.PayloadJson) > 256 || domain.Decode(command.PayloadJson, &input) != nil || !intakeID.MatchString(input.JobID) {
		return status.Error(codes.InvalidArgument, "Identitas job ekspor tidak valid.")
	}
	ctx, cancel := context.WithTimeout(stream.Context(), 30*time.Second)
	defer cancel()
	return pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if err := setIntakeScope(ctx, tx, command.EntityId, command.UnitId); err != nil {
			return err
		}
		var jobStatus, filename, contentType, sha string
		var expiresAt time.Time
		var body []byte
		err := tx.QueryRow(ctx, `SELECT status, filename, content_type, sha256, expires_at, payload
			FROM submission.export_jobs WHERE form_id=$1 AND id=$2`, command.FormId, input.JobID).Scan(
			&jobStatus, &filename, &contentType, &sha, &expiresAt, &body)
		if errors.Is(err, pgx.ErrNoRows) {
			return status.Error(codes.NotFound, "Job ekspor tidak tersedia.")
		}
		if err != nil {
			return status.Error(codes.Unavailable, "Job ekspor belum dapat dibaca.")
		}
		if jobStatus != "READY" || time.Now().UTC().After(expiresAt) {
			_, _ = tx.Exec(ctx, `UPDATE submission.export_jobs SET status='EXPIRED' WHERE id=$1 AND status='READY'`, input.JobID)
			return status.Error(codes.FailedPrecondition, "EXPORT_JOB_EXPIRED: Masa unduh snapshot ekspor telah kedaluwarsa.")
		}
		if err := stream.Send(&pb.AttachmentChunk{Name: filename, Mime: contentType, Size: int64(len(body))}); err != nil {
			return err
		}
		for len(body) > 0 {
			chunk := min(len(body), 256*1024)
			if err := stream.Send(&pb.AttachmentChunk{Data: body[:chunk]}); err != nil {
				return err
			}
			body = body[chunk:]
		}
		return nil
	})
}
