package application

import (
	"context"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
)

func deleteEmptyForm(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand) (any, error) {
	if command.Access != "OWNER" {
		return nil, status.Error(codes.PermissionDenied, "Hanya pemilik yang dapat menghapus formulir.")
	}
	// Intake dan aktivasi memakai kunci yang sama. Jika intake menang, tidak
	// ada cabang yang dapat menghapus respons atau mengganti penanda form.
	if err := lockIntake(ctx, tx, command.FormId); err != nil {
		return nil, err
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM submission.form_gates WHERE form_id=$1)`, command.FormId).Scan(&exists); err != nil {
		return nil, err
	}
	if exists {
		result, err := tx.Exec(ctx, `DELETE FROM submission.form_gates WHERE form_id=$1 AND accepted_count=0
			AND NOT EXISTS(SELECT 1 FROM submission.intake_ledger l WHERE l.form_id=form_gates.form_id)
			AND NOT EXISTS(SELECT 1 FROM submission.responses r WHERE r.form_id=form_gates.form_id)`, command.FormId)
		if err != nil {
			return nil, err
		}
		if result.RowsAffected() != 1 {
			return nil, status.Error(codes.FailedPrecondition, "Formulir sudah menerima jawaban dan tidak dapat dihapus permanen.")
		}
	}
	_, err := tx.Exec(ctx, `INSERT INTO submission.form_deletions(form_id,entity_id,unit_id,actor_id)
		VALUES($1,$2,$3,$4) ON CONFLICT(form_id) DO NOTHING`, command.FormId, command.EntityId, nullable(command.UnitId), command.ActorId)
	return map[string]bool{"deleted": true}, err
}
