package iam

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var (
	slugCodePattern  = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{1,47}$`)
	unitCodePattern  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{1,47}$`)
	roleCodePattern  = regexp.MustCompile(`^ROLE_[A-Z0-9_]{2,48}$`)
	attrKeyPattern   = regexp.MustCompile(`^[a-z][a-z0-9_]{1,39}$`)
	customAttrKeyPat = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,48}$`)
	validAttrTypes   = []string{"text", "number", "email", "phone", "url", "textarea"}
	validScopeTypes  = []string{"ENTITY", "UNIT", "BOTH"}
)

type rbacHTTPError struct {
	status  int
	message string
}

func (e rbacHTTPError) Error() string { return e.message }

func badRequest(msg string) error { return rbacHTTPError{status: http.StatusBadRequest, message: msg} }
func forbidden(msg string) error  { return rbacHTTPError{status: http.StatusForbidden, message: msg} }
func notFound(msg string) error   { return rbacHTTPError{status: http.StatusNotFound, message: msg} }
func conflict(msg string) error   { return rbacHTTPError{status: http.StatusConflict, message: msg} }

func (s *server) registerRBACRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /entities/{entity}/rbac/overview", s.authenticated(s.rbacOverview))
	mux.HandleFunc("GET /entities/{entity}/rbac/patterns", s.authenticated(s.rbacListPatterns))
	mux.HandleFunc("POST /entities/{entity}/rbac/patterns", s.authenticated(s.rbacCreatePattern))
	mux.HandleFunc("PUT /entities/{entity}/rbac/patterns/{pattern}", s.authenticated(s.rbacUpdatePattern))
	mux.HandleFunc("DELETE /entities/{entity}/rbac/patterns/{pattern}", s.authenticated(s.rbacDeletePattern))

	mux.HandleFunc("GET /entities/{entity}/rbac/structures", s.authenticated(s.rbacListStructures))
	mux.HandleFunc("POST /entities/{entity}/rbac/structures", s.authenticated(s.rbacCreateStructure))
	mux.HandleFunc("PUT /entities/{entity}/rbac/structures/{unit}", s.authenticated(s.rbacUpdateStructure))
	mux.HandleFunc("DELETE /entities/{entity}/rbac/structures/{unit}", s.authenticated(s.rbacDeleteStructure))

	mux.HandleFunc("GET /entities/{entity}/rbac/roles", s.authenticated(s.rbacListRoles))
	mux.HandleFunc("POST /entities/{entity}/rbac/roles", s.authenticated(s.rbacCreateRole))
	mux.HandleFunc("PUT /entities/{entity}/rbac/roles/{code}", s.authenticated(s.rbacUpdateRole))
	mux.HandleFunc("DELETE /entities/{entity}/rbac/roles/{code}", s.authenticated(s.rbacDeleteRole))

	mux.HandleFunc("GET /entities/{entity}/rbac/users", s.authenticated(s.rbacListUsers))
	mux.HandleFunc("POST /entities/{entity}/rbac/users", s.authenticated(s.rbacCreateUser))
	mux.HandleFunc("PUT /entities/{entity}/rbac/users/{user}", s.authenticated(s.rbacUpdateUser))
	mux.HandleFunc("POST /entities/{entity}/rbac/users/{user}/status", s.authenticated(s.rbacSetUserStatus))
	mux.HandleFunc("POST /entities/{entity}/rbac/users/{user}/reset-password", s.authenticated(s.rbacResetPassword))
	mux.HandleFunc("POST /entities/{entity}/rbac/users/{user}/reset-mfa", s.authenticated(s.rbacResetMFA))
	mux.HandleFunc("POST /entities/{entity}/rbac/users/{user}/revoke-sessions", s.authenticated(s.rbacRevokeSessions))
	mux.HandleFunc("POST /entities/{entity}/rbac/users/{user}/unmask", s.authenticated(s.rbacUnmaskUserProfile))

	mux.HandleFunc("POST /entities/{entity}/rbac/assignments", s.authenticated(s.rbacGrantAssignment))
	mux.HandleFunc("PUT /entities/{entity}/rbac/assignments", s.authenticated(s.rbacReplaceAssignment))
	mux.HandleFunc("DELETE /entities/{entity}/rbac/assignments", s.authenticated(s.rbacRevokeAssignment))

	mux.HandleFunc("GET /entities/{entity}/rbac/audit", s.authenticated(s.rbacListAudit))
}

func decodeJSON(w http.ResponseWriter, r *http.Request, target any) error {
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mediaType != "application/json" {
		return rbacHTTPError{status: http.StatusUnsupportedMediaType, message: "Gunakan permintaan JSON."}
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil || decoder.Decode(new(any)) != io.EOF {
		return badRequest("Data permintaan JSON tidak valid.")
	}
	return nil
}

func handleRBACError(w http.ResponseWriter, operation string, err error) {
	var httpErr rbacHTTPError
	if errors.As(err, &httpErr) {
		fail(w, httpErr.status, httpErr.message)
		return
	}
	if errors.Is(err, errDenied) {
		fail(w, http.StatusForbidden, "Akses ditolak.")
		return
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23505":
			fail(w, http.StatusConflict, "Data dengan kode atau identitas tersebut sudah ada.")
			return
		case "23503":
			fail(w, http.StatusConflict, "Data masih digunakan oleh relasi lain sehingga tidak dapat diubah atau dihapus.")
			return
		case "23514":
			fail(w, http.StatusBadRequest, "Nilai tidak memenuhi aturan validasi struktur atau lingkup.")
			return
		case "42501":
			fail(w, http.StatusForbidden, "Akses ditolak oleh kebijakan lingkup data.")
			return
		}
	}
	unavailable(w, operation)
}

type rbacCapabilities struct {
	IsEntityAdmin       bool     `json:"is_entity_admin"`
	CanManagePatterns   bool     `json:"can_manage_patterns"`
	CanManageStructures bool     `json:"can_manage_structures"`
	CanManageRoles      bool     `json:"can_manage_roles"`
	CanManageUsers      bool     `json:"can_manage_users"`
	CanAssignRoles      bool     `json:"can_assign_roles"`
	CanReadAudit        bool     `json:"can_read_audit"`
	CanUnmaskPDP        bool     `json:"can_unmask_pdp"`
	CanManageSystem     bool     `json:"can_manage_system_access"`
	ManagedUnitIDs      []string `json:"managed_unit_ids"`
}

func (c rbacCapabilities) hasAnyAccess() bool {
	return c.IsEntityAdmin || c.CanManagePatterns || c.CanManageStructures ||
		c.CanManageRoles || c.CanManageUsers || c.CanAssignRoles || c.CanReadAudit
}

func (c rbacCapabilities) canManageUnit(unitID string) bool {
	if c.IsEntityAdmin {
		return true
	}
	return unitID != "" && slices.Contains(c.ManagedUnitIDs, unitID)
}

// resolveRBACCapabilities memeriksa kewenangan RBAC aktor dari penugasan miliknya sendiri
// dan daftar sub-unit yang dikelolanya pada entitas aktif.
func resolveRBACCapabilities(ctx context.Context, tx pgx.Tx, entity, actorID string) (rbacCapabilities, error) {
	caps := rbacCapabilities{ManagedUnitIDs: make([]string, 0)}
	var exists bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM iam.entities WHERE id=$1)", entity).Scan(&exists); err != nil {
		return caps, err
	}
	if !exists {
		return caps, errDenied
	}
	if err := tx.QueryRow(ctx, "SELECT iam.actor_can_manage_system_access()").Scan(&caps.CanManageSystem); err != nil {
		return caps, err
	}

	entityRoles := make([]string, 0)
	customPerms := make(map[string][]string)
	rows, err := tx.Query(ctx, `SELECT DISTINCT a.role, coalesce(rd.permissions, ARRAY[]::text[])
		FROM iam.assignments a
		LEFT JOIN iam.role_definitions rd ON rd.entity_id=a.entity_id AND rd.code=a.role AND rd.active
		WHERE a.entity_id=$1 AND a.account_id=$2 AND a.unit_id IS NULL`, entity, actorID)
	if err != nil {
		return caps, err
	}
	for rows.Next() {
		var role string
		var perms []string
		if err := rows.Scan(&role, &perms); err != nil {
			rows.Close()
			return caps, err
		}
		entityRoles = append(entityRoles, role)
		if len(perms) > 0 {
			customPerms[role] = perms
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return caps, err
	}

	entityPerms := allowedPermissionsWithCustom(entityRoles, customPerms)
	if slices.Contains(entityPerms, "account:entity:manage") || slices.Contains(entityPerms, "iam:role:manage") {
		caps.IsEntityAdmin = true
		caps.CanManagePatterns = true
		caps.CanManageStructures = true
		caps.CanManageRoles = true
		caps.CanManageUsers = true
		caps.CanAssignRoles = true
		caps.CanReadAudit = true
		caps.CanUnmaskPDP = true
	} else {
		if slices.Contains(entityPerms, "iam:structure:manage") {
			caps.CanManagePatterns = true
			caps.CanManageStructures = true
		}
		if slices.Contains(entityPerms, "iam:user:manage") {
			caps.CanManageUsers = true
		}
		if slices.Contains(entityPerms, "rbac:role:assign") {
			caps.CanAssignRoles = true
		}
		if slices.Contains(entityPerms, "iam:audit:read") {
			caps.CanReadAudit = true
		}
		if slices.Contains(entityPerms, "pdp:responses:unmask") {
			caps.CanUnmaskPDP = true
		}
	}

	uRows, err := tx.Query(ctx, "SELECT id::text FROM iam.actor_managed_unit_ids($1) AS id ORDER BY id", entity)
	if err != nil {
		return caps, err
	}
	for uRows.Next() {
		var id string
		if err := uRows.Scan(&id); err != nil {
			uRows.Close()
			return caps, err
		}
		caps.ManagedUnitIDs = append(caps.ManagedUnitIDs, id)
	}
	uRows.Close()
	if err := uRows.Err(); err != nil {
		return caps, err
	}
	if len(caps.ManagedUnitIDs) > 0 {
		caps.CanManageStructures = true
		caps.CanManageUsers = true
		caps.CanAssignRoles = true
		caps.CanReadAudit = true
	}
	if !caps.hasAnyAccess() {
		return caps, errDenied
	}
	return caps, nil
}

func recordRBACAudit(ctx context.Context, tx pgx.Tx, entity string, user actor, action, targetType, targetID, summary string, detail map[string]any) error {
	if detail == nil {
		detail = map[string]any{}
	}
	raw, err := json.Marshal(detail)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO iam.rbac_audit_logs
		(entity_id, actor_id, actor_email, action, target_type, target_id, summary, detail)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
		entity, user.id, user.email, action, targetType, targetID, summary, raw)
	return err
}

func (s *server) rbacOverview(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	type overviewSummary struct {
		Patterns         int `json:"patterns"`
		Structures       int `json:"structures"`
		ActiveStructures int `json:"active_structures"`
		SystemRoles      int `json:"system_roles"`
		CustomRoles      int `json:"custom_roles"`
		Users            int `json:"users"`
		ActiveUsers      int `json:"active_users"`
		Assignments      int `json:"assignments"`
	}
	var caps rbacCapabilities
	summary := overviewSummary{SystemRoles: len(systemRoleCatalog)}
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		var err error
		caps, err = resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.org_patterns WHERE entity_id=$1", entity).Scan(&summary.Patterns); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, "SELECT count(*), count(*) FILTER (WHERE active) FROM iam.units WHERE entity_id=$1", entity).Scan(&summary.Structures, &summary.ActiveStructures); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.role_definitions WHERE entity_id=$1 AND NOT is_system", entity).Scan(&summary.CustomRoles); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT count(DISTINCT ea.account_id), count(DISTINCT ea.account_id) FILTER (WHERE a.enabled)
			FROM iam.entity_accounts ea JOIN iam.accounts a ON a.id=ea.account_id WHERE ea.entity_id=$1`, entity).Scan(&summary.Users, &summary.ActiveUsers); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.assignments WHERE entity_id=$1", entity).Scan(&summary.Assignments); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		handleRBACError(w, "rbac overview", err)
		return
	}
	respond(w, http.StatusOK, map[string]any{
		"capabilities":       caps,
		"summary":            summary,
		"permission_catalog": permissionCatalog,
	})
}

// --- Pola Organisasi & Level Sub Organisasi ---

type attrSchemaItem struct {
	Key         string `json:"key"`
	Label       string `json:"label"`
	Type        string `json:"type"`
	Required    bool   `json:"required"`
	Placeholder string `json:"placeholder,omitempty"`
}

type orgLevelDTO struct {
	ID              string           `json:"id,omitempty"`
	Depth           int              `json:"depth"`
	Code            string           `json:"code"`
	Name            string           `json:"name"`
	AttributeSchema []attrSchemaItem `json:"attribute_schema"`
}

type orgPatternDTO struct {
	ID             string        `json:"id"`
	Code           string        `json:"code"`
	Name           string        `json:"name"`
	Description    string        `json:"description"`
	Active         bool          `json:"active"`
	Levels         []orgLevelDTO `json:"levels"`
	StructureCount int           `json:"structure_count"`
	UpdatedAt      time.Time     `json:"updated_at"`
}

type patternPayload struct {
	Code        string        `json:"code"`
	Name        string        `json:"name"`
	Description string        `json:"description"`
	Active      *bool         `json:"active,omitempty"`
	Levels      []orgLevelDTO `json:"levels"`
}

func validatePatternPayload(input *patternPayload, requireCode bool) error {
	if requireCode {
		input.Code = strings.ToLower(strings.TrimSpace(input.Code))
		if !slugCodePattern.MatchString(input.Code) {
			return badRequest("Kode pola wajib 2–48 karakter huruf kecil, angka, tanda hubung, atau garis bawah.")
		}
	}
	input.Name = strings.TrimSpace(input.Name)
	input.Description = strings.TrimSpace(input.Description)
	if len(input.Name) < 2 || len(input.Name) > 120 {
		return badRequest("Nama pola organisasi wajib 2–120 karakter.")
	}
	if len(input.Description) > 400 {
		return badRequest("Deskripsi pola maksimal 400 karakter.")
	}
	if len(input.Levels) < 1 || len(input.Levels) > 10 {
		return badRequest("Pola organisasi wajib memiliki 1 hingga 10 level sub organisasi.")
	}
	seenLevelCodes := make(map[string]bool)
	for i := range input.Levels {
		lvl := &input.Levels[i]
		lvl.Depth = i + 1
		lvl.Code = strings.ToLower(strings.TrimSpace(lvl.Code))
		lvl.Name = strings.TrimSpace(lvl.Name)
		if lvl.ID != "" && !validID(lvl.ID) {
			return badRequest("ID level tidak valid.")
		}
		if !slugCodePattern.MatchString(lvl.Code) {
			return badRequest(fmt.Sprintf("Kode level ke-%d tidak valid (gunakan huruf kecil/angka/_/-).", i+1))
		}
		if seenLevelCodes[lvl.Code] {
			return badRequest(fmt.Sprintf("Kode level '%s' tidak boleh duplikat dalam satu pola.", lvl.Code))
		}
		seenLevelCodes[lvl.Code] = true
		if len(lvl.Name) < 2 || len(lvl.Name) > 120 {
			return badRequest(fmt.Sprintf("Nama level ke-%d wajib 2–120 karakter.", i+1))
		}
		if len(lvl.AttributeSchema) > 20 {
			return badRequest("Maksimal 20 definisi atribut per level.")
		}
		seenAttr := make(map[string]bool)
		if lvl.AttributeSchema == nil {
			lvl.AttributeSchema = []attrSchemaItem{}
		}
		for j := range lvl.AttributeSchema {
			a := &lvl.AttributeSchema[j]
			a.Key = strings.ToLower(strings.TrimSpace(a.Key))
			a.Label = strings.TrimSpace(a.Label)
			a.Type = strings.ToLower(strings.TrimSpace(a.Type))
			a.Placeholder = strings.TrimSpace(a.Placeholder)
			if a.Type == "" {
				a.Type = "text"
			}
			if !attrKeyPattern.MatchString(a.Key) {
				return badRequest(fmt.Sprintf("Kunci atribut '%s' pada level '%s' harus huruf kecil/angka/garis bawah.", a.Key, lvl.Name))
			}
			if seenAttr[a.Key] {
				return badRequest(fmt.Sprintf("Kunci atribut '%s' duplikat pada level '%s'.", a.Key, lvl.Name))
			}
			seenAttr[a.Key] = true
			if len(a.Label) < 1 || len(a.Label) > 80 {
				return badRequest(fmt.Sprintf("Label atribut '%s' wajib 1–80 karakter.", a.Key))
			}
			if !slices.Contains(validAttrTypes, a.Type) {
				return badRequest(fmt.Sprintf("Tipe atribut '%s' tidak dikenal.", a.Type))
			}
			if len(a.Placeholder) > 120 {
				return badRequest("Placeholder atribut maksimal 120 karakter.")
			}
		}
	}
	return nil
}

func loadPatternsTx(ctx context.Context, tx pgx.Tx, entity string) ([]orgPatternDTO, error) {
	rows, err := tx.Query(ctx, `SELECT p.id::text, p.code, p.name, p.description, p.active, p.updated_at,
		(SELECT count(*) FROM iam.units u WHERE u.entity_id=p.entity_id AND u.pattern_id=p.id)
		FROM iam.org_patterns p WHERE p.entity_id=$1 ORDER BY p.name, p.id`, entity)
	if err != nil {
		return nil, err
	}
	patterns := make([]orgPatternDTO, 0)
	byID := make(map[string]int)
	for rows.Next() {
		var p orgPatternDTO
		if err := rows.Scan(&p.ID, &p.Code, &p.Name, &p.Description, &p.Active, &p.UpdatedAt, &p.StructureCount); err != nil {
			rows.Close()
			return nil, err
		}
		p.Levels = make([]orgLevelDTO, 0)
		byID[p.ID] = len(patterns)
		patterns = append(patterns, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	lRows, err := tx.Query(ctx, `SELECT id::text, pattern_id::text, depth, code, name, attribute_schema
		FROM iam.org_pattern_levels WHERE entity_id=$1 ORDER BY pattern_id, depth`, entity)
	if err != nil {
		return nil, err
	}
	defer lRows.Close()
	for lRows.Next() {
		var lvl orgLevelDTO
		var patternID string
		var rawSchema []byte
		if err := lRows.Scan(&lvl.ID, &patternID, &lvl.Depth, &lvl.Code, &lvl.Name, &rawSchema); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(rawSchema, &lvl.AttributeSchema); err != nil || lvl.AttributeSchema == nil {
			lvl.AttributeSchema = []attrSchemaItem{}
		}
		if idx, ok := byID[patternID]; ok {
			patterns[idx].Levels = append(patterns[idx].Levels, lvl)
		}
	}
	return patterns, lRows.Err()
}

func (s *server) rbacListPatterns(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var items []orgPatternDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		if _, err := resolveRBACCapabilities(ctx, tx, entity, user.id); err != nil {
			return err
		}
		var err error
		items, err = loadPatternsTx(ctx, tx, entity)
		return err
	})
	if err != nil {
		handleRBACError(w, "list org patterns", err)
		return
	}
	respond(w, http.StatusOK, items)
}

func (s *server) rbacCreatePattern(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var payload patternPayload
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode pattern", err)
		return
	}
	if err := validatePatternPayload(&payload, true); err != nil {
		handleRBACError(w, "validate pattern", err)
		return
	}
	active := true
	if payload.Active != nil {
		active = *payload.Active
	}

	var created orgPatternDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManagePatterns {
			return forbidden("Hanya pengelola entitas yang dapat membuat pola organisasi.")
		}
		if err := tx.QueryRow(ctx, `INSERT INTO iam.org_patterns (entity_id, code, name, description, active)
			VALUES ($1,$2,$3,$4,$5) RETURNING id::text, updated_at`,
			entity, payload.Code, payload.Name, payload.Description, active).Scan(&created.ID, &created.UpdatedAt); err != nil {
			return err
		}
		created.Code = payload.Code
		created.Name = payload.Name
		created.Description = payload.Description
		created.Active = active
		created.Levels = make([]orgLevelDTO, 0, len(payload.Levels))
		for _, lvl := range payload.Levels {
			rawSchema, err := json.Marshal(lvl.AttributeSchema)
			if err != nil {
				return err
			}
			var lvlID string
			if err := tx.QueryRow(ctx, `INSERT INTO iam.org_pattern_levels
				(entity_id, pattern_id, depth, code, name, attribute_schema)
				VALUES ($1,$2,$3,$4,$5,$6) RETURNING id::text`,
				entity, created.ID, lvl.Depth, lvl.Code, lvl.Name, rawSchema).Scan(&lvlID); err != nil {
				return err
			}
			lvl.ID = lvlID
			created.Levels = append(created.Levels, lvl)
		}
		return recordRBACAudit(ctx, tx, entity, user, "pattern:create", "org_pattern", created.ID,
			fmt.Sprintf("Membuat pola organisasi '%s' (%d level)", created.Name, len(created.Levels)),
			map[string]any{"code": created.Code, "levels": len(created.Levels)})
	})
	if err != nil {
		handleRBACError(w, "create org pattern", err)
		return
	}
	respond(w, http.StatusCreated, created)
}

func (s *server) rbacUpdatePattern(w http.ResponseWriter, r *http.Request, user actor) {
	entity, patternID := r.PathValue("entity"), r.PathValue("pattern")
	if !validID(entity) || !validID(patternID) {
		fail(w, http.StatusBadRequest, "ID entitas atau pola tidak valid.")
		return
	}
	var payload patternPayload
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode pattern update", err)
		return
	}
	if err := validatePatternPayload(&payload, false); err != nil {
		handleRBACError(w, "validate pattern update", err)
		return
	}
	active := true
	if payload.Active != nil {
		active = *payload.Active
	}

	var updated orgPatternDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManagePatterns {
			return forbidden("Hanya pengelola entitas yang dapat mengubah pola organisasi.")
		}
		err = tx.QueryRow(ctx, `UPDATE iam.org_patterns
			SET name=$3, description=$4, active=$5, updated_at=now()
			WHERE entity_id=$1 AND id=$2 RETURNING id::text, code, updated_at`,
			entity, patternID, payload.Name, payload.Description, active).Scan(&updated.ID, &updated.Code, &updated.UpdatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound("Pola organisasi tidak ditemukan.")
		}
		if err != nil {
			return err
		}

		// Ambil level lama agar level yang sudah dipakai struktur tetap terjaga identitasnya.
		type existingLvl struct {
			id    string
			depth int
			used  int
		}
		existingByDepth := make(map[int]existingLvl)
		existingByID := make(map[string]existingLvl)
		lRows, err := tx.Query(ctx, `SELECT l.id::text, l.depth,
			(SELECT count(*) FROM iam.units u WHERE u.entity_id=l.entity_id AND u.level_id=l.id)
			FROM iam.org_pattern_levels l WHERE l.entity_id=$1 AND l.pattern_id=$2 ORDER BY l.depth`, entity, patternID)
		if err != nil {
			return err
		}
		for lRows.Next() {
			var item existingLvl
			if err := lRows.Scan(&item.id, &item.depth, &item.used); err != nil {
				lRows.Close()
				return err
			}
			existingByDepth[item.depth] = item
			existingByID[item.id] = item
		}
		lRows.Close()
		if err := lRows.Err(); err != nil {
			return err
		}

		// Tentukan pemetaan level lama ke level baru sebelum menulis agar pelanggaran
		// relasi unit mengembalikan 409 lebih dulu dan tidak melanggar constraint depth 1–10.
		matchFor := make([]string, len(payload.Levels))
		keptIDs := make(map[string]bool)
		for i, lvl := range payload.Levels {
			matchID := ""
			if lvl.ID != "" {
				if _, ok := existingByID[lvl.ID]; ok {
					matchID = lvl.ID
				}
			}
			if matchID == "" {
				if ex, ok := existingByDepth[lvl.Depth]; ok && !keptIDs[ex.id] {
					matchID = ex.id
				}
			}
			if matchID != "" {
				ex := existingByID[matchID]
				if ex.depth != lvl.Depth {
					if ex.used > 0 {
						return conflict(fmt.Sprintf("Urutan level kedalaman %d tidak dapat dipindah karena masih digunakan oleh %d struktur.", ex.depth, ex.used))
					}
					// Level tak terpakai yang berpindah kedalaman akan dihapus lalu dibuat ulang.
					matchID = ""
				} else {
					keptIDs[matchID] = true
				}
			}
			matchFor[i] = matchID
		}

		for id, ex := range existingByID {
			if keptIDs[id] {
				continue
			}
			if ex.used > 0 {
				return conflict(fmt.Sprintf("Level kedalaman %d masih digunakan oleh %d struktur sehingga tidak dapat dihapus.", ex.depth, ex.used))
			}
		}
		for id := range existingByID {
			if !keptIDs[id] {
				if _, err := tx.Exec(ctx, "DELETE FROM iam.org_pattern_levels WHERE entity_id=$1 AND id=$2", entity, id); err != nil {
					return err
				}
			}
		}

		// Geser sementara kode level yang dipertahankan agar pertukaran kode antar-level tidak bentrok unik.
		if _, err := tx.Exec(ctx, `UPDATE iam.org_pattern_levels
			SET code='tmp-'||substr(replace(id::text,'-',''),1,20)
			WHERE entity_id=$1 AND pattern_id=$2`, entity, patternID); err != nil {
			return err
		}

		updated.Name = payload.Name
		updated.Description = payload.Description
		updated.Active = active
		updated.Levels = make([]orgLevelDTO, 0, len(payload.Levels))

		for i, lvl := range payload.Levels {
			rawSchema, err := json.Marshal(lvl.AttributeSchema)
			if err != nil {
				return err
			}
			if matchFor[i] != "" {
				if _, err := tx.Exec(ctx, `UPDATE iam.org_pattern_levels
					SET code=$3, name=$4, attribute_schema=$5, updated_at=now()
					WHERE entity_id=$1 AND id=$2`,
					entity, matchFor[i], lvl.Code, lvl.Name, rawSchema); err != nil {
					return err
				}
				lvl.ID = matchFor[i]
			} else {
				var newID string
				if err := tx.QueryRow(ctx, `INSERT INTO iam.org_pattern_levels
					(entity_id, pattern_id, depth, code, name, attribute_schema)
					VALUES ($1,$2,$3,$4,$5,$6) RETURNING id::text`,
					entity, patternID, lvl.Depth, lvl.Code, lvl.Name, rawSchema).Scan(&newID); err != nil {
					return err
				}
				lvl.ID = newID
			}
			updated.Levels = append(updated.Levels, lvl)
		}
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.units WHERE entity_id=$1 AND pattern_id=$2", entity, patternID).Scan(&updated.StructureCount); err != nil {
			return err
		}
		return recordRBACAudit(ctx, tx, entity, user, "pattern:update", "org_pattern", updated.ID,
			fmt.Sprintf("Memperbarui pola organisasi '%s' (%d level)", updated.Name, len(updated.Levels)),
			map[string]any{"code": updated.Code, "active": updated.Active, "levels": len(updated.Levels)})
	})
	if err != nil {
		handleRBACError(w, "update org pattern", err)
		return
	}
	respond(w, http.StatusOK, updated)
}

func (s *server) rbacDeletePattern(w http.ResponseWriter, r *http.Request, user actor) {
	entity, patternID := r.PathValue("entity"), r.PathValue("pattern")
	if !validID(entity) || !validID(patternID) {
		fail(w, http.StatusBadRequest, "ID entitas atau pola tidak valid.")
		return
	}
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManagePatterns {
			return forbidden("Hanya pengelola entitas yang dapat menghapus pola organisasi.")
		}
		var name string
		if err := tx.QueryRow(ctx, "SELECT name FROM iam.org_patterns WHERE entity_id=$1 AND id=$2", entity, patternID).Scan(&name); errors.Is(err, pgx.ErrNoRows) {
			return notFound("Pola organisasi tidak ditemukan.")
		} else if err != nil {
			return err
		}
		var used int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.units WHERE entity_id=$1 AND pattern_id=$2", entity, patternID).Scan(&used); err != nil {
			return err
		}
		if used > 0 {
			return conflict(fmt.Sprintf("Pola '%s' masih digunakan oleh %d struktur organisasi.", name, used))
		}
		if _, err := tx.Exec(ctx, "DELETE FROM iam.org_patterns WHERE entity_id=$1 AND id=$2", entity, patternID); err != nil {
			return err
		}
		return recordRBACAudit(ctx, tx, entity, user, "pattern:delete", "org_pattern", patternID,
			fmt.Sprintf("Menghapus pola organisasi '%s'", name), nil)
	})
	if err != nil {
		handleRBACError(w, "delete org pattern", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- Struktur Organisasi & Atribut ---

type structureDTO struct {
	ID              string            `json:"id"`
	Name            string            `json:"name"`
	Code            string            `json:"code,omitempty"`
	ParentUnitID    string            `json:"parent_unit_id,omitempty"`
	PatternID       string            `json:"pattern_id,omitempty"`
	PatternName     string            `json:"pattern_name,omitempty"`
	LevelID         string            `json:"level_id,omitempty"`
	LevelName       string            `json:"level_name,omitempty"`
	LevelDepth      int               `json:"level_depth"`
	Attributes      map[string]string `json:"attributes"`
	Active          bool              `json:"active"`
	ChildCount      int               `json:"child_count"`
	AssignmentCount int               `json:"assignment_count"`
	Path            []string          `json:"path"`
	UpdatedAt       time.Time         `json:"updated_at"`
}

type structurePayload struct {
	Name         string            `json:"name"`
	Code         string            `json:"code"`
	ParentUnitID string            `json:"parent_unit_id"`
	PatternID    string            `json:"pattern_id"`
	LevelID      string            `json:"level_id"`
	Attributes   map[string]string `json:"attributes"`
	Active       *bool             `json:"active,omitempty"`
}

func validateStructurePayload(input *structurePayload) error {
	input.Name = strings.TrimSpace(input.Name)
	input.Code = strings.TrimSpace(input.Code)
	input.ParentUnitID = strings.TrimSpace(input.ParentUnitID)
	input.PatternID = strings.TrimSpace(input.PatternID)
	input.LevelID = strings.TrimSpace(input.LevelID)
	if len(input.Name) < 2 || len(input.Name) > 120 {
		return badRequest("Nama struktur wajib 2–120 karakter.")
	}
	if input.Code != "" && !unitCodePattern.MatchString(input.Code) {
		return badRequest("Kode struktur wajib 2–48 karakter huruf/angka/titik/hubung/garis bawah.")
	}
	if input.ParentUnitID != "" && !validID(input.ParentUnitID) {
		return badRequest("ID struktur induk tidak valid.")
	}
	if (input.PatternID == "") != (input.LevelID == "") {
		return badRequest("Pola organisasi dan level sub organisasi harus dipilih berpasangan.")
	}
	if input.PatternID != "" && (!validID(input.PatternID) || !validID(input.LevelID)) {
		return badRequest("ID pola atau level tidak valid.")
	}
	if len(input.Attributes) > 30 {
		return badRequest("Maksimal 30 atribut per struktur.")
	}
	cleanAttrs := make(map[string]string, len(input.Attributes))
	for k, v := range input.Attributes {
		key := strings.TrimSpace(k)
		val := strings.TrimSpace(v)
		if !customAttrKeyPat.MatchString(key) {
			return badRequest(fmt.Sprintf("Nama kunci atribut '%s' tidak valid.", key))
		}
		if len(val) > 500 {
			return badRequest(fmt.Sprintf("Nilai atribut '%s' maksimal 500 karakter.", key))
		}
		if val != "" {
			cleanAttrs[key] = val
		}
	}
	input.Attributes = cleanAttrs
	return nil
}

func validateStructureHierarchyTx(ctx context.Context, tx pgx.Tx, entity, selfID string, input structurePayload) error {
	var levelDepth int
	var rawSchema []byte
	if input.PatternID != "" {
		err := tx.QueryRow(ctx, `SELECT l.depth, l.attribute_schema
			FROM iam.org_pattern_levels l
			JOIN iam.org_patterns p ON p.entity_id=l.entity_id AND p.id=l.pattern_id
			WHERE l.entity_id=$1 AND l.pattern_id=$2 AND l.id=$3`, entity, input.PatternID, input.LevelID).Scan(&levelDepth, &rawSchema)
		if errors.Is(err, pgx.ErrNoRows) {
			return badRequest("Kombinasi pola dan level sub organisasi tidak ditemukan.")
		}
		if err != nil {
			return err
		}
		var schema []attrSchemaItem
		if json.Unmarshal(rawSchema, &schema) == nil {
			for _, field := range schema {
				if field.Required && strings.TrimSpace(input.Attributes[field.Key]) == "" {
					return badRequest(fmt.Sprintf("Atribut wajib '%s' harus diisi untuk level ini.", field.Label))
				}
			}
		}
		if levelDepth == 1 && input.ParentUnitID != "" {
			return badRequest("Struktur level 1 merupakan tingkat teratas sehingga tidak boleh memiliki induk.")
		}
		if levelDepth > 1 && input.ParentUnitID == "" {
			return badRequest(fmt.Sprintf("Struktur level %d wajib memilih struktur induk dari level %d.", levelDepth, levelDepth-1))
		}
	}
	if input.ParentUnitID != "" {
		if selfID != "" && input.ParentUnitID == selfID {
			return badRequest("Struktur tidak dapat menjadi induk bagi dirinya sendiri.")
		}
		var parentPattern string
		var parentDepth int
		var parentActive bool
		err := tx.QueryRow(ctx, `SELECT coalesce(u.pattern_id::text,''), coalesce(l.depth,0), u.active
			FROM iam.units u
			LEFT JOIN iam.org_pattern_levels l ON l.entity_id=u.entity_id AND l.id=u.level_id
			WHERE u.entity_id=$1 AND u.id=$2`, entity, input.ParentUnitID).Scan(&parentPattern, &parentDepth, &parentActive)
		if errors.Is(err, pgx.ErrNoRows) {
			return badRequest("Struktur induk tidak ditemukan.")
		}
		if err != nil {
			return err
		}
		if !parentActive {
			return conflict("Struktur induk sedang nonaktif.")
		}
		if input.PatternID != "" {
			if parentPattern != input.PatternID || parentDepth != levelDepth-1 {
				return badRequest(fmt.Sprintf("Induk harus berasal dari pola yang sama pada level %d.", levelDepth-1))
			}
		}
		// Anti-siklus: pastikan selfID bukan leluhur dari ParentUnitID.
		if selfID != "" {
			var cycle bool
			err := tx.QueryRow(ctx, `WITH RECURSIVE anc AS (
				SELECT id, parent_unit_id, 0 AS d FROM iam.units WHERE entity_id=$1 AND id=$2
				UNION ALL
				SELECT p.id, p.parent_unit_id, anc.d + 1 FROM iam.units p JOIN anc ON p.id=anc.parent_unit_id
				WHERE p.entity_id=$1 AND anc.d < 15
			) SELECT EXISTS (SELECT 1 FROM anc WHERE id=$3)`, entity, input.ParentUnitID, selfID).Scan(&cycle)
			if err != nil {
				return err
			}
			if cycle {
				return badRequest("Perpindahan induk ditolak karena membentuk siklus hierarki.")
			}
		}
	}
	return nil
}

func loadStructuresTx(ctx context.Context, tx pgx.Tx, entity string) ([]structureDTO, error) {
	rows, err := tx.Query(ctx, `SELECT u.id::text, u.name, coalesce(u.code,''), coalesce(u.parent_unit_id::text,''),
		coalesce(u.pattern_id::text,''), coalesce(p.name,''), coalesce(u.level_id::text,''), coalesce(l.name,''),
		coalesce(l.depth, 0), u.attributes, u.active, u.updated_at,
		(SELECT count(*) FROM iam.units c WHERE c.entity_id=u.entity_id AND c.parent_unit_id=u.id),
		(SELECT count(*) FROM iam.assignments a WHERE a.entity_id=u.entity_id AND a.unit_id=u.id)
		FROM iam.units u
		LEFT JOIN iam.org_patterns p ON p.entity_id=u.entity_id AND p.id=u.pattern_id
		LEFT JOIN iam.org_pattern_levels l ON l.entity_id=u.entity_id AND l.id=u.level_id
		WHERE u.entity_id=$1
		ORDER BY coalesce(l.depth, 0), u.name, u.id`, entity)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]structureDTO, 0)
	byID := make(map[string]structureDTO)
	for rows.Next() {
		var item structureDTO
		var rawAttrs []byte
		if err := rows.Scan(&item.ID, &item.Name, &item.Code, &item.ParentUnitID,
			&item.PatternID, &item.PatternName, &item.LevelID, &item.LevelName,
			&item.LevelDepth, &rawAttrs, &item.Active, &item.UpdatedAt,
			&item.ChildCount, &item.AssignmentCount); err != nil {
			return nil, err
		}
		item.Attributes = make(map[string]string)
		_ = json.Unmarshal(rawAttrs, &item.Attributes)
		byID[item.ID] = item
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range items {
		path := []string{items[i].Name}
		curr := items[i].ParentUnitID
		for guard := 0; curr != "" && guard < 12; guard++ {
			parent, ok := byID[curr]
			if !ok {
				break
			}
			path = append([]string{parent.Name}, path...)
			curr = parent.ParentUnitID
		}
		items[i].Path = path
	}
	return items, nil
}

func (s *server) rbacListStructures(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var items []structureDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		if _, err := resolveRBACCapabilities(ctx, tx, entity, user.id); err != nil {
			return err
		}
		var err error
		items, err = loadStructuresTx(ctx, tx, entity)
		return err
	})
	if err != nil {
		handleRBACError(w, "list structures", err)
		return
	}
	respond(w, http.StatusOK, items)
}

func (s *server) rbacCreateStructure(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var payload structurePayload
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode structure", err)
		return
	}
	if err := validateStructurePayload(&payload); err != nil {
		handleRBACError(w, "validate structure", err)
		return
	}
	active := true
	if payload.Active != nil {
		active = *payload.Active
	}

	var createdID string
	var items []structureDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageStructures {
			return forbidden("Anda tidak memiliki izin mengelola struktur organisasi.")
		}
		if !caps.IsEntityAdmin && !caps.canManageUnit(payload.ParentUnitID) {
			return forbidden("Manajer unit hanya dapat menambahkan sub-struktur di bawah unit yang dikelolanya.")
		}
		if err := validateStructureHierarchyTx(ctx, tx, entity, "", payload); err != nil {
			return err
		}
		rawAttrs, err := json.Marshal(payload.Attributes)
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO iam.units
			(entity_id, name, code, parent_unit_id, pattern_id, level_id, attributes, active)
			VALUES ($1,$2,nullif($3,''),nullif($4,'')::uuid,nullif($5,'')::uuid,nullif($6,'')::uuid,$7,$8)
			RETURNING id::text`,
			entity, payload.Name, payload.Code, payload.ParentUnitID, payload.PatternID, payload.LevelID, rawAttrs, active).Scan(&createdID); err != nil {
			return err
		}
		if err := recordRBACAudit(ctx, tx, entity, user, "structure:create", "unit", createdID,
			fmt.Sprintf("Menambahkan struktur '%s'", payload.Name),
			map[string]any{"code": payload.Code, "parent_unit_id": payload.ParentUnitID}); err != nil {
			return err
		}
		items, err = loadStructuresTx(ctx, tx, entity)
		return err
	})
	if err != nil {
		handleRBACError(w, "create structure", err)
		return
	}
	for _, item := range items {
		if item.ID == createdID {
			respond(w, http.StatusCreated, item)
			return
		}
	}
	respond(w, http.StatusCreated, map[string]string{"id": createdID})
}

func (s *server) rbacUpdateStructure(w http.ResponseWriter, r *http.Request, user actor) {
	entity, unitID := r.PathValue("entity"), r.PathValue("unit")
	if !validID(entity) || !validID(unitID) {
		fail(w, http.StatusBadRequest, "ID entitas atau struktur tidak valid.")
		return
	}
	var payload structurePayload
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode structure update", err)
		return
	}
	if err := validateStructurePayload(&payload); err != nil {
		handleRBACError(w, "validate structure update", err)
		return
	}
	active := true
	if payload.Active != nil {
		active = *payload.Active
	}

	var items []structureDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageStructures || !caps.canManageUnit(unitID) {
			return forbidden("Anda tidak memiliki izin mengubah struktur ini.")
		}
		if !caps.IsEntityAdmin && payload.ParentUnitID != "" && !caps.canManageUnit(payload.ParentUnitID) {
			return forbidden("Induk baru berada di luar lingkup unit yang Anda kelola.")
		}
		if err := validateStructureHierarchyTx(ctx, tx, entity, unitID, payload); err != nil {
			return err
		}
		if !active {
			var activeChildren int
			if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.units WHERE entity_id=$1 AND parent_unit_id=$2 AND active", entity, unitID).Scan(&activeChildren); err != nil {
				return err
			}
			if activeChildren > 0 {
				return conflict(fmt.Sprintf("Struktur masih memiliki %d sub-struktur aktif. Nonaktifkan sub-struktur terlebih dahulu.", activeChildren))
			}
		}
		rawAttrs, err := json.Marshal(payload.Attributes)
		if err != nil {
			return err
		}
		res, err := tx.Exec(ctx, `UPDATE iam.units
			SET name=$3, code=nullif($4,''), parent_unit_id=nullif($5,'')::uuid,
				pattern_id=nullif($6,'')::uuid, level_id=nullif($7,'')::uuid,
				attributes=$8, active=$9, updated_at=now()
			WHERE entity_id=$1 AND id=$2`,
			entity, unitID, payload.Name, payload.Code, payload.ParentUnitID, payload.PatternID, payload.LevelID, rawAttrs, active)
		if err != nil {
			return err
		}
		if res.RowsAffected() == 0 {
			return notFound("Struktur tidak ditemukan.")
		}
		if err := recordRBACAudit(ctx, tx, entity, user, "structure:update", "unit", unitID,
			fmt.Sprintf("Memperbarui struktur '%s'", payload.Name),
			map[string]any{"code": payload.Code, "active": active}); err != nil {
			return err
		}
		items, err = loadStructuresTx(ctx, tx, entity)
		return err
	})
	if err != nil {
		handleRBACError(w, "update structure", err)
		return
	}
	for _, item := range items {
		if item.ID == unitID {
			respond(w, http.StatusOK, item)
			return
		}
	}
	fail(w, http.StatusNotFound, "Struktur tidak ditemukan.")
}

func (s *server) rbacDeleteStructure(w http.ResponseWriter, r *http.Request, user actor) {
	entity, unitID := r.PathValue("entity"), r.PathValue("unit")
	if !validID(entity) || !validID(unitID) {
		fail(w, http.StatusBadRequest, "ID entitas atau struktur tidak valid.")
		return
	}
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageStructures || !caps.canManageUnit(unitID) {
			return forbidden("Anda tidak memiliki izin menghapus struktur ini.")
		}
		var name string
		if err := tx.QueryRow(ctx, "SELECT name FROM iam.units WHERE entity_id=$1 AND id=$2", entity, unitID).Scan(&name); errors.Is(err, pgx.ErrNoRows) {
			return notFound("Struktur tidak ditemukan.")
		} else if err != nil {
			return err
		}
		var children, assigns int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.units WHERE entity_id=$1 AND parent_unit_id=$2", entity, unitID).Scan(&children); err != nil {
			return err
		}
		if children > 0 {
			return conflict(fmt.Sprintf("Struktur '%s' masih memiliki %d sub-struktur.", name, children))
		}
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.assignments WHERE entity_id=$1 AND unit_id=$2", entity, unitID).Scan(&assigns); err != nil {
			return err
		}
		if assigns > 0 {
			return conflict(fmt.Sprintf("Struktur '%s' masih memiliki %d penugasan pengguna. Cabut penugasan terlebih dahulu.", name, assigns))
		}
		if _, err := tx.Exec(ctx, "DELETE FROM iam.units WHERE entity_id=$1 AND id=$2", entity, unitID); err != nil {
			return err
		}
		return recordRBACAudit(ctx, tx, entity, user, "structure:delete", "unit", unitID,
			fmt.Sprintf("Menghapus struktur '%s'", name), nil)
	})
	if err != nil {
		handleRBACError(w, "delete structure", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- Peran & Matriks Akses ---

type roleDTO struct {
	Code            string    `json:"code"`
	Name            string    `json:"name"`
	Description     string    `json:"description"`
	ScopeType       string    `json:"scope_type"`
	Permissions     []string  `json:"permissions"`
	IsSystem        bool      `json:"is_system"`
	Active          bool      `json:"active"`
	AssignmentCount int       `json:"assignment_count"`
	UpdatedAt       time.Time `json:"updated_at,omitempty"`
}

type rolePayload struct {
	Code        string   `json:"code"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	ScopeType   string   `json:"scope_type"`
	Permissions []string `json:"permissions"`
	Active      *bool    `json:"active,omitempty"`
}

func normalizeAndValidateRole(input *rolePayload, requireCode bool) error {
	if requireCode {
		code := strings.ToUpper(strings.TrimSpace(input.Code))
		if !strings.HasPrefix(code, "ROLE_") {
			code = "ROLE_" + code
		}
		input.Code = code
		if !roleCodePattern.MatchString(input.Code) {
			return badRequest("Kode peran wajib format ROLE_HURUF_ANGKA (2–48 karakter setelah ROLE_).")
		}
		if isSystemRole(input.Code) {
			return conflict("Kode peran bawaan sistem tidak dapat diduplikasi.")
		}
	}
	input.Name = strings.TrimSpace(input.Name)
	input.Description = strings.TrimSpace(input.Description)
	input.ScopeType = strings.ToUpper(strings.TrimSpace(input.ScopeType))
	if len(input.Name) < 2 || len(input.Name) > 100 {
		return badRequest("Nama peran wajib 2–100 karakter.")
	}
	if len(input.Description) > 400 {
		return badRequest("Deskripsi peran maksimal 400 karakter.")
	}
	if !slices.Contains(validScopeTypes, input.ScopeType) {
		return badRequest("Lingkup peran harus ENTITY, UNIT, atau BOTH.")
	}
	cleanPerms := make([]string, 0, len(input.Permissions))
	seen := make(map[string]bool)
	for _, perm := range input.Permissions {
		p := strings.TrimSpace(perm)
		if !knownAction(p) {
			return badRequest(fmt.Sprintf("Kode izin '%s' tidak dikenal.", p))
		}
		if input.ScopeType == "UNIT" && isEntityOnlyPermission(p) {
			return badRequest(fmt.Sprintf("Izin '%s' hanya berlaku untuk peran lingkup ENTITY.", p))
		}
		if !seen[p] {
			seen[p] = true
			cleanPerms = append(cleanPerms, p)
		}
	}
	if len(cleanPerms) == 0 {
		return badRequest("Pilih minimal satu izin untuk peran kustom.")
	}
	sort.Strings(cleanPerms)
	input.Permissions = cleanPerms
	return nil
}

func loadRolesTx(ctx context.Context, tx pgx.Tx, entity string) ([]roleDTO, error) {
	counts := make(map[string]int)
	cRows, err := tx.Query(ctx, "SELECT role, count(*) FROM iam.assignments WHERE entity_id=$1 GROUP BY role", entity)
	if err != nil {
		return nil, err
	}
	for cRows.Next() {
		var code string
		var cnt int
		if err := cRows.Scan(&code, &cnt); err != nil {
			cRows.Close()
			return nil, err
		}
		counts[code] = cnt
	}
	cRows.Close()
	if err := cRows.Err(); err != nil {
		return nil, err
	}

	items := make([]roleDTO, 0, len(systemRoleCatalog)+4)
	for _, sys := range systemRoleCatalog {
		items = append(items, roleDTO{
			Code:            sys.Code,
			Name:            sys.Name,
			Description:     sys.Description,
			ScopeType:       sys.ScopeType,
			Permissions:     allowedPermissions([]string{sys.Code}),
			IsSystem:        true,
			Active:          true,
			AssignmentCount: counts[sys.Code],
		})
	}

	rows, err := tx.Query(ctx, `SELECT code, name, description, scope_type, permissions, is_system, active, updated_at
		FROM iam.role_definitions WHERE entity_id=$1 AND NOT is_system ORDER BY name, code`, entity)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var item roleDTO
		if err := rows.Scan(&item.Code, &item.Name, &item.Description, &item.ScopeType, &item.Permissions, &item.IsSystem, &item.Active, &item.UpdatedAt); err != nil {
			return nil, err
		}
		if item.Permissions == nil {
			item.Permissions = []string{}
		}
		item.AssignmentCount = counts[item.Code]
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *server) rbacListRoles(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var items []roleDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		if _, err := resolveRBACCapabilities(ctx, tx, entity, user.id); err != nil {
			return err
		}
		var err error
		items, err = loadRolesTx(ctx, tx, entity)
		return err
	})
	if err != nil {
		handleRBACError(w, "list roles", err)
		return
	}
	respond(w, http.StatusOK, items)
}

func (s *server) rbacCreateRole(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var payload rolePayload
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode role", err)
		return
	}
	if err := normalizeAndValidateRole(&payload, true); err != nil {
		handleRBACError(w, "validate role", err)
		return
	}
	active := true
	if payload.Active != nil {
		active = *payload.Active
	}

	var created roleDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageRoles {
			return forbidden("Hanya pengelola entitas yang dapat membuat peran kustom.")
		}
		err = tx.QueryRow(ctx, `INSERT INTO iam.role_definitions
			(entity_id, code, name, description, scope_type, permissions, is_system, active)
			VALUES ($1,$2,$3,$4,$5,$6,false,$7)
			RETURNING code, name, description, scope_type, permissions, is_system, active, updated_at`,
			entity, payload.Code, payload.Name, payload.Description, payload.ScopeType, payload.Permissions, active).
			Scan(&created.Code, &created.Name, &created.Description, &created.ScopeType, &created.Permissions, &created.IsSystem, &created.Active, &created.UpdatedAt)
		if err != nil {
			return err
		}
		return recordRBACAudit(ctx, tx, entity, user, "role:create", "role", created.Code,
			fmt.Sprintf("Membuat peran kustom '%s' (%s)", created.Name, created.Code),
			map[string]any{"scope_type": created.ScopeType, "permissions": len(created.Permissions)})
	})
	if err != nil {
		handleRBACError(w, "create role", err)
		return
	}
	respond(w, http.StatusCreated, created)
}

func (s *server) rbacUpdateRole(w http.ResponseWriter, r *http.Request, user actor) {
	entity, code := r.PathValue("entity"), strings.ToUpper(strings.TrimSpace(r.PathValue("code")))
	if !validID(entity) || !roleCodePattern.MatchString(code) {
		fail(w, http.StatusBadRequest, "ID entitas atau kode peran tidak valid.")
		return
	}
	if isSystemRole(code) {
		fail(w, http.StatusBadRequest, "Peran bawaan sistem dilindungi agar kompatibilitas tetap terjaga. Buat peran kustom baru untuk kombinasi izin berbeda.")
		return
	}
	var payload rolePayload
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode role update", err)
		return
	}
	if err := normalizeAndValidateRole(&payload, false); err != nil {
		handleRBACError(w, "validate role update", err)
		return
	}
	active := true
	if payload.Active != nil {
		active = *payload.Active
	}

	var updated roleDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageRoles {
			return forbidden("Hanya pengelola entitas yang dapat mengubah peran kustom.")
		}
		// Cek kompatibilitas penugasan eksisting bila scope_type dipersempit.
		if payload.ScopeType == "ENTITY" {
			var unitAssigns int
			if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.assignments WHERE entity_id=$1 AND role=$2 AND unit_id IS NOT NULL", entity, code).Scan(&unitAssigns); err != nil {
				return err
			}
			if unitAssigns > 0 {
				return conflict("Peran masih ditugaskan pada lingkup unit sehingga tidak dapat diubah menjadi ENTITY saja.")
			}
		}
		if payload.ScopeType == "UNIT" {
			var entityAssigns int
			if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.assignments WHERE entity_id=$1 AND role=$2 AND unit_id IS NULL", entity, code).Scan(&entityAssigns); err != nil {
				return err
			}
			if entityAssigns > 0 {
				return conflict("Peran masih ditugaskan pada lingkup entitas sehingga tidak dapat diubah menjadi UNIT saja.")
			}
		}
		err = tx.QueryRow(ctx, `UPDATE iam.role_definitions
			SET name=$3, description=$4, scope_type=$5, permissions=$6, active=$7, updated_at=now()
			WHERE entity_id=$1 AND code=$2 AND NOT is_system
			RETURNING code, name, description, scope_type, permissions, is_system, active, updated_at`,
			entity, code, payload.Name, payload.Description, payload.ScopeType, payload.Permissions, active).
			Scan(&updated.Code, &updated.Name, &updated.Description, &updated.ScopeType, &updated.Permissions, &updated.IsSystem, &updated.Active, &updated.UpdatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound("Peran kustom tidak ditemukan.")
		}
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.assignments WHERE entity_id=$1 AND role=$2", entity, code).Scan(&updated.AssignmentCount); err != nil {
			return err
		}
		return recordRBACAudit(ctx, tx, entity, user, "role:update", "role", updated.Code,
			fmt.Sprintf("Memperbarui peran kustom '%s'", updated.Name),
			map[string]any{"scope_type": updated.ScopeType, "active": updated.Active, "permissions": len(updated.Permissions)})
	})
	if err != nil {
		handleRBACError(w, "update role", err)
		return
	}
	respond(w, http.StatusOK, updated)
}

func (s *server) rbacDeleteRole(w http.ResponseWriter, r *http.Request, user actor) {
	entity, code := r.PathValue("entity"), strings.ToUpper(strings.TrimSpace(r.PathValue("code")))
	if !validID(entity) || !roleCodePattern.MatchString(code) {
		fail(w, http.StatusBadRequest, "ID entitas atau kode peran tidak valid.")
		return
	}
	if isSystemRole(code) {
		fail(w, http.StatusBadRequest, "Peran bawaan sistem tidak dapat dihapus.")
		return
	}
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageRoles {
			return forbidden("Hanya pengelola entitas yang dapat menghapus peran kustom.")
		}
		var name string
		if err := tx.QueryRow(ctx, "SELECT name FROM iam.role_definitions WHERE entity_id=$1 AND code=$2 AND NOT is_system", entity, code).Scan(&name); errors.Is(err, pgx.ErrNoRows) {
			return notFound("Peran kustom tidak ditemukan.")
		} else if err != nil {
			return err
		}
		var assigns int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM iam.assignments WHERE entity_id=$1 AND role=$2", entity, code).Scan(&assigns); err != nil {
			return err
		}
		if assigns > 0 {
			return conflict(fmt.Sprintf("Peran '%s' masih digunakan oleh %d penugasan pengguna.", name, assigns))
		}
		if _, err := tx.Exec(ctx, "DELETE FROM iam.role_definitions WHERE entity_id=$1 AND code=$2 AND NOT is_system", entity, code); err != nil {
			return err
		}
		return recordRBACAudit(ctx, tx, entity, user, "role:delete", "role", code,
			fmt.Sprintf("Menghapus peran kustom '%s' (%s)", name, code), nil)
	})
	if err != nil {
		handleRBACError(w, "delete role", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
