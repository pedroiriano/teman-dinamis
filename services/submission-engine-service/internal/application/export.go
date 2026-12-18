package application

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	shared "teman-dinamis/contracts/form"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/quiz"
	"teman-dinamis/submission/internal/domain"
)

// Export mengalirkan satu versi dari snapshot transaksi. Tidak menampung seluruh
// dataset di browser/server atau mencampur label dari revisi yang berbeda.
func (service *Responses) Export(command *pb.ResponseCommand, stream grpc.ServerStreamingServer[pb.ExportChunk]) error {
	if command.Access != "OWNER" || !intakeID.MatchString(command.FormId) || !intakeID.MatchString(command.EntityId) || !intakeID.MatchString(command.ActorId) ||
		command.UnitId != "" && !intakeID.MatchString(command.UnitId) {
		return status.Error(codes.PermissionDenied, "Ekspor khusus pemilik.")
	}
	var input responseQuery
	if len(command.PayloadJson) > 2048 || domain.Decode(command.PayloadJson, &input) != nil || input.Version < 1 {
		return status.Error(codes.InvalidArgument, "Pilih satu versi untuk ekspor.")
	}
	reason := strings.TrimSpace(input.Reason)
	if input.Unmask && (len(reason) < 5 || len(reason) > 300) {
		return status.Error(codes.InvalidArgument, "Ekspor data PDP terbuka wajib menyertakan alasan 5–300 karakter.")
	}
	ctx := stream.Context()
	// Jika unmask=true, catat audit wajib sebelum mengalirkan nilai terbuka.
	if input.Unmask {
		auditTx, err := service.Pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
		if err != nil {
			return status.Error(codes.Unavailable, "Ekspor belum tersedia.")
		}
		if err = setIntakeScope(ctx, auditTx, command.EntityId, command.UnitId); err != nil {
			_ = auditTx.Rollback(ctx)
			return status.Error(codes.Unavailable, "Lingkup tidak tersedia.")
		}
		auditID := randomID()
		if _, err = auditTx.Exec(ctx, `INSERT INTO submission.pdp_access_logs(id,form_id,entity_id,unit_id,actor_id,action,reason)
			VALUES($1,$2,$3,$4,$5,'pdp:response_export',$6)`,
			auditID, command.FormId, command.EntityId, nullable(command.UnitId), command.ActorId, reason); err != nil {
			_ = auditTx.Rollback(ctx)
			return status.Error(codes.Unavailable, "Gagal mencatat audit ekspor PDP.")
		}
		if _, err = auditTx.Exec(ctx, `INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload)
			VALUES($1,$2,$3,$4,'pdp.response_export.v1',$5)`,
			auditID, command.FormId, command.EntityId, nullable(command.UnitId),
			map[string]any{"actor_id": command.ActorId, "form_id": command.FormId, "version": input.Version, "unmask": true, "reason": reason, "occurred_at": time.Now().UTC()}); err != nil {
			_ = auditTx.Rollback(ctx)
			return status.Error(codes.Unavailable, "Gagal mencatat event ekspor PDP.")
		}
		if err = auditTx.Commit(ctx); err != nil {
			return status.Error(codes.Unavailable, "Gagal menyelesaikan audit ekspor PDP.")
		}
	}
	tx, err := service.Pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return status.Error(codes.Unavailable, "Ekspor belum tersedia.")
	}
	defer tx.Rollback(ctx)
	if err = setIntakeScope(ctx, tx, command.EntityId, command.UnitId); err != nil {
		return status.Error(codes.Unavailable, "Lingkup tidak tersedia.")
	}
	var projection publicSnapshot
	var raw []byte
	if err = tx.QueryRow(ctx, `SELECT projection FROM submission.form_versions WHERE form_id=$1 AND version=$2`, command.FormId, input.Version).Scan(&raw); err != nil {
		return status.Error(codes.NotFound, "Versi tidak tersedia.")
	}
	if json.Unmarshal(raw, &projection) != nil {
		return status.Error(codes.Internal, "Snapshot tidak dapat dibaca.")
	}
	// Muat seluruh DEK terbungkus milik form SEBELUM membuka cursor rows agar
	// koneksi pgx tidak mengalami conn busy saat mendekripsi tiap baris CSV.
	var keyCache map[string]formKeyMaterial
	if input.Unmask {
		keyCache, err = service.PDPCipher.loadFormKeysMap(ctx, tx, command.EntityId, command.FormId)
		if err != nil {
			return status.Error(codes.Internal, "Kunci dekripsi formulir tidak dapat dimuat.")
		}
	}
	buffer := &bytes.Buffer{}
	buffer.WriteString("\ufeff")
	writer := csv.NewWriter(buffer)
	headers := []string{"ID respons", "Versi", "Diterima (UTC)"}
	for _, field := range projection.Fields {
		headers = append(headers, safeCSV(field.Label+" ["+field.ID[:8]+"]"))
	}
	headers = append(headers, "Status nilai", "Nilai", "Maksimum", "Dilepas")
	if err = writer.Write(headers); err != nil {
		return status.Error(codes.Internal, "Header gagal.")
	}
	writer.Flush()
	if err = stream.Send(&pb.ExportChunk{Csv: append([]byte(nil), buffer.Bytes()...)}); err != nil {
		return err
	}
	buffer.Reset()
	rows, err := tx.Query(ctx, `SELECT r.id,r.received_at,r.answers,g.result,g.released FROM submission.responses r
 LEFT JOIN submission.response_grades g ON g.response_id=r.id WHERE r.form_id=$1 AND r.version=$2 ORDER BY r.received_at,r.id`, command.FormId, input.Version)
	if err != nil {
		return status.Error(codes.Unavailable, "Data ekspor belum tersedia.")
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var id string
		var received time.Time
		var answerRaw []byte
		var grade *quiz.Result
		var released *bool
		if err = rows.Scan(&id, &received, &answerRaw, &grade, &released); err != nil {
			return status.Error(codes.Internal, "Baris tidak dapat dibaca.")
		}
		var answers map[string]any
		if domain.Decode(answerRaw, &answers) != nil {
			return status.Error(codes.Internal, "Jawaban tidak dapat dibaca.")
		}
		if input.Unmask {
			decrypted, _, err := decryptAnswersWithKeys(keyCache, command.EntityId, command.UnitId, command.FormId, input.Version, id, answers)
			if err != nil {
				return status.Error(codes.Internal, "Dekripsi jawaban gagal.")
			}
			answers = decrypted
		} else {
			answers, _, _ = MaskStoredAnswers(answers)
		}
		row := []string{id, fmt.Sprint(input.Version), received.UTC().Format(time.RFC3339)}
		for _, field := range projection.Fields {
			row = append(row, safeCSV(answerText(field, answers[field.ID])))
		}
		if grade != nil {
			score := ""
			if grade.Score != nil {
				score = fmt.Sprint(*grade.Score)
			}
			row = append(row, grade.Status, score, fmt.Sprint(grade.Maximum), fmt.Sprint(released != nil && *released))
		} else {
			row = append(row, "", "", "", "")
		}
		if err = writer.Write(row); err != nil {
			return status.Error(codes.Internal, "Penulisan CSV gagal.")
		}
		count++
		if count%100 == 0 || buffer.Len() > 512*1024 {
			writer.Flush()
			if writer.Error() != nil {
				return status.Error(codes.Internal, "CSV gagal.")
			}
			if err = stream.Send(&pb.ExportChunk{Csv: append([]byte(nil), buffer.Bytes()...)}); err != nil {
				return err
			}
			buffer.Reset()
		}
	}
	if err = rows.Err(); err != nil {
		return status.Error(codes.Unavailable, "Ekspor terputus.")
	}
	writer.Flush()
	if writer.Error() != nil {
		return status.Error(codes.Internal, "CSV gagal.")
	}
	if buffer.Len() > 0 {
		if err = stream.Send(&pb.ExportChunk{Csv: buffer.Bytes()}); err != nil {
			return err
		}
	}
	return nil
}
func safeCSV(value string) string {
	// Quoting CSV saja tidak mencegah formula spreadsheet dari input pengguna.
	trimmed := strings.TrimLeft(value, " \t\r\n")
	if trimmed != "" && strings.ContainsAny(trimmed[:1], "=+-@") || strings.HasPrefix(value, "\t") || strings.HasPrefix(value, "\r") {
		return "'" + value
	}
	return value
}
func answerText(field shared.Field, value any) string {
	if value == nil {
		return ""
	}
	label := func(id string) string {
		for _, option := range field.Options {
			if option.ID == id {
				return option.Label
			}
		}
		return id
	}
	switch value := value.(type) {
	case string:
		return label(value)
	case json.Number:
		return string(value)
	case []any:
		parts := []string{}
		for _, item := range value {
			if id, ok := item.(string); ok {
				parts = append(parts, label(id))
			} else {
				raw, _ := json.Marshal(item)
				parts = append(parts, string(raw))
			}
		}
		return strings.Join(parts, "; ")
	default:
		raw, _ := json.Marshal(value)
		return string(raw)
	}
}
