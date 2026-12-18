package iam

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type provisioningPlan struct {
	Accounts []struct {
		Email, Password, TOTPSecret string
	}
	Entities []struct {
		ID, Name, Category string
	}
	Units []struct {
		ID, EntityID, Name string
	}
	Assignments              []assignmentInput
	RevokeAssignments        []assignmentInput
	BootstrapSystemAccountID string
}

type assignmentInput struct {
	Email, EntityID, UnitID, Role string
}

// Provision applies an operator-supplied plan atomically. Errors identify the
// failing operation without including secrets or PostgreSQL argument values.
func Provision(ctx context.Context, pool *pgxpool.Pool, credentials Credentials, source io.Reader) error {
	var plan provisioningPlan
	decoder := json.NewDecoder(io.LimitReader(source, 65537))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&plan); err != nil || decoder.Decode(new(any)) != io.EOF {
		return errors.New("invalid provisioning JSON")
	}
	if plan.BootstrapSystemAccountID != "" {
		if !validID(plan.BootstrapSystemAccountID) || len(plan.Accounts)+len(plan.Entities)+len(plan.Units)+len(plan.Assignments)+len(plan.RevokeAssignments) != 0 {
			return errors.New("system bootstrap requires only a valid account ID")
		}
		return bootstrapSystemAccount(ctx, pool, plan.BootstrapSystemAccountID)
	}

	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		for _, account := range plan.Accounts {
			email, ok := normalizedEmail(account.Email)
			if !ok {
				return errors.New("invalid account email")
			}
			salt, digest, secret, err := credentials.prepare(email, account.Password, account.TOTPSecret)
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `INSERT INTO iam.accounts (email,password_salt,password_hash,totp_encrypted)
				VALUES ($1,$2,$3,$4)`, email, salt, digest, secret)
			if err != nil {
				return errors.New("could not create account; check whether the email already exists")
			}
		}
		for _, entity := range plan.Entities {
			if !validID(entity.ID) || strings.TrimSpace(entity.Name) == "" || len(entity.Name) > 120 || entity.Category == "" {
				return errors.New("invalid entity")
			}
			if _, err := tx.Exec(ctx, "INSERT INTO iam.entities (id,name,category) VALUES ($1,$2,$3)",
				entity.ID, entity.Name, entity.Category); err != nil {
				return errors.New("could not create entity; check the ID and category")
			}
		}
		for _, unit := range plan.Units {
			if !validID(unit.ID) || !validID(unit.EntityID) || strings.TrimSpace(unit.Name) == "" || len(unit.Name) > 120 {
				return errors.New("invalid unit")
			}
			if _, err := tx.Exec(ctx, "INSERT INTO iam.units (id,entity_id,name) VALUES ($1,$2,$3)",
				unit.ID, unit.EntityID, unit.Name); err != nil {
				return errors.New("could not create unit; check the ID and parent entity")
			}
		}
		for _, input := range plan.Assignments {
			if err := changeAssignment(ctx, tx, input, false); err != nil {
				return err
			}
		}
		for _, input := range plan.RevokeAssignments {
			if err := changeAssignment(ctx, tx, input, true); err != nil {
				return err
			}
		}
		return nil
	})
}

// bootstrapSystemAccount is available only to the database operator. The first
// global assignment must explicitly designate an enabled existing Super Admin.
func bootstrapSystemAccount(ctx context.Context, pool *pgxpool.Pool, accountID string) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(120227)"); err != nil {
			return errors.New("could not lock system bootstrap")
		}
		var configured, same bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM iam.system_assignments),
			EXISTS (SELECT 1 FROM iam.system_assignments WHERE account_id=$1)`, accountID).Scan(&configured, &same); err != nil {
			return errors.New("could not verify system bootstrap status")
		}
		if same {
			return nil
		}
		if configured {
			return errors.New("system bootstrap already completed")
		}
		result, err := tx.Exec(ctx, `INSERT INTO iam.system_assignments(account_id,role)
			SELECT id,'ROLE_SUPER_ADMIN' FROM iam.accounts WHERE id=$1 AND enabled AND EXISTS (
				SELECT 1 FROM iam.assignments WHERE account_id=$1 AND unit_id IS NULL AND role='ROLE_SUPER_ADMIN')`, accountID)
		if err != nil || result.RowsAffected() != 1 {
			return errors.New("system bootstrap requires an enabled existing Super Admin")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO iam.assignments(account_id,entity_id,role)
			SELECT $1,id,'ROLE_SUPER_ADMIN' FROM iam.entities ON CONFLICT DO NOTHING`, accountID); err != nil {
			return errors.New("could not project system access to entities")
		}
		return nil
	})
}

func changeAssignment(ctx context.Context, tx pgx.Tx, input assignmentInput, revoke bool) error {
	email, ok := normalizedEmail(input.Email)
	if !ok || !validID(input.EntityID) || (input.UnitID != "" && !validID(input.UnitID)) || !slices.Contains(roles, input.Role) {
		return errors.New("invalid scoped role assignment")
	}
	var accountID string
	if err := tx.QueryRow(ctx, "SELECT id::text FROM iam.accounts WHERE email=$1", email).Scan(&accountID); err != nil {
		return errors.New("assignment account not found")
	}
	query := `INSERT INTO iam.assignments (account_id,entity_id,unit_id,role)
		VALUES ($1,$2,nullif($3,'')::uuid,$4) ON CONFLICT DO NOTHING`
	if revoke {
		if input.Role == superAdmin && input.UnitID == "" {
			var system bool
			if err := tx.QueryRow(ctx, "SELECT iam.is_system_account($1)", accountID).Scan(&system); err != nil || system {
				return errors.New("cannot revoke projected system access per entity")
			}
		}
		query = `DELETE FROM iam.assignments WHERE account_id=$1 AND entity_id=$2
			AND unit_id IS NOT DISTINCT FROM nullif($3,'')::uuid AND role=$4`
	}
	if _, err := tx.Exec(ctx, query, accountID, input.EntityID, input.UnitID, input.Role); err != nil {
		return errors.New("could not change assignment; verify role scope and parent entity")
	}
	return nil
}
