package application

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/submission/internal/domain"
)

func (service *Responses) Download(command *pb.ResponseCommand, stream grpc.ServerStreamingServer[pb.AttachmentChunk]) error {
	if (command.Action != "DOWNLOAD_ASSET" && command.Action != "DOWNLOAD_EXPORT_JOB") || command.Access != "OWNER" || !intakeID.MatchString(command.ActorId) ||
		!intakeID.MatchString(command.FormId) || !intakeID.MatchString(command.EntityId) || command.UnitId != "" && !intakeID.MatchString(command.UnitId) {
		return status.Error(codes.PermissionDenied, "Unduhan lampiran khusus pemilik.")
	}
	if command.Action == "DOWNLOAD_EXPORT_JOB" {
		return service.downloadExportJob(command, stream)
	}
	var input struct {
		Asset string `json:"asset_id"`
	}
	if len(command.PayloadJson) > 100 || domain.Decode(command.PayloadJson, &input) != nil || !intakeID.MatchString(input.Asset) {
		return status.Error(codes.InvalidArgument, "Identitas lampiran tidak valid.")
	}
	ctx, cancel := context.WithTimeout(stream.Context(), 30*time.Second)
	defer cancel()
	return pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if err := setIntakeScope(ctx, tx, command.EntityId, command.UnitId); err != nil {
			return err
		}
		var header pb.AttachmentChunk
		var body []byte
		var responseID string
		var version int
		err := tx.QueryRow(ctx, `SELECT a.name,a.mime,a.size,a.body,a.response_id,a.version FROM submission.attachment_assets a
			WHERE a.form_id=$1 AND a.id=$2 AND EXISTS(SELECT 1 FROM submission.responses r WHERE r.form_id=a.form_id AND r.id=a.response_id AND r.version=a.version)`, command.FormId, input.Asset).Scan(&header.Name, &header.Mime, &header.Size, &body, &responseID, &version)
		if errors.Is(err, pgx.ErrNoRows) {
			return status.Error(codes.NotFound, "Lampiran tidak tersedia.")
		}
		if err != nil {
			return status.Error(codes.Unavailable, "Lampiran belum dapat dibaca.")
		}
		// Audit hanya menyimpan identitas akses. Byte tanda tangan tidak
		// disalin ke audit atau event analitik.
		if _, err := tx.Exec(ctx, `INSERT INTO submission.asset_reads(asset_id,form_id,entity_id,unit_id,actor_id)
			VALUES($1,$2,$3,$4,$5)`, input.Asset, command.FormId, command.EntityId, nullable(command.UnitId), command.ActorId); err != nil {
			return status.Error(codes.Unavailable, "Audit unduhan belum dapat disimpan.")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO submission.response_outbox(id,form_id,entity_id,unit_id,event_type,payload)
			VALUES($1,$2,$3,$4,'asset.downloaded.v1',$5)`, randomID(), command.FormId, command.EntityId, nullable(command.UnitId),
			map[string]any{"response_id": responseID, "version": version, "actor_id": command.ActorId}); err != nil {
			return status.Error(codes.Unavailable, "Audit event unduhan belum dapat disimpan.")
		}
		if err = stream.Send(&header); err != nil {
			return err
		}
		for len(body) > 0 {
			size := min(len(body), 256*1024)
			if err = stream.Send(&pb.AttachmentChunk{Data: body[:size]}); err != nil {
				return err
			}
			body = body[size:]
		}
		return nil
	})
}
