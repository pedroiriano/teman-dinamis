package forms

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	pb "teman-dinamis/contracts/gen/activation/v1"
)

type ActivationMaterialServer struct {
	pb.UnimplementedFormActivationMaterialServer
	Pool *pgxpool.Pool
}

// EncodeCommand menjaga representasi protobuf yang sama untuk publisher
// dan pemeriksaan material. JSON dihasilkan dari tipe kontrak produsen.
func EncodeCommand(command Command) *pb.ActivationCommand {
	result := &pb.ActivationCommand{Protocol: command.Protocol, CommandId: command.ID, FormId: command.FormID,
		EntityId: command.EntityID, UnitId: command.UnitID, Sequence: command.Sequence, Version: int32(command.Version),
		VersionHash: command.VersionHash, Status: command.Status, CorrelationId: command.CorrelationID}
	if command.Settings != nil {
		result.SettingsJson, _ = json.Marshal(command.Settings)
	}
	if command.Projection != nil {
		result.ProjectionJson, _ = json.Marshal(command.Projection)
	}
	return result
}

// ResolveCommand memberikan material hanya bagi command milik produsen yang
// cocok utuh. Identitas Submission dibuktikan mTLS pada listener privat.
func (s *ActivationMaterialServer) ResolveCommand(ctx context.Context, request *pb.ActivationCommand) (*pb.ActivationMaterial, error) {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if !validID(request.CommandId) {
		return nil, status.Error(codes.InvalidArgument, "identitas command tidak valid")
	}
	var raw json.RawMessage
	if err := s.Pool.QueryRow(ctx, "SELECT form_schema.activation_command($1)", request.CommandId).Scan(&raw); err != nil {
		return nil, status.Error(codes.Unavailable, "material belum tersedia")
	}
	if len(raw) == 0 || string(raw) == "null" {
		return nil, status.Error(codes.NotFound, "command tidak ditemukan")
	}
	var record struct {
		claimedCommand
		Status string `json:"status"`
	}
	if json.Unmarshal(raw, &record) != nil || record.Status == "SUPERSEDED" ||
		!proto.Equal(EncodeCommand(record.Envelope), request) {
		return nil, status.Error(codes.FailedPrecondition, "command tidak sesuai produsen")
	}
	material := &pb.ActivationMaterial{}
	if request.Version == 0 {
		return material, nil
	}
	scope := requestScope{entity: record.EntityID, unit: record.UnitID, user: principal{ActorID: record.OwnerID}}
	app := server{pool: s.Pool}
	err := app.scoped(ctx, scope, func(tx pgx.Tx) error {
		version, err := loadVersion(ctx, tx, request.FormId, int(request.Version))
		if err != nil || version.Digest != request.VersionHash || version.Snapshot.EntityID != request.EntityId ||
			version.Snapshot.UnitID != request.UnitId {
			return errors.New("snapshot tidak sesuai")
		}
		material.SourceRevision = int32(version.Snapshot.SourceRevision)
		if formMode(version.Snapshot.Metadata) == quizMode {
			config, err := readQuiz(ctx, tx, request.FormId, version.Snapshot.SourceRevision)
			if err != nil {
				return err
			}
			if err := validateQuiz(&config, version.Snapshot.Fields); err != nil {
				return err
			}
			material.GradingJson, err = json.Marshal(config)
			return err
		}
		return nil
	})
	if err != nil {
		return nil, status.Error(codes.FailedPrecondition, "material versi tidak sesuai")
	}
	return material, nil
}

// PublishOne memakai lease dan penerapan ACK yang sama dengan harness lama.
// Sukses transport tetap memerlukan tanda tangan serta urutan ACK yang sah.
func PublishOne(ctx context.Context, pool *pgxpool.Pool, client pb.SubmissionActivationClient, key []byte, entity string) (bool, error) {
	var raw json.RawMessage
	if err := pool.QueryRow(ctx, "SELECT form_schema.claim_command($1)", nullable(entity)).Scan(&raw); err != nil {
		return false, err
	}
	if len(raw) == 0 || string(raw) == "null" {
		return false, nil
	}
	var claim claimedCommand
	if err := json.Unmarshal(raw, &claim); err != nil {
		return true, err
	}
	delivery, cancel := context.WithTimeout(ctx, 4*time.Second)
	response, err := client.ApplyCommand(delivery, EncodeCommand(claim.Envelope))
	cancel()
	failure := ""
	if err != nil {
		switch status.Code(err) {
		case codes.InvalidArgument, codes.FailedPrecondition, codes.AlreadyExists, codes.PermissionDenied, codes.NotFound:
			failure = "REJECTED"
		default:
			failure = "UNAVAILABLE"
		}
	} else {
		ack := Acknowledgement{Protocol: response.Protocol, CommandID: response.CommandId, FormID: response.FormId,
			EntityID: response.EntityId, UnitID: response.UnitId, Sequence: response.Sequence, Version: int(response.Version),
			VersionHash: response.VersionHash, Status: response.Status, Result: response.Result, Signature: response.Signature}
		if err := validateAck(claim.Envelope, ack, key); err != nil {
			failure = err.Error()
		}
	}
	finish, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	return true, completeDelivery(finish, pool, claim, failure)
}

// RunPublisher memproses outbox hingga dihentikan. Lease DB memungkinkan lebih
// dari satu worker dan retry setelah restart tanpa menyalin command.
func RunPublisher(ctx context.Context, pool *pgxpool.Pool, client pb.SubmissionActivationClient, key []byte) {
	for ctx.Err() == nil {
		worked, err := PublishOne(ctx, pool, client, key, "")
		if err != nil && ctx.Err() == nil {
			log.Print("activation publisher operation failed")
		}
		if !worked || err != nil {
			timer := time.NewTimer(500 * time.Millisecond)
			select {
			case <-ctx.Done():
				timer.Stop()
			case <-timer.C:
			}
		}
	}
}
