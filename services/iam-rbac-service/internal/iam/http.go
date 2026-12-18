package iam

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const sessionCookie = "__Host-td_session"

var (
	idPattern  = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
	otpPattern = regexp.MustCompile(`^[0-9]{6}$`)
	errDenied  = errors.New("permission denied")
)

func validID(value string) bool { return idPattern.MatchString(value) }

type server struct {
	pool          *pgxpool.Pool
	credentials   Credentials
	profileCipher *ProfileCipher
	origin        string
	serviceKey    string
	attempts      attemptLimiter
}

type attempt struct {
	until time.Time
	count int
}

type attemptLimiter struct {
	sync.Mutex
	accounts  map[[32]byte]attempt
	lastSweep time.Time
}

func (limiter *attemptLimiter) allow(email string, now time.Time) bool {
	limiter.Lock()
	defer limiter.Unlock()
	if now.Sub(limiter.lastSweep) >= time.Minute {
		for key, record := range limiter.accounts {
			if !now.Before(record.until) {
				delete(limiter.accounts, key)
			}
		}
		limiter.lastSweep = now
	}
	key := sha256.Sum256([]byte(email))
	record, exists := limiter.accounts[key]
	if !exists && len(limiter.accounts) >= 4096 {
		return false
	}
	if !now.Before(record.until) {
		record = attempt{until: now.Add(5 * time.Minute)}
	}
	if record.count >= 6 {
		return false
	}
	record.count++
	limiter.accounts[key] = record
	return true
}

func NewHandler(pool *pgxpool.Pool, credentials Credentials, origin, serviceKey string, profileCipher ...*ProfileCipher) (http.Handler, error) {
	if len(serviceKey) < 32 {
		return nil, errors.New("form service key must be at least 32 bytes")
	}
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("invalid IAM public origin")
	}
	loopback := slices.Contains([]string{"127.0.0.1", "localhost", "::1"}, u.Hostname())
	if u.Scheme != "https" && !(u.Scheme == "http" && loopback) {
		return nil, errors.New("IAM public origin must use HTTPS outside loopback")
	}
	var pc *ProfileCipher
	if len(profileCipher) > 0 {
		pc = profileCipher[0]
	}
	app := &server{pool: pool, credentials: credentials, profileCipher: pc, origin: origin, serviceKey: serviceKey,
		attempts: attemptLimiter{accounts: make(map[[32]byte]attempt)}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health/ready", app.ready)
	mux.HandleFunc("POST /login", app.login)
	mux.HandleFunc("POST /logout", app.logout)
	mux.HandleFunc("GET /session", app.authenticated(app.session))
	mux.HandleFunc("GET /account/profile", app.authenticated(app.selfProfile))
	mux.HandleFunc("PATCH /account/profile", app.authenticated(app.updateSelfProfile))
	mux.HandleFunc("POST /account/password", app.authenticated(app.changeSelfPassword))
	mux.HandleFunc("GET /entities", app.authenticated(app.entities))
	mux.HandleFunc("GET /entities/{entity}/units", app.authenticated(app.units))
	mux.HandleFunc("GET /entities/{entity}/access", app.authenticated(app.access))
	app.registerRBACRoutes(mux)
	mux.HandleFunc("GET /internal/entities/{entity}/form-access", app.formService(app.formAccess))
	mux.HandleFunc("GET /internal/entities/{entity}/form-oversight", app.formService(app.organizationScope("form:oversight:list")))
	mux.HandleFunc("GET /internal/entities/{entity}/analytics-scope", app.formService(app.organizationScope("analytics:account:view")))
	mux.HandleFunc("GET /internal/entities/{entity}/form-subjects", app.formService(app.formSubjects))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		// Seluruh metode mutasi browser wajib menyertakan header Origin yang sama untuk mencegah CSRF.
		if isMutatingMethod(r.Method) && r.Header.Get("Origin") != app.origin {
			fail(w, http.StatusForbidden, "Asal permintaan ditolak.")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		mux.ServeHTTP(w, r.WithContext(ctx))
	}), nil
}

func isMutatingMethod(method string) bool {
	return method == http.MethodPost || method == http.MethodPut || method == http.MethodPatch || method == http.MethodDelete
}

func respond(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func fail(w http.ResponseWriter, status int, message string) {
	respond(w, status, map[string]string{"error": message})
}

func unavailable(w http.ResponseWriter, operation string) {
	log.Printf("IAM operation failed: %s", operation)
	fail(w, http.StatusServiceUnavailable, "Layanan sementara tidak tersedia.")
}

func (s *server) ready(w http.ResponseWriter, r *http.Request) {
	check, cancel := context.WithTimeout(r.Context(), time.Second)
	defer cancel()
	var migrated bool
	err := s.pool.QueryRow(check, "SELECT EXISTS (SELECT 1 FROM iam.schema_migrations WHERE version = 7)").Scan(&migrated)
	if err != nil || !migrated {
		http.Error(w, "IAM is not ready", http.StatusServiceUnavailable)
		return
	}
	_, _ = io.WriteString(w, "ok\n")
}

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	var request struct{ Email, Password, Code string }
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mediaType != "application/json" {
		fail(w, http.StatusUnsupportedMediaType, "Gunakan permintaan JSON.")
		return
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&request) != nil || decoder.Decode(new(any)) != io.EOF {
		fail(w, http.StatusBadRequest, "Data masuk tidak valid.")
		return
	}
	email, valid := normalizedEmail(request.Email)
	if !valid || len(request.Password) > 256 || !otpPattern.MatchString(request.Code) {
		fail(w, http.StatusBadRequest, "Periksa email, kata sandi, dan kode enam digit.")
		return
	}
	now := time.Now()
	if !s.attempts.allow(email, now) {
		w.Header().Set("Retry-After", "300")
		fail(w, http.StatusTooManyRequests, "Terlalu banyak percobaan. Coba lagi dalam lima menit.")
		return
	}

	var id string
	salt, digest := make([]byte, 16), make([]byte, 32)
	var encrypted []byte
	ctx := r.Context()
	err := s.pool.QueryRow(ctx, `SELECT id::text,password_salt,password_hash,totp_encrypted
		FROM iam.accounts WHERE email=$1 AND enabled`, email).Scan(&id, &salt, &digest, &encrypted)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		unavailable(w, "read account")
		return
	}
	// Akun tak dikenal menjalankan derivasi yang sama untuk mengurangi enumerasi lewat waktu respons.
	if subtle.ConstantTimeCompare(passwordHash(request.Password, salt), digest) != 1 || id == "" {
		fail(w, http.StatusUnauthorized, "Email, kata sandi, atau kode autentikator tidak valid.")
		return
	}
	secret, err := s.credentials.aead.Open(nil, nil, encrypted, []byte(email))
	if err != nil {
		unavailable(w, "read MFA credential")
		return
	}
	step, valid := totpStep(secret, request.Code, now)
	if !valid {
		fail(w, http.StatusUnauthorized, "Email, kata sandi, atau kode autentikator tidak valid.")
		return
	}

	var randomToken [32]byte
	rand.Read(randomToken[:])
	token := base64.RawURLEncoding.EncodeToString(randomToken[:])
	hash := sha256.Sum256([]byte(token))
	expires := now.Add(sessionLifetime)
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Jika kredensial berubah saat verifikasi berjalan, login lama tidak boleh membuka sesi baru.
		result, err := tx.Exec(ctx, `UPDATE iam.accounts SET last_totp_step=$2
			WHERE id=$1 AND enabled AND last_totp_step < $2 AND password_hash=$3 AND totp_encrypted=$4`, id, step, digest, encrypted)
		if err != nil {
			return err
		}
		if result.RowsAffected() != 1 {
			return errDenied
		}
		if _, err := tx.Exec(ctx, "DELETE FROM iam.sessions WHERE account_id=$1 AND expires_at <= now()", id); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO iam.sessions (token_hash,account_id,expires_at) VALUES ($1,$2,$3)", hash[:], id, expires)
		return err
	})
	if errors.Is(err, errDenied) {
		fail(w, http.StatusUnauthorized, "Email, kata sandi, atau kode autentikator tidak valid.")
		return
	}
	if err != nil {
		unavailable(w, "create session")
		return
	}
	http.SetCookie(w, authCookie(token, expires, int(sessionLifetime.Seconds())))
	respond(w, http.StatusOK, map[string]string{"email": email})
}

func authCookie(value string, expires time.Time, maxAge int) *http.Cookie {
	return &http.Cookie{Name: sessionCookie, Value: value, Path: "/", HttpOnly: true, Secure: true,
		SameSite: http.SameSiteStrictMode, Expires: expires, MaxAge: maxAge}
}

func requestToken(r *http.Request) (hash [32]byte, ok bool) {
	cookie, err := r.Cookie(sessionCookie)
	if err != nil || len(cookie.Value) != base64.RawURLEncoding.EncodedLen(32) {
		return hash, false
	}
	return sha256.Sum256([]byte(cookie.Value)), true
}

func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	if hash, ok := requestToken(r); ok {
		if _, err := s.pool.Exec(r.Context(), "DELETE FROM iam.sessions WHERE token_hash=$1", hash[:]); err != nil {
			unavailable(w, "delete session")
			return
		}
	}
	http.SetCookie(w, authCookie("", time.Unix(0, 0), -1))
	w.WriteHeader(http.StatusNoContent)
}

type actor struct{ id, email string }

func (s *server) authenticated(next func(http.ResponseWriter, *http.Request, actor)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		hash, ok := requestToken(r)
		if !ok {
			fail(w, http.StatusUnauthorized, "Masuk untuk melanjutkan.")
			return
		}
		var user actor
		err := s.pool.QueryRow(r.Context(), `SELECT a.id::text,a.email FROM iam.sessions s
			JOIN iam.accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at > now() AND a.enabled`, hash[:]).
			Scan(&user.id, &user.email)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			fail(w, http.StatusUnauthorized, "Sesi sudah berakhir. Silakan masuk kembali.")
		case err != nil:
			unavailable(w, "read session")
		default:
			next(w, r, user)
		}
	}
}

func (s *server) session(w http.ResponseWriter, _ *http.Request, user actor) {
	respond(w, http.StatusOK, map[string]string{"email": user.email})
}

func (s *server) scoped(ctx context.Context, user actor, entity string, run func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// true membatasi konteks pada transaksi, termasuk ketika koneksi kembali ke pool.
		if _, err := tx.Exec(ctx, "SELECT set_config('td.actor_id',$1,true), set_config('td.entity_id',$2,true)", user.id, entity); err != nil {
			return err
		}
		return run(tx)
	})
}

type listedEntity struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Category string `json:"category,omitempty"`
}

func (s *server) entities(w http.ResponseWriter, r *http.Request, user actor) {
	items := make([]listedEntity, 0)
	ctx := r.Context()
	err := s.scoped(ctx, user, "", func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, "SELECT id::text,name,coalesce(category,'') FROM iam.entities ORDER BY name,id")
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item listedEntity
			if err := rows.Scan(&item.ID, &item.Name, &item.Category); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	if err != nil {
		unavailable(w, "list entities")
		return
	}
	respond(w, http.StatusOK, items)
}

type listedUnit struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	ParentUnitID string `json:"parent_unit_id,omitempty"`
	Code         string `json:"code,omitempty"`
	LevelName    string `json:"level_name,omitempty"`
	PatternName  string `json:"pattern_name,omitempty"`
}

func (s *server) units(w http.ResponseWriter, r *http.Request, user actor) {
	entity := r.PathValue("entity")
	if !validID(entity) {
		fail(w, http.StatusBadRequest, "ID entitas tidak valid.")
		return
	}
	items := make([]listedUnit, 0)
	ctx := r.Context()
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		var exists bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM iam.entities WHERE id=$1)", entity).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return errDenied
		}
		rows, err := tx.Query(ctx, `SELECT u.id::text, u.name, coalesce(u.parent_unit_id::text,''), coalesce(u.code,''),
			coalesce(l.name,''), coalesce(p.name,'')
			FROM iam.units u
			LEFT JOIN iam.org_pattern_levels l ON l.entity_id=u.entity_id AND l.id=u.level_id
			LEFT JOIN iam.org_patterns p ON p.entity_id=u.entity_id AND p.id=u.pattern_id
			WHERE u.entity_id=$1 AND u.active
			ORDER BY coalesce(l.depth, 0), u.name, u.id`, entity)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item listedUnit
			if err := rows.Scan(&item.ID, &item.Name, &item.ParentUnitID, &item.Code, &item.LevelName, &item.PatternName); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	if errors.Is(err, errDenied) {
		fail(w, http.StatusForbidden, "Akses ditolak.")
	} else if err != nil {
		unavailable(w, "list units")
	} else {
		respond(w, http.StatusOK, items)
	}
}

func (s *server) access(w http.ResponseWriter, r *http.Request, user actor) {
	entity, unit := r.PathValue("entity"), r.URL.Query().Get("unit")
	action := strings.TrimSpace(r.URL.Query().Get("action"))
	if !validID(entity) || (unit != "" && !validID(unit)) {
		fail(w, http.StatusBadRequest, "ID lingkup tidak valid.")
		return
	}
	if action != "" && !knownAction(action) {
		fail(w, http.StatusBadRequest, "Kode izin tidak dikenal.")
		return
	}
	activeRoles, permissions, err := s.scopeAccess(r.Context(), user, entity, unit)
	switch {
	case errors.Is(err, errDenied):
		fail(w, http.StatusForbidden, "Akses ditolak.")
	case err != nil:
		unavailable(w, "evaluate access")
	case len(activeRoles) == 0 || (action != "" && !slices.Contains(permissions, action)):
		fail(w, http.StatusForbidden, "Akses ditolak.")
	default:
		respond(w, http.StatusOK, map[string][]string{"roles": activeRoles, "permissions": permissions})
	}
}

// scopeAccess mengevaluasi peran milik aktor sendiri pada lingkup entitas atau unit,
// termasuk pewarisan peran manajer pada sub-struktur turunan dan izin peran kustom aktif.
func (s *server) scopeAccess(ctx context.Context, user actor, entity, unit string) ([]string, []string, error) {
	activeRoles := make([]string, 0)
	customPerms := make(map[string][]string)
	err := s.scoped(ctx, user, entity, func(tx pgx.Tx) error {
		if unit != "" {
			var visible bool
			err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM iam.units WHERE entity_id=$1 AND id=$2 AND active)", entity, unit).Scan(&visible)
			if err != nil {
				return err
			}
			if !visible {
				return errDenied
			}
		}
		// Wajib menyertakan account_id=$3 agar kebijakan RLS admin pada iam.assignments
		// tidak pernah mencampur peran milik akun lain ke sesi aktor saat ini.
		rows, err := tx.Query(ctx, `
			WITH RECURSIVE ancestors AS (
				SELECT u.id, u.parent_unit_id, 0 AS dist
				FROM iam.units u
				WHERE u.entity_id=$1 AND u.active AND $2 <> '' AND u.id=nullif($2,'')::uuid
				UNION ALL
				SELECT p.id, p.parent_unit_id, a.dist + 1
				FROM iam.units p
				JOIN ancestors a ON p.id = a.parent_unit_id
				WHERE p.entity_id=$1 AND p.active AND a.dist < 10
			)
			SELECT DISTINCT a.role, coalesce(rd.permissions, ARRAY[]::text[])
			FROM iam.assignments a
			LEFT JOIN iam.role_definitions rd
			  ON rd.entity_id=a.entity_id AND rd.code=a.role AND rd.active
			WHERE a.entity_id=$1
			  AND a.account_id=$3
			  AND (
				a.unit_id IS NULL
				OR ($2 <> '' AND a.unit_id = nullif($2,'')::uuid)
				OR (
					$2 <> '' AND a.unit_id IN (SELECT id FROM ancestors WHERE dist > 0)
					AND (
						a.role = 'ROLE_UNIT_MANAGER'
						OR (rd.permissions IS NOT NULL AND rd.permissions && ARRAY['rbac:role:assign','iam:structure:manage','iam:user:manage'])
					)
				)
			  )
			ORDER BY a.role`, entity, unit, user.id)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var role string
			var perms []string
			if err := rows.Scan(&role, &perms); err != nil {
				return err
			}
			if !slices.Contains(activeRoles, role) {
				activeRoles = append(activeRoles, role)
			}
			if len(perms) > 0 {
				customPerms[role] = perms
			}
		}
		return rows.Err()
	})
	if err != nil {
		return nil, nil, err
	}
	return activeRoles, allowedPermissionsWithCustom(activeRoles, customPerms), nil
}

func (s *server) formAccess(w http.ResponseWriter, r *http.Request, user actor) {
	entity, unit := r.PathValue("entity"), r.URL.Query().Get("unit")
	if !validID(entity) || (unit != "" && !validID(unit)) {
		fail(w, http.StatusBadRequest, "ID lingkup tidak valid.")
		return
	}
	activeRoles, permissions, err := s.scopeAccess(r.Context(), user, entity, unit)
	switch {
	case errors.Is(err, errDenied), err == nil && len(activeRoles) == 0:
		fail(w, http.StatusForbidden, "Akses ditolak.")
	case err != nil:
		unavailable(w, "evaluate form access")
	default:
		respond(w, http.StatusOK, map[string]any{
			"actor_id": user.id, "roles": activeRoles, "permissions": permissions,
		})
	}
}
