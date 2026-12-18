package iam

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type userAssignmentDTO struct {
	Role     string `json:"role"`
	RoleName string `json:"role_name"`
	UnitID   string `json:"unit_id,omitempty"`
	UnitName string `json:"unit_name,omitempty"`
}

type rbacUserDTO struct {
	ID             string              `json:"id"`
	Email          string              `json:"email"`
	Enabled        bool                `json:"enabled"`
	FullName       string              `json:"full_name"`
	EmployeeID     string              `json:"employee_id"`
	HasEmployeeID  bool                `json:"has_employee_id"`
	JobTitle       string              `json:"job_title"`
	Phone          string              `json:"phone"`
	HasPhone       bool                `json:"has_phone"`
	Notes          string              `json:"notes"`
	ActiveSessions int                 `json:"active_sessions"`
	Assignments    []userAssignmentDTO `json:"assignments"`
	CreatedAt      time.Time           `json:"created_at"`
	SystemAccess   bool                `json:"system_access"`
	Manageable     bool                `json:"manageable"`
}

// maskEmployeeID menyamarkan NIP/ID pegawai secara deterministik sesuai kontrak PDP §4.5
// agar daftar pengguna default tidak menampilkan data pribadi pegawai secara terbuka.
func maskEmployeeID(value string) string {
	v := strings.TrimSpace(value)
	if v == "" {
		return ""
	}
	runes := []rune(v)
	if len(runes) <= 6 {
		return "****"
	}
	stars := len(runes) - 8
	if stars < 4 {
		stars = 4
	}
	return string(runes[:4]) + strings.Repeat("*", stars) + string(runes[len(runes)-4:])
}

// maskPhone menyamarkan nomor kontak kerja pada tampilan daftar default.
func maskPhone(value string) string {
	v := strings.TrimSpace(value)
	if v == "" {
		return ""
	}
	runes := []rune(v)
	if len(runes) <= 8 {
		return "****"
	}
	return string(runes[:4]) + "****" + string(runes[len(runes)-4:])
}

type assignmentRequest struct {
	AccountID string `json:"account_id"`
	Role      string `json:"role"`
	UnitID    string `json:"unit_id"`
}

type initialUserAssignment struct {
	Role   string `json:"role"`
	UnitID string `json:"unit_id"`
}

type initialUserAccess struct {
	Mode   string `json:"mode"`
	Role   string `json:"role,omitempty"`
	UnitID string `json:"unit_id,omitempty"`
}

type createUserPayload struct {
	Email       string                  `json:"email"`
	Password    string                  `json:"password"`
	FullName    string                  `json:"full_name"`
	EmployeeID  string                  `json:"employee_id"`
	JobTitle    string                  `json:"job_title"`
	Phone       string                  `json:"phone"`
	Notes       string                  `json:"notes"`
	Assignments []initialUserAssignment `json:"assignments"`
	Access      *initialUserAccess      `json:"access,omitempty"`
}

func prepareInitialAccess(payload *createUserPayload) (bool, error) {
	if payload.Access == nil {
		return false, nil // Klien lama tetap mengirim assignments eksplisit.
	}
	if payload.Assignments != nil {
		return false, badRequest("Gunakan satu pilihan akses awal.")
	}
	access := *payload.Access
	access.UnitID = strings.TrimSpace(access.UnitID)
	switch access.Mode {
	case "ORGANIZATION":
		if access.Role != "" {
			return false, badRequest("Akses Organisasi memasang peran Anggota secara otomatis.")
		}
		payload.Assignments = []initialUserAssignment{{Role: member, UnitID: access.UnitID}}
		return false, nil
	case "SYSTEM":
		if access.Role != superAdmin || access.UnitID != "" {
			return false, badRequest("Akses Sistem memerlukan peran Administrator Sistem tanpa unit.")
		}
		return true, nil
	default:
		return false, badRequest("Pilih Akses Organisasi atau Akses Sistem.")
	}
}

type updateUserPayload struct {
	FullName   string `json:"full_name"`
	EmployeeID string `json:"employee_id"`
	JobTitle   string `json:"job_title"`
	Phone      string `json:"phone"`
	Notes      string `json:"notes"`
}

type roleLookup struct {
	code        string
	name        string
	scopeType   string
	permissions []string
	isSystem    bool
	active      bool
}

func resolveRoleTx(ctx context.Context, tx pgx.Tx, entity, code string) (roleLookup, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if sys, ok := systemRoleMeta(code); ok {
		return roleLookup{
			code: sys.Code, name: sys.Name, scopeType: sys.ScopeType,
			permissions: sys.Permissions, isSystem: true, active: true,
		}, nil
	}
	var r roleLookup
	err := tx.QueryRow(ctx, `SELECT code, name, scope_type, permissions, is_system, active
		FROM iam.role_definitions WHERE entity_id=$1 AND code=$2`, entity, code).
		Scan(&r.code, &r.name, &r.scopeType, &r.permissions, &r.isSystem, &r.active)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, badRequest(fmt.Sprintf("Peran '%s' tidak ditemukan pada entitas ini.", code))
	}
	return r, err
}

func roleHasEntityOnlyPerms(perms []string) bool {
	for _, p := range perms {
		if isEntityOnlyPermission(p) {
			return true
		}
	}
	return false
}

// validateAssignmentAuthority mencegah eskalasi hak oleh manajer unit maupun penugasan lintas lingkup.
func validateAssignmentAuthority(ctx context.Context, tx pgx.Tx, entity string, caps rbacCapabilities, roleCode, unitID string) (roleLookup, error) {
	role, err := resolveRoleTx(ctx, tx, entity, roleCode)
	if err != nil {
		return role, err
	}
	if !role.active {
		return role, conflict(fmt.Sprintf("Peran '%s' sedang nonaktif.", role.name))
	}
	if role.code == superAdmin {
		var allowed bool
		if err := tx.QueryRow(ctx, "SELECT iam.actor_has_entity_role($1,ARRAY['ROLE_SUPER_ADMIN'])", entity).Scan(&allowed); err != nil {
			return role, err
		}
		if !allowed {
			return role, forbidden("Hanya Administrator Sistem pada entitas ini yang dapat memberikan peran tersebut.")
		}
	}
	unitID = strings.TrimSpace(unitID)
	if unitID != "" && !validID(unitID) {
		return role, badRequest("ID struktur/unit tidak valid.")
	}
	if role.scopeType == "ENTITY" && unitID != "" {
		return role, badRequest(fmt.Sprintf("Peran '%s' hanya berlaku pada lingkup entitas (tanpa unit).", role.name))
	}
	if role.scopeType == "UNIT" && unitID == "" {
		return role, badRequest(fmt.Sprintf("Peran '%s' wajib memilih struktur/unit tertentu.", role.name))
	}
	if !caps.IsEntityAdmin {
		if unitID == "" {
			return role, forbidden("Hanya pengelola entitas yang dapat memberikan peran lingkup entitas.")
		}
		if role.code == superAdmin || role.code == owner || role.scopeType == "ENTITY" || roleHasEntityOnlyPerms(role.permissions) {
			return role, forbidden("Manajer unit tidak dapat menugaskan peran administratif tingkat entitas.")
		}
		if !caps.canManageUnit(unitID) {
			return role, forbidden("Struktur tujuan berada di luar lingkup unit yang Anda kelola.")
		}
	}
	if unitID != "" {
		var active bool
		err := tx.QueryRow(ctx, "SELECT active FROM iam.units WHERE entity_id=$1 AND id=$2", entity, unitID).Scan(&active)
		if errors.Is(err, pgx.ErrNoRows) {
			return role, badRequest("Struktur/unit tidak ditemukan pada entitas ini.")
		}
		if err != nil {
			return role, err
		}
		if !active {
			return role, conflict("Struktur/unit sedang nonaktif sehingga tidak dapat menerima penugasan baru.")
		}
	}
	return role, nil
}

// ensureEntityUserManageable memastikan akun target berada di entitas aktif dan
// tidak dapat diubah oleh manajer unit bila akun target memegang peran admin entitas.
func ensureEntityUserManageable(ctx context.Context, tx pgx.Tx, entity, targetAccountID string, caps rbacCapabilities) (string, error) {
	var email string
	var systemTargetAllowed bool
	err := tx.QueryRow(ctx, `SELECT a.email, iam.actor_can_manage_system_target(a.id) FROM iam.entity_accounts ea
		JOIN iam.accounts a ON a.id=ea.account_id
		WHERE ea.entity_id=$1 AND ea.account_id=$2`, entity, targetAccountID).Scan(&email, &systemTargetAllowed)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", notFound("Pengguna tidak ditemukan pada entitas ini.")
	}
	if err != nil {
		return "", err
	}
	if !systemTargetAllowed {
		return "", forbidden("Akun dengan akses seluruh sistem hanya dapat dikelola oleh administrator sistem yang berwenang.")
	}
	if caps.IsEntityAdmin {
		return email, nil
	}
	// Manajer unit tidak boleh mengelola akun yang memegang peran lingkup entitas
	// atau akun yang tidak memiliki keterkaitan dengan unit kelolaannya.
	var hasEntityRole bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM iam.assignments
		WHERE entity_id=$1 AND account_id=$2 AND unit_id IS NULL)`, entity, targetAccountID).Scan(&hasEntityRole); err != nil {
		return "", err
	}
	if hasEntityRole {
		return "", forbidden("Akun dengan peran lingkup entitas hanya dapat dikelola oleh pengelola entitas.")
	}
	var inManaged bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (
		SELECT 1 FROM iam.assignments a
		WHERE a.entity_id=$1 AND a.account_id=$2 AND a.unit_id IN (SELECT iam.actor_managed_unit_ids($1))
	) OR EXISTS (
		SELECT 1 FROM iam.entity_accounts ea
		WHERE ea.entity_id=$1 AND ea.account_id=$2 AND ea.created_by=nullif(current_setting('td.actor_id',true),'')::uuid
	)`, entity, targetAccountID).Scan(&inManaged); err != nil {
		return "", err
	}
	if !inManaged {
		return "", forbidden("Pengguna berada di luar lingkup unit yang Anda kelola.")
	}
	return email, nil
}

// countOtherActiveEntityAdmins mencegah penguncian entitas (lockout) bila admin terakhir
// dinonaktifkan atau dicabut peran adminnya.
func countOtherActiveEntityAdmins(ctx context.Context, tx pgx.Tx, entity, excludeAccountID string) (int, error) {
	var count int
	err := tx.QueryRow(ctx, `SELECT count(DISTINCT a.account_id)
		FROM iam.assignments a
		JOIN iam.accounts acc ON acc.id=a.account_id
		WHERE a.entity_id=$1 AND acc.enabled
		  AND a.unit_id IS NULL
		  AND a.role IN ('ROLE_SUPER_ADMIN', 'ROLE_ENTITY_OWNER')
		  AND a.account_id <> $2`, entity, excludeAccountID).Scan(&count)
	return count, err
}

func validateProfileFields(fullName, employeeID, jobTitle, phone, notes *string) error {
	*fullName = strings.TrimSpace(*fullName)
	*employeeID = strings.TrimSpace(*employeeID)
	*jobTitle = strings.TrimSpace(*jobTitle)
	*phone = strings.TrimSpace(*phone)
	*notes = strings.TrimSpace(*notes)
	if len(*fullName) > 120 {
		return badRequest("Nama lengkap maksimal 120 karakter.")
	}
	if len(*employeeID) > 40 {
		return badRequest("NIP / ID pegawai maksimal 40 karakter.")
	}
	if len(*jobTitle) > 120 {
		return badRequest("Jabatan maksimal 120 karakter.")
	}
	if len(*phone) > 32 {
		return badRequest("Nomor kontak maksimal 32 karakter.")
	}
	if len(*notes) > 400 {
		return badRequest("Catatan maksimal 400 karakter.")
	}
	return nil
}

func loadUsersTx(ctx context.Context, tx pgx.Tx, entity string, caps rbacCapabilities) ([]rbacUserDTO, error) {
	roleNames := make(map[string]string)
	for _, sys := range systemRoleCatalog {
		roleNames[sys.Code] = sys.Name
	}
	rnRows, err := tx.Query(ctx, "SELECT code, name FROM iam.role_definitions WHERE entity_id=$1", entity)
	if err != nil {
		return nil, err
	}
	for rnRows.Next() {
		var code, name string
		if err := rnRows.Scan(&code, &name); err != nil {
			rnRows.Close()
			return nil, err
		}
		roleNames[code] = name
	}
	rnRows.Close()
	if err := rnRows.Err(); err != nil {
		return nil, err
	}

	query := `SELECT a.id::text, a.email, a.enabled,
		coalesce(p.full_name,''),
		coalesce(nullif(p.employee_id_masked,''), p.employee_id, ''),
		(coalesce(p.employee_id_enc,'') <> '' OR coalesce(p.employee_id,'') <> ''),
		coalesce(p.job_title,''),
		coalesce(nullif(p.phone_masked,''), p.phone, ''),
		(coalesce(p.phone_enc,'') <> '' OR coalesce(p.phone,'') <> ''),
		coalesce(p.notes,''), ea.created_at,
		(SELECT count(*) FROM iam.sessions s WHERE s.account_id=a.id AND s.expires_at > now()),
		iam.is_system_account(a.id),iam.actor_can_manage_system_target(a.id)
		FROM iam.entity_accounts ea
		JOIN iam.accounts a ON a.id=ea.account_id
		LEFT JOIN iam.account_profiles p ON p.account_id=a.id
		WHERE ea.entity_id=$1`
	if !caps.IsEntityAdmin {
		query += ` AND (
			EXISTS (SELECT 1 FROM iam.assignments m WHERE m.entity_id=$1 AND m.account_id=a.id AND m.unit_id IN (SELECT iam.actor_managed_unit_ids($1)))
			OR ea.created_by=nullif(current_setting('td.actor_id',true),'')::uuid
		)`
	}
	// Gunakan kolasi pg_c_utf8 + C agar urutan daftar pengguna identik lintas libc (Debian) dan ICU (Alpine).
	query += ` ORDER BY lower(coalesce(nullif(p.full_name,''), a.email) COLLATE pg_catalog.pg_c_utf8) COLLATE "C", a.email COLLATE "C"`

	rows, err := tx.Query(ctx, query, entity)
	if err != nil {
		return nil, err
	}
	users := make([]rbacUserDTO, 0)
	byID := make(map[string]int)
	for rows.Next() {
		var u rbacUserDTO
		var rawEmployeeID, rawPhone string
		if err := rows.Scan(&u.ID, &u.Email, &u.Enabled, &u.FullName, &rawEmployeeID, &u.HasEmployeeID,
			&u.JobTitle, &rawPhone, &u.HasPhone, &u.Notes, &u.CreatedAt, &u.ActiveSessions, &u.SystemAccess, &u.Manageable); err != nil {
			rows.Close()
			return nil, err
		}
		// Gunakan nilai masked tersimpan bila sudah mengandung ****; bila masih data lama, samarkan di sini.
		if strings.Contains(rawEmployeeID, "****") {
			u.EmployeeID = rawEmployeeID
		} else {
			u.EmployeeID = maskEmployeeID(rawEmployeeID)
		}
		if strings.Contains(rawPhone, "****") {
			u.Phone = rawPhone
		} else {
			u.Phone = maskPhone(rawPhone)
		}
		u.Assignments = make([]userAssignmentDTO, 0)
		byID[u.ID] = len(users)
		users = append(users, u)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	aRows, err := tx.Query(ctx, `SELECT a.account_id::text, a.role, coalesce(a.unit_id::text,''), coalesce(u.name,'')
		FROM iam.assignments a
		LEFT JOIN iam.units u ON u.entity_id=a.entity_id AND u.id=a.unit_id
		WHERE a.entity_id=$1
		ORDER BY a.role, coalesce(u.name,'')`, entity)
	if err != nil {
		return nil, err
	}
	defer aRows.Close()
	for aRows.Next() {
		var accID string
		var item userAssignmentDTO
		if err := aRows.Scan(&accID, &item.Role, &item.UnitID, &item.UnitName); err != nil {
			return nil, err
		}
		if name, ok := roleNames[item.Role]; ok {
			item.RoleName = name
		} else {
			item.RoleName = item.Role
		}
		if idx, ok := byID[accID]; ok {
			users[idx].Assignments = append(users[idx].Assignments, item)
		}
	}
	return users, aRows.Err()
}

func (s *server) rbacListUsers(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var items []rbacUserDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		items, err = loadUsersTx(ctx, tx, entity, caps)
		return err
	})
	if err != nil {
		handleRBACError(w, "list rbac users", err)
		return
	}
	respond(w, http.StatusOK, items)
}

func (s *server) rbacCreateUser(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var payload createUserPayload
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode create user", err)
		return
	}
	email, ok := normalizedEmail(payload.Email)
	if !ok {
		fail(w, http.StatusBadRequest, "Alamat email tidak valid.")
		return
	}
	if len(payload.Password) < 12 || len(payload.Password) > 256 {
		fail(w, http.StatusBadRequest, "Kata sandi wajib 12 hingga 256 karakter.")
		return
	}
	if err := validateProfileFields(&payload.FullName, &payload.EmployeeID, &payload.JobTitle, &payload.Phone, &payload.Notes); err != nil {
		handleRBACError(w, "validate profile", err)
		return
	}
	if len(payload.FullName) < 2 {
		fail(w, http.StatusBadRequest, "Nama lengkap pengguna wajib diisi (minimal 2 karakter).")
		return
	}
	if len(payload.Assignments) > 10 {
		fail(w, http.StatusBadRequest, "Maksimal 10 penugasan awal saat membuat akun.")
		return
	}
	systemAccess, err := prepareInitialAccess(&payload)
	if err != nil {
		handleRBACError(w, "validate initial access", err)
		return
	}
	seed, err := generateTOTPSecret()
	if err != nil {
		unavailable(w, "generate TOTP secret")
		return
	}
	salt, digest, encrypted, err := s.credentials.prepare(email, payload.Password, seed)
	if err != nil {
		fail(w, http.StatusBadRequest, "Kredensial awal tidak memenuhi syarat keamanan.")
		return
	}

	var createdID string
	var createdUser rbacUserDTO
	ctx := r.Context()
	err = s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageUsers {
			return forbidden("Anda tidak memiliki izin menambahkan pengguna.")
		}
		if systemAccess && !caps.CanManageSystem {
			return forbidden("Anda tidak memiliki izin memberikan Akses Sistem.")
		}
		if !systemAccess && !caps.IsEntityAdmin && len(payload.Assignments) == 0 {
			return badRequest("Manajer unit wajib menentukan minimal satu penugasan peran pada unit kelolaannya.")
		}

		// Validasi semua penugasan awal sebelum membuat akun.
		for i := range payload.Assignments {
			payload.Assignments[i].Role = strings.ToUpper(strings.TrimSpace(payload.Assignments[i].Role))
			payload.Assignments[i].UnitID = strings.TrimSpace(payload.Assignments[i].UnitID)
			if _, err := validateAssignmentAuthority(ctx, tx, entity, caps, payload.Assignments[i].Role, payload.Assignments[i].UnitID); err != nil {
				return err
			}
		}

		err = tx.QueryRow(ctx, `INSERT INTO iam.accounts (email, password_salt, password_hash, totp_encrypted)
			VALUES ($1,$2,$3,$4) RETURNING id::text`, email, salt, digest, encrypted).Scan(&createdID)
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				return conflict("Alamat email tersebut sudah terdaftar pada sistem.")
			}
			return err
		}
		// Enkripsi AES-256-GCM + AAD per-akun untuk NIP & kontak; kolom plaintext dibiarkan kosong.
		empEnc, empMask, empBlind := "", "", ""
		phoneEnc, phoneMask, phoneBlind := "", "", ""
		if payload.EmployeeID != "" {
			if empEnc, err = s.profileCipher.Seal(createdID, "employee_id", payload.EmployeeID); err != nil {
				return err
			}
			empMask = maskEmployeeID(payload.EmployeeID)
			empBlind = s.profileCipher.BlindHash("employee_id", payload.EmployeeID)
		}
		if payload.Phone != "" {
			if phoneEnc, err = s.profileCipher.Seal(createdID, "phone", payload.Phone); err != nil {
				return err
			}
			phoneMask = maskPhone(payload.Phone)
			phoneBlind = s.profileCipher.BlindHash("phone", payload.Phone)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO iam.account_profiles
			(account_id, full_name, employee_id, employee_id_enc, employee_id_masked, employee_id_blind,
			 job_title, phone, phone_enc, phone_masked, phone_blind, notes, created_by)
			VALUES ($1,$2,'',$3,$4,$5,$6,'',$7,$8,$9,$10,$11)
			ON CONFLICT (account_id) DO UPDATE SET
				full_name=EXCLUDED.full_name,
				employee_id='', employee_id_enc=EXCLUDED.employee_id_enc,
				employee_id_masked=EXCLUDED.employee_id_masked, employee_id_blind=EXCLUDED.employee_id_blind,
				job_title=EXCLUDED.job_title,
				phone='', phone_enc=EXCLUDED.phone_enc,
				phone_masked=EXCLUDED.phone_masked, phone_blind=EXCLUDED.phone_blind,
				notes=EXCLUDED.notes, created_by=EXCLUDED.created_by, updated_at=now()`,
			createdID, payload.FullName, empEnc, empMask, empBlind, payload.JobTitle,
			phoneEnc, phoneMask, phoneBlind, payload.Notes, user.id); err != nil {
			return err
		}
		if systemAccess {
			var granted bool
			if err := tx.QueryRow(ctx, "SELECT iam.grant_initial_system_admin($1)", createdID).Scan(&granted); err != nil {
				return err
			}
			if !granted {
				return forbidden("Kewenangan Akses Sistem berubah. Muat ulang daftar pengguna.")
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO iam.entity_accounts (entity_id, account_id, created_by)
			VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, entity, createdID, user.id); err != nil {
			return err
		}
		for _, a := range payload.Assignments {
			if _, err := tx.Exec(ctx, `INSERT INTO iam.assignments (account_id, entity_id, unit_id, role)
				VALUES ($1,$2,nullif($3,'')::uuid,$4) ON CONFLICT DO NOTHING`,
				createdID, entity, a.UnitID, a.Role); err != nil {
				return err
			}
		}
		if err := recordRBACAudit(ctx, tx, entity, user, "user:create", "account", createdID,
			fmt.Sprintf("Membuat akun pengguna '%s' (%s)", payload.FullName, email),
			map[string]any{"email": email, "initial_assignments": len(payload.Assignments), "system_access": systemAccess}); err != nil {
			return err
		}
		users, err := loadUsersTx(ctx, tx, entity, caps)
		if err != nil {
			return err
		}
		for _, item := range users {
			if item.ID == createdID {
				createdUser = item
				break
			}
		}
		return nil
	})
	if err != nil {
		handleRBACError(w, "create rbac user", err)
		return
	}
	// Secret TOTP hanya dikembalikan sekali saat pembuatan akun agar pengguna dapat mendaftarkannya
	// ke aplikasi autentikator. Tidak pernah dicatat pada log audit maupun log server.
	respond(w, http.StatusCreated, map[string]any{
		"user":        createdUser,
		"mfa_secret":  seed,
		"otpauth_uri": totpOTPAuthURI(email, seed),
	})
}

func (s *server) rbacUpdateUser(w http.ResponseWriter, r *http.Request, user actor) {
	entity, targetID := r.PathValue("entity"), r.PathValue("user")
	if !validID(entity) || !validID(targetID) {
		fail(w, http.StatusBadRequest, "ID entitas atau pengguna tidak valid.")
		return
	}
	var payload updateUserPayload
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode update user", err)
		return
	}
	if err := validateProfileFields(&payload.FullName, &payload.EmployeeID, &payload.JobTitle, &payload.Phone, &payload.Notes); err != nil {
		handleRBACError(w, "validate profile update", err)
		return
	}
	var updated rbacUserDTO
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageUsers {
			return forbidden("Anda tidak memiliki izin mengubah profil pengguna.")
		}
		email, err := ensureEntityUserManageable(ctx, tx, entity, targetID, caps)
		if err != nil {
			return err
		}
		// Pertahankan ciphertext/masked/blind asli jika klien mengirim kembali preview tersamar (mengandung ****).
		var curEmpPlain, curEmpEnc, curEmpMask, curEmpBlind string
		var curPhPlain, curPhEnc, curPhMask, curPhBlind string
		_ = tx.QueryRow(ctx, `SELECT coalesce(employee_id,''), coalesce(employee_id_enc,''), coalesce(employee_id_masked,''), coalesce(employee_id_blind,''),
			coalesce(phone,''), coalesce(phone_enc,''), coalesce(phone_masked,''), coalesce(phone_blind,'')
			FROM iam.account_profiles WHERE account_id=$1`, targetID).
			Scan(&curEmpPlain, &curEmpEnc, &curEmpMask, &curEmpBlind, &curPhPlain, &curPhEnc, &curPhMask, &curPhBlind)

		empEnc, empMask, empBlind := "", "", ""
		if strings.Contains(payload.EmployeeID, "****") {
			if curEmpEnc != "" {
				empEnc, empMask, empBlind = curEmpEnc, curEmpMask, curEmpBlind
			} else if curEmpPlain != "" {
				if empEnc, err = s.profileCipher.Seal(targetID, "employee_id", curEmpPlain); err != nil {
					return err
				}
				empMask = maskEmployeeID(curEmpPlain)
				empBlind = s.profileCipher.BlindHash("employee_id", curEmpPlain)
			}
		} else if payload.EmployeeID != "" {
			if empEnc, err = s.profileCipher.Seal(targetID, "employee_id", payload.EmployeeID); err != nil {
				return err
			}
			empMask = maskEmployeeID(payload.EmployeeID)
			empBlind = s.profileCipher.BlindHash("employee_id", payload.EmployeeID)
		}

		phEnc, phMask, phBlind := "", "", ""
		if strings.Contains(payload.Phone, "****") {
			if curPhEnc != "" {
				phEnc, phMask, phBlind = curPhEnc, curPhMask, curPhBlind
			} else if curPhPlain != "" {
				if phEnc, err = s.profileCipher.Seal(targetID, "phone", curPhPlain); err != nil {
					return err
				}
				phMask = maskPhone(curPhPlain)
				phBlind = s.profileCipher.BlindHash("phone", curPhPlain)
			}
		} else if payload.Phone != "" {
			if phEnc, err = s.profileCipher.Seal(targetID, "phone", payload.Phone); err != nil {
				return err
			}
			phMask = maskPhone(payload.Phone)
			phBlind = s.profileCipher.BlindHash("phone", payload.Phone)
		}

		if _, err := tx.Exec(ctx, `INSERT INTO iam.account_profiles
			(account_id, full_name, employee_id, employee_id_enc, employee_id_masked, employee_id_blind,
			 job_title, phone, phone_enc, phone_masked, phone_blind, notes)
			VALUES ($1,$2,'',$3,$4,$5,$6,'',$7,$8,$9,$10)
			ON CONFLICT (account_id) DO UPDATE SET
				full_name=EXCLUDED.full_name,
				employee_id='', employee_id_enc=EXCLUDED.employee_id_enc,
				employee_id_masked=EXCLUDED.employee_id_masked, employee_id_blind=EXCLUDED.employee_id_blind,
				job_title=EXCLUDED.job_title,
				phone='', phone_enc=EXCLUDED.phone_enc,
				phone_masked=EXCLUDED.phone_masked, phone_blind=EXCLUDED.phone_blind,
				notes=EXCLUDED.notes, updated_at=now()`,
			targetID, payload.FullName, empEnc, empMask, empBlind, payload.JobTitle,
			phEnc, phMask, phBlind, payload.Notes); err != nil {
			return err
		}
		if err := recordRBACAudit(ctx, tx, entity, user, "user:update", "account", targetID,
			fmt.Sprintf("Memperbarui profil pengguna %s", email),
			map[string]any{"full_name": payload.FullName, "job_title": payload.JobTitle}); err != nil {
			return err
		}
		users, err := loadUsersTx(ctx, tx, entity, caps)
		if err != nil {
			return err
		}
		for _, item := range users {
			if item.ID == targetID {
				updated = item
				break
			}
		}
		return nil
	})
	if err != nil {
		handleRBACError(w, "update rbac user", err)
		return
	}
	respond(w, http.StatusOK, updated)
}

func (s *server) rbacSetUserStatus(w http.ResponseWriter, r *http.Request, user actor) {
	entity, targetID := r.PathValue("entity"), r.PathValue("user")
	if !validID(entity) || !validID(targetID) {
		fail(w, http.StatusBadRequest, "ID entitas atau pengguna tidak valid.")
		return
	}
	var payload struct {
		Enabled bool `json:"enabled"`
	}
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode user status", err)
		return
	}
	if !payload.Enabled && targetID == user.id {
		fail(w, http.StatusConflict, "Anda tidak dapat menonaktifkan akun yang sedang Anda gunakan.")
		return
	}
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageUsers {
			return forbidden("Anda tidak memiliki izin mengubah status akun.")
		}
		email, err := ensureEntityUserManageable(ctx, tx, entity, targetID, caps)
		if err != nil {
			return err
		}
		if !payload.Enabled {
			// Serialisasi dengan pemberian akses global dan perubahan status akun sistem.
			if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(120227)"); err != nil {
				return err
			}
			var lastSystemAdmin bool
			if err := tx.QueryRow(ctx, "SELECT iam.is_system_account($1) AND NOT iam.other_enabled_system_admin($1)", targetID).Scan(&lastSystemAdmin); err != nil {
				return err
			}
			if lastSystemAdmin {
				return conflict("Tidak dapat menonaktifkan Administrator Sistem aktif terakhir.")
			}
			others, err := countOtherActiveEntityAdmins(ctx, tx, entity, targetID)
			if err != nil {
				return err
			}
			var isAdmin bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM iam.assignments
				WHERE entity_id=$1 AND account_id=$2 AND unit_id IS NULL
				AND role IN ('ROLE_SUPER_ADMIN','ROLE_ENTITY_OWNER'))`, entity, targetID).Scan(&isAdmin); err != nil {
				return err
			}
			if isAdmin && others == 0 {
				return conflict("Tidak dapat menonaktifkan pengelola entitas aktif terakhir.")
			}
		}
		if _, err := tx.Exec(ctx, "UPDATE iam.accounts SET enabled=$2 WHERE id=$1", targetID, payload.Enabled); err != nil {
			return err
		}
		if !payload.Enabled {
			// Cabut seluruh sesi aktif segera saat akun dinonaktifkan.
			if _, err := tx.Exec(ctx, "DELETE FROM iam.sessions WHERE account_id=$1", targetID); err != nil {
				return err
			}
		}
		label := "Mengaktifkan"
		if !payload.Enabled {
			label = "Menonaktifkan"
		}
		return recordRBACAudit(ctx, tx, entity, user, "user:status", "account", targetID,
			fmt.Sprintf("%s akun %s", label, email), map[string]any{"enabled": payload.Enabled})
	})
	if err != nil {
		handleRBACError(w, "set user status", err)
		return
	}
	respond(w, http.StatusOK, map[string]any{"id": targetID, "enabled": payload.Enabled})
}

func (s *server) rbacResetPassword(w http.ResponseWriter, r *http.Request, user actor) {
	entity, targetID := r.PathValue("entity"), r.PathValue("user")
	if !validID(entity) || !validID(targetID) {
		fail(w, http.StatusBadRequest, "ID entitas atau pengguna tidak valid.")
		return
	}
	var payload struct {
		Password string `json:"password"`
	}
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode reset password", err)
		return
	}
	if len(payload.Password) < 12 || len(payload.Password) > 256 {
		fail(w, http.StatusBadRequest, "Kata sandi baru wajib 12 hingga 256 karakter.")
		return
	}
	dummySeed, err := generateTOTPSecret()
	if err != nil {
		unavailable(w, "generate salt")
		return
	}
	ctx := r.Context()
	err = s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageUsers {
			return forbidden("Anda tidak memiliki izin mengatur ulang kata sandi.")
		}
		email, err := ensureEntityUserManageable(ctx, tx, entity, targetID, caps)
		if err != nil {
			return err
		}
		salt, digest, _, err := s.credentials.prepare(email, payload.Password, dummySeed)
		if err != nil {
			return badRequest("Kata sandi tidak memenuhi syarat.")
		}
		if _, err := tx.Exec(ctx, "UPDATE iam.accounts SET password_salt=$2, password_hash=$3 WHERE id=$1", targetID, salt, digest); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM iam.sessions WHERE account_id=$1", targetID); err != nil {
			return err
		}
		return recordRBACAudit(ctx, tx, entity, user, "user:reset_password", "account", targetID,
			fmt.Sprintf("Mengatur ulang kata sandi dan mencabut sesi %s", email), nil)
	})
	if err != nil {
		handleRBACError(w, "reset password", err)
		return
	}
	respond(w, http.StatusOK, map[string]string{"status": "password_updated"})
}

func (s *server) rbacResetMFA(w http.ResponseWriter, r *http.Request, user actor) {
	entity, targetID := r.PathValue("entity"), r.PathValue("user")
	if !validID(entity) || !validID(targetID) {
		fail(w, http.StatusBadRequest, "ID entitas atau pengguna tidak valid.")
		return
	}
	seed, err := generateTOTPSecret()
	if err != nil {
		unavailable(w, "generate TOTP secret")
		return
	}
	var targetEmail string
	ctx := r.Context()
	err = s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageUsers {
			return forbidden("Anda tidak memiliki izin mengatur ulang MFA pengguna.")
		}
		email, err := ensureEntityUserManageable(ctx, tx, entity, targetID, caps)
		if err != nil {
			return err
		}
		targetEmail = email
		_, _, encrypted, err := s.credentials.prepare(email, "placeholder-password-1234", seed)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "UPDATE iam.accounts SET totp_encrypted=$2, last_totp_step=-1 WHERE id=$1", targetID, encrypted); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM iam.sessions WHERE account_id=$1", targetID); err != nil {
			return err
		}
		return recordRBACAudit(ctx, tx, entity, user, "user:reset_mfa", "account", targetID,
			fmt.Sprintf("Mengatur ulang MFA TOTP dan mencabut sesi %s", email), nil)
	})
	if err != nil {
		handleRBACError(w, "reset MFA", err)
		return
	}
	respond(w, http.StatusOK, map[string]string{
		"mfa_secret":  seed,
		"otpauth_uri": totpOTPAuthURI(targetEmail, seed),
	})
}

func (s *server) rbacRevokeSessions(w http.ResponseWriter, r *http.Request, user actor) {
	entity, targetID := r.PathValue("entity"), r.PathValue("user")
	if !validID(entity) || !validID(targetID) {
		fail(w, http.StatusBadRequest, "ID entitas atau pengguna tidak valid.")
		return
	}
	var revoked int64
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanManageUsers {
			return forbidden("Anda tidak memiliki izin mencabut sesi pengguna.")
		}
		email, err := ensureEntityUserManageable(ctx, tx, entity, targetID, caps)
		if err != nil {
			return err
		}
		res, err := tx.Exec(ctx, "DELETE FROM iam.sessions WHERE account_id=$1", targetID)
		if err != nil {
			return err
		}
		revoked = res.RowsAffected()
		return recordRBACAudit(ctx, tx, entity, user, "user:revoke_sessions", "account", targetID,
			fmt.Sprintf("Mencabut %d sesi aktif milik %s", revoked, email), map[string]any{"revoked": revoked})
	})
	if err != nil {
		handleRBACError(w, "revoke sessions", err)
		return
	}
	respond(w, http.StatusOK, map[string]any{"revoked": revoked})
}

// rbacUnmaskUserProfile membuka nilai penuh NIP/kontak hanya untuk aktor berizin PDP
// dengan alasan tertulis yang dicatat di audit log tanpa menyalin plaintext ke log.
func (s *server) rbacUnmaskUserProfile(w http.ResponseWriter, r *http.Request, user actor) {
	entity, targetID := r.PathValue("entity"), r.PathValue("user")
	if !validID(entity) || !validID(targetID) {
		fail(w, http.StatusBadRequest, "ID entitas atau pengguna tidak valid.")
		return
	}
	var payload struct {
		Reason string `json:"reason"`
	}
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode unmask profile", err)
		return
	}
	payload.Reason = strings.TrimSpace(payload.Reason)
	if len(payload.Reason) < 5 || len(payload.Reason) > 300 {
		fail(w, http.StatusBadRequest, "Alasan pembukaan data profil wajib 5 hingga 300 karakter.")
		return
	}
	var empID, phone string
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanUnmaskPDP && !caps.IsEntityAdmin {
			return forbidden("Anda tidak memiliki kapabilitas pdp:responses:unmask untuk membuka data profil sensitif.")
		}
		email, err := ensureEntityUserManageable(ctx, tx, entity, targetID, caps)
		if err != nil {
			return err
		}
		var empPlain, empEnc, phonePlain, phoneEnc string
		if err := tx.QueryRow(ctx, `SELECT coalesce(employee_id,''), coalesce(employee_id_enc,''), coalesce(phone,''), coalesce(phone_enc,'')
			FROM iam.account_profiles WHERE account_id=$1`, targetID).Scan(&empPlain, &empEnc, &phonePlain, &phoneEnc); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if empEnc != "" {
			if empID, err = s.profileCipher.Open(targetID, "employee_id", empEnc); err != nil {
				return err
			}
		} else {
			empID = empPlain
		}
		if phoneEnc != "" {
			if phone, err = s.profileCipher.Open(targetID, "phone", phoneEnc); err != nil {
				return err
			}
		} else {
			phone = phonePlain
		}
		return recordRBACAudit(ctx, tx, entity, user, "user:unmask_profile", "account", targetID,
			fmt.Sprintf("Membuka masking profil (NIP/kontak) untuk %s", email),
			map[string]any{"email": email, "reason": payload.Reason})
	})
	if err != nil {
		handleRBACError(w, "unmask user profile", err)
		return
	}
	respond(w, http.StatusOK, map[string]string{"employee_id": empID, "phone": phone})
}

func (s *server) rbacGrantAssignment(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	var payload assignmentRequest
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode grant assignment", err)
		return
	}
	payload.AccountID = strings.TrimSpace(payload.AccountID)
	payload.Role = strings.ToUpper(strings.TrimSpace(payload.Role))
	payload.UnitID = strings.TrimSpace(payload.UnitID)
	if !validID(payload.AccountID) {
		fail(w, http.StatusBadRequest, "ID pengguna tidak valid.")
		return
	}

	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanAssignRoles {
			return forbidden("Anda tidak memiliki izin memberikan penugasan peran.")
		}
		email, err := ensureEntityUserManageable(ctx, tx, entity, payload.AccountID, caps)
		if err != nil {
			return err
		}
		role, err := validateAssignmentAuthority(ctx, tx, entity, caps, payload.Role, payload.UnitID)
		if err != nil {
			return err
		}
		res, err := tx.Exec(ctx, `INSERT INTO iam.assignments (account_id, entity_id, unit_id, role)
			VALUES ($1,$2,nullif($3,'')::uuid,$4) ON CONFLICT DO NOTHING`,
			payload.AccountID, entity, payload.UnitID, role.code)
		if err != nil {
			return err
		}
		if res.RowsAffected() == 0 {
			return conflict("Pengguna sudah memiliki penugasan peran yang sama pada lingkup tersebut.")
		}
		scopeLabel := "lingkup entitas"
		if payload.UnitID != "" {
			var uName string
			if err := tx.QueryRow(ctx, "SELECT name FROM iam.units WHERE entity_id=$1 AND id=$2", entity, payload.UnitID).Scan(&uName); err == nil {
				scopeLabel = "struktur " + uName
			}
		}
		return recordRBACAudit(ctx, tx, entity, user, "assignment:grant", "assignment", payload.AccountID,
			fmt.Sprintf("Menugaskan %s pada %s untuk %s", role.name, scopeLabel, email),
			map[string]any{"role": role.code, "unit_id": payload.UnitID, "email": email})
	})
	if err != nil {
		handleRBACError(w, "grant assignment", err)
		return
	}
	respond(w, http.StatusCreated, map[string]string{"status": "assigned"})
}

func (s *server) rbacReplaceAssignment(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	var payload struct {
		AccountID string                `json:"account_id"`
		From      initialUserAssignment `json:"from"`
		To        initialUserAssignment `json:"to"`
	}
	if err := decodeJSON(w, r, &payload); err != nil {
		handleRBACError(w, "decode replace assignment", err)
		return
	}
	payload.AccountID = strings.TrimSpace(payload.AccountID)
	for _, assignment := range []*initialUserAssignment{&payload.From, &payload.To} {
		assignment.Role = strings.ToUpper(strings.TrimSpace(assignment.Role))
		assignment.UnitID = strings.TrimSpace(assignment.UnitID)
		if !roleCodePattern.MatchString(assignment.Role) || (assignment.UnitID != "" && !validID(assignment.UnitID)) {
			fail(w, http.StatusBadRequest, "Peran atau unit penugasan tidak valid.")
			return
		}
	}
	if !validID(entity) || !validID(payload.AccountID) || payload.From == payload.To {
		fail(w, http.StatusBadRequest, "Pilih penugasan baru yang berbeda dari penugasan asal.")
		return
	}
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanAssignRoles {
			return forbidden("Anda tidak memiliki izin mengubah penugasan.")
		}
		if _, err := ensureEntityUserManageable(ctx, tx, entity, payload.AccountID, caps); err != nil {
			return err
		}
		if !caps.IsEntityAdmin && (payload.From.UnitID == "" || !caps.canManageUnit(payload.From.UnitID)) {
			return forbidden("Penugasan asal berada di luar lingkup yang Anda kelola.")
		}
		// Pengelola inti tetap memakai alur khusus dengan perlindungan admin terakhir.
		if (payload.From.UnitID == "" && slices.Contains([]string{superAdmin, owner}, payload.From.Role)) ||
			slices.Contains([]string{superAdmin, owner}, payload.To.Role) {
			return forbidden("Gunakan pengelolaan penugasan administrator untuk peran ini.")
		}
		role, err := validateAssignmentAuthority(ctx, tx, entity, caps, payload.To.Role, payload.To.UnitID)
		if err != nil {
			return err
		}
		// Kegagalan pemberian peran baru atau audit mengembalikan penugasan asal.
		deleted, err := tx.Exec(ctx, `DELETE FROM iam.assignments
			WHERE account_id=$1 AND entity_id=$2 AND unit_id IS NOT DISTINCT FROM nullif($3,'')::uuid AND role=$4`,
			payload.AccountID, entity, payload.From.UnitID, payload.From.Role)
		if err != nil {
			return err
		}
		if deleted.RowsAffected() == 0 {
			return conflict("Penugasan asal sudah berubah atau tidak tersedia. Muat ulang daftar pengguna.")
		}
		inserted, err := tx.Exec(ctx, `INSERT INTO iam.assignments (account_id,entity_id,unit_id,role)
			VALUES ($1,$2,nullif($3,'')::uuid,$4) ON CONFLICT DO NOTHING`,
			payload.AccountID, entity, payload.To.UnitID, role.code)
		if err != nil {
			return err
		}
		if inserted.RowsAffected() == 0 {
			return conflict("Pengguna sudah memiliki penugasan tujuan pada lingkup tersebut.")
		}
		return recordRBACAudit(ctx, tx, entity, user, "assignment:replace", "assignment", payload.AccountID,
			fmt.Sprintf("Mengubah penugasan %s menjadi %s", payload.From.Role, role.name),
			map[string]any{"from": payload.From, "to": payload.To})
	})
	if err != nil {
		handleRBACError(w, "replace assignment", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) rbacRevokeAssignment(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	accountID := strings.TrimSpace(r.URL.Query().Get("account_id"))
	roleCode := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("role")))
	unitID := strings.TrimSpace(r.URL.Query().Get("unit_id"))
	if !validID(entity) || !validID(accountID) || !roleCodePattern.MatchString(roleCode) || (unitID != "" && !validID(unitID)) {
		fail(w, http.StatusBadRequest, "Parameter pencabutan penugasan tidak valid.")
		return
	}

	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanAssignRoles {
			return forbidden("Anda tidak memiliki izin mencabut penugasan peran.")
		}
		email, err := ensureEntityUserManageable(ctx, tx, entity, accountID, caps)
		if err != nil {
			return err
		}
		if !caps.IsEntityAdmin {
			if unitID == "" || !caps.canManageUnit(unitID) {
				return forbidden("Manajer unit hanya dapat mencabut penugasan pada unit yang dikelolanya.")
			}
		}
		if unitID == "" && slices.Contains([]string{superAdmin, owner}, roleCode) {
			if roleCode == superAdmin {
				var projected, allowed bool
				if err := tx.QueryRow(ctx, `SELECT iam.is_system_account($2),
					iam.actor_has_entity_role($1,ARRAY['ROLE_SUPER_ADMIN'])`, entity, accountID).Scan(&projected, &allowed); err != nil {
					return err
				}
				if !allowed || projected {
					return forbidden("Penugasan Administrator Sistem ini tidak dapat dicabut dari lingkup entitas.")
				}
			}
			others, err := countOtherActiveEntityAdmins(ctx, tx, entity, accountID)
			if err != nil {
				return err
			}
			// Cek apakah akun target juga masih memegang peran admin entitas lain.
			var otherRoleOnSame int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM iam.assignments
				WHERE entity_id=$1 AND account_id=$2 AND unit_id IS NULL
				AND role IN ('ROLE_SUPER_ADMIN','ROLE_ENTITY_OWNER') AND role <> $3`, entity, accountID, roleCode).Scan(&otherRoleOnSame); err != nil {
				return err
			}
			if others == 0 && otherRoleOnSame == 0 {
				return conflict("Tidak dapat mencabut peran pengelola entitas aktif terakhir.")
			}
		}
		res, err := tx.Exec(ctx, `DELETE FROM iam.assignments
			WHERE account_id=$1 AND entity_id=$2
			  AND unit_id IS NOT DISTINCT FROM nullif($3,'')::uuid
			  AND role=$4`, accountID, entity, unitID, roleCode)
		if err != nil {
			return err
		}
		if res.RowsAffected() == 0 {
			return notFound("Penugasan peran tidak ditemukan.")
		}
		return recordRBACAudit(ctx, tx, entity, user, "assignment:revoke", "assignment", accountID,
			fmt.Sprintf("Mencabut peran %s dari %s", roleCode, email),
			map[string]any{"role": roleCode, "unit_id": unitID, "email": email})
	})
	if err != nil {
		handleRBACError(w, "revoke assignment", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- Audit RBAC ---

type rbacAuditDTO struct {
	ID         string         `json:"id"`
	ActorEmail string         `json:"actor_email"`
	Action     string         `json:"action"`
	TargetType string         `json:"target_type"`
	TargetID   string         `json:"target_id"`
	Summary    string         `json:"summary"`
	Detail     map[string]any `json:"detail"`
	CreatedAt  time.Time      `json:"created_at"`
}

func (s *server) rbacListAudit(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	actionFilter := strings.TrimSpace(r.URL.Query().Get("action"))
	search := strings.TrimSpace(r.URL.Query().Get("q"))
	limit := 50
	if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
		if parsed, err := strconv.Atoi(rawLimit); err == nil && parsed >= 1 && parsed <= 100 {
			limit = parsed
		}
	}
	items := make([]rbacAuditDTO, 0)
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		caps, err := resolveRBACCapabilities(ctx, tx, entity, user.id)
		if err != nil {
			return err
		}
		if !caps.CanReadAudit {
			return forbidden("Anda tidak memiliki izin melihat riwayat audit RBAC.")
		}
		// Normalisasi pencarian memakai tabel Unicode internal PostgreSQL (pg_c_utf8 + NFC + lipat i+U+0307 -> i)
		// agar pencarian audit RBAC identik pada Debian libc dan Alpine ICU tanpa bergantung strings.ToLower Go.
		rows, err := tx.Query(ctx, `SELECT id::text, actor_email, action, target_type, target_id, summary, detail, created_at
			FROM iam.rbac_audit_logs
			WHERE entity_id=$1
			  AND ($2 = '' OR action = $2)
			  AND ($3 = '' OR strpos(
			    normalize(pg_catalog.replace(pg_catalog.lower(normalize(summary || ' ' || actor_email || ' ' || action, NFC) COLLATE pg_catalog.pg_c_utf8) COLLATE pg_catalog."C", U&'i\0307', 'i'), NFC) COLLATE "C",
			    normalize(pg_catalog.replace(pg_catalog.lower(normalize($3, NFC) COLLATE pg_catalog.pg_c_utf8) COLLATE pg_catalog."C", U&'i\0307', 'i'), NFC) COLLATE "C"
			  ) > 0)
			ORDER BY created_at DESC, id DESC
			LIMIT $4`, entity, actionFilter, search, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item rbacAuditDTO
			var rawDetail []byte
			if err := rows.Scan(&item.ID, &item.ActorEmail, &item.Action, &item.TargetType,
				&item.TargetID, &item.Summary, &rawDetail, &item.CreatedAt); err != nil {
				return err
			}
			item.Detail = map[string]any{}
			_ = json.Unmarshal(rawDetail, &item.Detail)
			items = append(items, item)
		}
		return rows.Err()
	})
	if err != nil {
		handleRBACError(w, "list rbac audit", err)
		return
	}
	respond(w, http.StatusOK, items)
}
