package application

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/transport"
	"teman-dinamis/submission/internal/domain"
)

type Activation struct {
	pb.UnimplementedSubmissionActivationServer
	Pool     *pgxpool.Pool
	Material pb.FormActivationMaterialClient
	Key      []byte
}

// ApplyCommand menyerialisasi command per formulir dan menulis gerbang,
// snapshot privat dan ledger atomik. ACK APPLIED baru dikembalikan sesudah commit.
func (service *Activation) ApplyCommand(ctx context.Context, command *pb.ActivationCommand) (*pb.ActivationAck, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	projection, err := domain.Validate(command)
	if err != nil {
		return nil, status.Error(codes.InvalidArgument, "command atau profil tidak didukung")
	}
	payload := domain.PayloadHash(command)
	var ack pb.ActivationAck
	err = pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT set_config('td.entity_id',$1,true),set_config('td.unit_id',$2,true)`,
			command.EntityId, command.UnitId); err != nil {
			return err
		}
		// Kunci advisory juga melindungi form baru yang belum memiliki baris.
		// R4.1b harus memakai kunci yang sama saat menerima dan menutup respons.
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,4101))", command.FormId); err != nil {
			return err
		}
		var deleted bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM submission.form_deletions WHERE form_id=$1)`, command.FormId).Scan(&deleted); err != nil {
			return err
		}
		if deleted {
			return status.Error(codes.FailedPrecondition, "formulir sudah dihapus")
		}
		var priorPayload string
		err := tx.QueryRow(ctx, "SELECT payload_hash,ack FROM submission.activation_ledger WHERE command_id=$1",
			command.CommandId).Scan(&priorPayload, &ack)
		if err == nil {
			if priorPayload != payload || ack.FormId != command.FormId {
				return status.Error(codes.AlreadyExists, "ID command telah digunakan untuk payload berbeda")
			}
			return nil
		}
		if err != pgx.ErrNoRows {
			return err
		}
		var sequence int64
		err = tx.QueryRow(ctx, "SELECT sequence FROM submission.form_gates WHERE form_id=$1 FOR UPDATE", command.FormId).Scan(&sequence)
		if err != nil && err != pgx.ErrNoRows {
			return err
		}
		if sequence >= command.Sequence {
			return status.Error(codes.FailedPrecondition, "urutan command kedaluwarsa")
		}
		resolution, stop := context.WithTimeout(ctx, 2*time.Second)
		material, err := service.Material.ResolveCommand(resolution, command)
		stop()
		if err != nil {
			switch status.Code(err) {
			case codes.NotFound, codes.FailedPrecondition, codes.PermissionDenied:
				return status.Error(codes.PermissionDenied, "command tidak sesuai produsen")
			default:
				return status.Error(codes.Unavailable, "material produsen belum tersedia")
			}
		}
		var grading any
		if projection.Mode == "QUIZ" {
			var config struct {
				SchemaVersion int               `json:"schema_version"`
				Release       string            `json:"release_policy"`
				Visibility    json.RawMessage   `json:"visibility"`
				Exam          json.RawMessage   `json:"exam,omitempty"`
				Questions     []json.RawMessage `json:"questions"`
			}
			if domain.Decode(material.GradingJson, &config) != nil || config.SchemaVersion != 1 ||
				(config.Release != "MANUAL" && config.Release != "WHEN_GRADED") || config.Questions == nil {
				return status.Error(codes.FailedPrecondition, "konfigurasi penilaian belum didukung")
			}
			grading = json.RawMessage(material.GradingJson)
		} else if len(material.GradingJson) > 0 {
			return status.Error(codes.FailedPrecondition, "mode dan konfigurasi penilaian berbeda")
		}
		unit := nullable(command.UnitId)
		if _, err := tx.Exec(ctx, `INSERT INTO submission.form_gates(form_id,entity_id,unit_id,sequence,version,version_hash,status)
			VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(form_id) DO UPDATE
			SET sequence=excluded.sequence,version=excluded.version,version_hash=excluded.version_hash,
			status=excluded.status,updated_at=now()`,
			command.FormId, command.EntityId, unit, command.Sequence, command.Version, command.VersionHash, command.Status); err != nil {
			return err
		}
		if command.Version > 0 {
			if material.SourceRevision < 1 {
				return status.Error(codes.FailedPrecondition, "revisi sumber tidak valid")
			}
			var identical bool
			err := tx.QueryRow(ctx, `SELECT version_hash=$3 AND source_revision=$4
				AND projection=$5::jsonb AND settings=$6::jsonb AND grading IS NOT DISTINCT FROM $7::jsonb
				FROM submission.form_versions WHERE form_id=$1 AND version=$2`,
				command.FormId, command.Version, command.VersionHash, material.SourceRevision,
				json.RawMessage(command.ProjectionJson), json.RawMessage(command.SettingsJson), grading).Scan(&identical)
			if err != nil && err != pgx.ErrNoRows {
				return err
			}
			if err == nil && !identical {
				return status.Error(codes.FailedPrecondition, "snapshot versi immutable berbeda")
			}
			if err == pgx.ErrNoRows {
				_, err = tx.Exec(ctx, `INSERT INTO submission.form_versions(form_id,entity_id,unit_id,version,version_hash,
					source_revision,projection,settings,grading) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
					command.FormId, command.EntityId, unit, command.Version, command.VersionHash, material.SourceRevision,
					json.RawMessage(command.ProjectionJson), json.RawMessage(command.SettingsJson), grading)
				if err != nil {
					return err
				}
			}
		}
		ack = pb.ActivationAck{Protocol: command.Protocol, CommandId: command.CommandId, FormId: command.FormId,
			EntityId: command.EntityId, UnitId: command.UnitId, Sequence: command.Sequence, Version: command.Version,
			VersionHash: command.VersionHash, Status: command.Status, Result: "APPLIED"}
		ack.Signature = transport.SignAck(&ack, service.Key)
		_, err = tx.Exec(ctx, `INSERT INTO submission.activation_ledger(command_id,form_id,entity_id,unit_id,sequence,payload_hash,ack)
			VALUES($1,$2,$3,$4,$5,$6,$7)`, command.CommandId, command.FormId, command.EntityId, unit, command.Sequence, payload, &ack)
		return err
	})
	if err != nil {
		if _, ok := status.FromError(err); ok {
			return nil, err
		}
		var databaseError *pgconn.PgError
		if errors.As(err, &databaseError) && (databaseError.Code == "42501" || databaseError.Code == "23505") {
			return nil, status.Error(codes.PermissionDenied, "lingkup atau identitas command berbeda")
		}
		if errors.As(err, &databaseError) {
			log.Printf("activation transaction failed SQLSTATE %s", databaseError.Code)
		} else {
			log.Print("activation transaction failed")
		}
		return nil, status.Error(codes.Unavailable, "transaksi aktivasi belum selesai")
	}
	return &ack, nil
}

func nullable(value string) any {
	if value == "" {
		return nil
	}
	return value
}
