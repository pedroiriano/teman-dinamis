package iam

import (
	"errors"
	"net/http"
	"slices"

	"github.com/jackc/pgx/v5"
)

func (s *server) organizationScope(permission string) func(http.ResponseWriter, *http.Request, actor) {
	return func(w http.ResponseWriter, r *http.Request, user actor) {
		s.resolveOrganizationScope(w, r, user, permission)
	}
}

func (s *server) resolveOrganizationScope(w http.ResponseWriter, r *http.Request, user actor, permission string) {
	entity, unit := r.PathValue("entity"), r.URL.Query().Get("unit")
	filterUnit := ""
	if permission == "form:oversight:list" {
		filterUnit = r.URL.Query().Get("filter_unit")
	}
	if !validID(entity) || (unit != "" && !validID(unit)) || (filterUnit != "" && !validID(filterUnit)) {
		fail(w, http.StatusBadRequest, "ID lingkup tidak valid.")
		return
	}
	ctx := r.Context()
	roles, perms, err := s.scopeAccess(ctx, user, entity, unit)
	if errors.Is(err, errDenied) || (err == nil && !slices.Contains(perms, permission)) {
		fail(w, http.StatusForbidden, "Akses pengawasan organisasi ditolak.")
		return
	}
	if err != nil {
		unavailable(w, "resolve oversight permission")
		return
	}
	units := []string{}
	includeDescendants := slices.Contains(roles, superAdmin) || slices.Contains(roles, owner) || slices.Contains(roles, manager)
	err = s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		// Filter beririsan dengan cakupan yang sudah diotorisasi, sehingga memilih
		// induk atau cabang sejajar tidak menambah unit yang diizinkan.
		rows, err := tx.Query(ctx, `WITH RECURSIVE allowed(id) AS (
				SELECT id FROM iam.units WHERE entity_id=$1 AND active AND ($2='' OR id=nullif($2,'')::uuid)
				UNION
				SELECT child.id FROM iam.units child JOIN allowed p ON p.id=child.parent_unit_id
				WHERE $2<>'' AND $3 AND child.entity_id=$1 AND child.active
			), selected(id) AS (
				SELECT id FROM iam.units WHERE entity_id=$1 AND active AND id=nullif($4,'')::uuid
				UNION
				SELECT child.id FROM iam.units child JOIN selected p ON p.id=child.parent_unit_id
				WHERE child.entity_id=$1 AND child.active
			) SELECT id::text FROM allowed WHERE $4='' OR id IN (SELECT id FROM selected) ORDER BY id`, entity, unit, includeDescendants, filterUnit)
		if err != nil {
			return err
		}
		units, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err
	})
	if err != nil {
		unavailable(w, "resolve oversight units")
		return
	}
	respond(w, http.StatusOK, map[string]any{"actor_id": user.id, "permissions": perms,
		"oversight_units": units, "include_entity": unit == "", "filtered_unit": filterUnit})
}
