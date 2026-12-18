package application

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
)

// R7.2 (E01, E04, U14): Pengelolaan grant konektor terkurasi (Teman Belajar,
// Webhook HTTPS, Google Sheets) dengan scope minimum, pencabutan segera,
// isolasi nol-PII, dan deduplikasi pengiriman idempoten terhadap retry.

type ConnectorGrantRecord struct {
	ID           string     `json:"id"`
	FormID       string     `json:"form_id"`
	ConnectorID  string     `json:"connector_id"`
	Scopes       []string   `json:"scopes"`
	TargetURL    string     `json:"target_url"`
	Status       string     `json:"status"`
	CreatedAt    time.Time  `json:"created_at"`
	RevokedAt    *time.Time `json:"revoked_at,omitempty"`
	RevokeReason string     `json:"revoke_reason,omitempty"`
}

var allowedConnectorScopes = map[string][]string{
	"teman_belajar": {"quiz:results_summary", "certificates:verify"},
	"webhook_https": {"responses:events_non_pii", "quiz:results_summary"},
	"google_sheets": {"sheets:append_versioned"},
}

func validateConnectorTargetURL(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return errors.New("URL tujuan konektor tidak valid.")
	}
	host := strings.ToLower(u.Hostname())
	allowLocal := os.Getenv("ALLOW_LOCAL_CONNECTOR_TEST") == "1"
	if u.Scheme != "https" {
		if !(allowLocal && u.Scheme == "http" && (host == "127.0.0.1" || host == "localhost" || host == "host.docker.internal")) {
			return errors.New("URL konektor wajib HTTPS publik (anti-SSRF).")
		}
		return nil
	}
	if host == "localhost" || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		if allowLocal {
			return nil
		}
		return errors.New("Host internal ditolak kebijakan anti-SSRF.")
	}
	if ip := net.ParseIP(host); ip != nil && (ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast()) {
		return errors.New("Alamat IP privat/loopback ditolak kebijakan anti-SSRF.")
	}
	return nil
}

func grantConnector(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand, input responseQuery) (ConnectorGrantRecord, error) {
	if command.Access != "OWNER" {
		return ConnectorGrantRecord{}, status.Error(codes.PermissionDenied, "Konektor khusus pemilik formulir.")
	}
	cid := strings.ToLower(strings.TrimSpace(input.ConnectorID))
	allowed, ok := allowedConnectorScopes[cid]
	if !ok {
		return ConnectorGrantRecord{}, status.Error(codes.InvalidArgument, "Konektor tidak terdaftar dalam katalog terkurasi Teman Dinamis.")
	}
	if cid == "google_sheets" && strings.TrimSpace(os.Getenv("GOOGLE_SHEETS_OAUTH_CLIENT_ID")) == "" {
		return ConnectorGrantRecord{}, status.Error(codes.FailedPrecondition, "BLOCKED_PROVIDER: Kredensial OAuth Google Sheets belum dikonfigurasi operator.")
	}
	if len(input.Scopes) == 0 || len(input.Scopes) > len(allowed) {
		return ConnectorGrantRecord{}, status.Error(codes.InvalidArgument, "Pilih minimal satu scope konektor yang diizinkan.")
	}
	cleanScopes := []string{}
	for _, sc := range input.Scopes {
		sc = strings.TrimSpace(sc)
		if !slices.Contains(allowed, sc) {
			return ConnectorGrantRecord{}, status.Error(codes.InvalidArgument, "Scope konektor melebihi batas minimum katalog: "+sc)
		}
		if !slices.Contains(cleanScopes, sc) {
			cleanScopes = append(cleanScopes, sc)
		}
	}
	target := strings.TrimSpace(input.TargetURL)
	if cid == "teman_belajar" || cid == "webhook_https" {
		if err := validateConnectorTargetURL(target); err != nil {
			return ConnectorGrantRecord{}, status.Error(codes.InvalidArgument, err.Error())
		}
	}

	grantID := randomID()
	var rec ConnectorGrantRecord
	err := tx.QueryRow(ctx, `INSERT INTO submission.connector_grants(
		id, form_id, entity_id, unit_id, connector_id, scopes, target_url, status, created_by
	) VALUES($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8)
	RETURNING id, form_id, connector_id, scopes, target_url, status, created_at`,
		grantID, command.FormId, command.EntityId, nullable(command.UnitId), cid, cleanScopes, target, command.ActorId).Scan(
		&rec.ID, &rec.FormID, &rec.ConnectorID, &rec.Scopes, &rec.TargetURL, &rec.Status, &rec.CreatedAt)
	return rec, err
}

func listConnectorGrants(ctx context.Context, tx pgx.Tx, formID string) (map[string]any, error) {
	rows, err := tx.Query(ctx, `SELECT id, form_id, connector_id, scopes, target_url, status, created_at, revoked_at, revoke_reason
		FROM submission.connector_grants WHERE form_id=$1 ORDER BY created_at DESC LIMIT 50`, formID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []ConnectorGrantRecord{}
	for rows.Next() {
		var r ConnectorGrantRecord
		if err := rows.Scan(&r.ID, &r.FormID, &r.ConnectorID, &r.Scopes, &r.TargetURL, &r.Status, &r.CreatedAt, &r.RevokedAt, &r.RevokeReason); err != nil {
			return nil, err
		}
		items = append(items, r)
	}
	return map[string]any{"items": items}, rows.Err()
}

func revokeConnector(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand, input responseQuery) (ConnectorGrantRecord, error) {
	if command.Access != "OWNER" {
		return ConnectorGrantRecord{}, status.Error(codes.PermissionDenied, "Pencabutan konektor khusus pemilik.")
	}
	grantID := strings.TrimSpace(input.GrantID)
	if !intakeID.MatchString(grantID) {
		return ConnectorGrantRecord{}, status.Error(codes.InvalidArgument, "ID grant konektor tidak valid.")
	}
	reason := strings.TrimSpace(input.Reason)
	if reason == "" {
		reason = "Dicabut oleh pemilik formulir"
	}
	var rec ConnectorGrantRecord
	err := tx.QueryRow(ctx, `UPDATE submission.connector_grants
		SET status='REVOKED', revoked_by=$3, revoked_at=coalesce(revoked_at, now()), revoke_reason=$4
		WHERE form_id=$1 AND id=$2
		RETURNING id, form_id, connector_id, scopes, target_url, status, created_at, revoked_at, revoke_reason`,
		command.FormId, grantID, command.ActorId, reason).Scan(
		&rec.ID, &rec.FormID, &rec.ConnectorID, &rec.Scopes, &rec.TargetURL, &rec.Status, &rec.CreatedAt, &rec.RevokedAt, &rec.RevokeReason)
	if errors.Is(err, pgx.ErrNoRows) {
		return ConnectorGrantRecord{}, status.Error(codes.NotFound, "Grant konektor tidak ditemukan.")
	}
	return rec, err
}

// dispatchConnector mengirim payload ringkasan non-PII secara idempoten per delivery_key.
// Bila grant sudah dicabut (REVOKED), pengiriman langsung ditolak 403 PermissionDenied.
func dispatchConnector(ctx context.Context, tx pgx.Tx, command *pb.ResponseCommand, input responseQuery) (map[string]any, error) {
	if command.Access != "OWNER" {
		return nil, status.Error(codes.PermissionDenied, "Pengiriman konektor khusus pemilik.")
	}
	grantID := strings.TrimSpace(input.GrantID)
	dkey := strings.TrimSpace(input.DeliveryKey)
	if !intakeID.MatchString(grantID) || len(dkey) < 4 || len(dkey) > 120 {
		return nil, status.Error(codes.InvalidArgument, "ID grant dan delivery_key (4–120 karakter) wajib diisi.")
	}
	var connectorID, targetURL, grantStatus string
	var scopes []string
	err := tx.QueryRow(ctx, `SELECT connector_id, target_url, status, scopes
		FROM submission.connector_grants WHERE form_id=$1 AND id=$2`, command.FormId, grantID).Scan(
		&connectorID, &targetURL, &grantStatus, &scopes)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "Grant konektor tidak ditemukan.")
	}
	if err != nil {
		return nil, err
	}
	if grantStatus != "ACTIVE" {
		return nil, status.Error(codes.PermissionDenied, "CONNECTOR_REVOKED: Grant konektor telah dicabut.")
	}

	// Deduplikasi idempoten: retry dengan delivery_key sama tidak mengirim ulang ganda!
	var existingID, existingStatus string
	var existingCode int
	err = tx.QueryRow(ctx, `SELECT id, status, http_status FROM submission.connector_deliveries
		WHERE grant_id=$1 AND delivery_key=$2`, grantID, dkey).Scan(&existingID, &existingStatus, &existingCode)
	if err == nil {
		return map[string]any{
			"delivery_id":  existingID,
			"delivery_key": dkey,
			"connector_id": connectorID,
			"status":       existingStatus,
			"http_status":  existingCode,
			"deduplicated": true,
		}, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	// Bangun payload ringkasan non-PII (nol jawaban responden, nol kunci, nol tanda tangan).
	var totalResp int64
	_ = tx.QueryRow(ctx, `SELECT count(*) FROM submission.responses WHERE form_id=$1`, command.FormId).Scan(&totalResp)
	payload := map[string]any{
		"schema":          "teman-dinamis.connector.event.v1",
		"connector_id":    connectorID,
		"delivery_key":    dkey,
		"form_id":         command.FormId,
		"scopes":          scopes,
		"total_responses": totalResp,
		"pii_included":    false,
		"sent_at":         time.Now().UTC().Format(time.RFC3339),
	}
	rawPayload, _ := json.Marshal(payload)

	delivStatus := "QUEUED"
	httpCode := 0
	if input.DryRun {
		delivStatus = "DELIVERED"
		httpCode = 200
	} else if targetURL != "" {
		client := &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		req, reqErr := http.NewRequestWithContext(ctx, http.MethodPost, targetURL, bytes.NewReader(rawPayload))
		if reqErr == nil {
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-TD-Delivery-Key", dkey)
			req.Header.Set("X-TD-Connector", connectorID)
			resp, doErr := client.Do(req)
			if doErr == nil {
				httpCode = resp.StatusCode
				resp.Body.Close()
				if httpCode >= 200 && httpCode < 300 {
					delivStatus = "DELIVERED"
				} else {
					delivStatus = "FAILED"
				}
			} else {
				delivStatus = "FAILED"
			}
		}
	}

	delivID := randomID()
	_, err = tx.Exec(ctx, `INSERT INTO submission.connector_deliveries(
		id, grant_id, form_id, entity_id, unit_id, delivery_key, event_type, payload, http_status, status
	) VALUES($1,$2,$3,$4,$5,$6,'connector.sync.v1',$7,$8,$9)`,
		delivID, grantID, command.FormId, command.EntityId, nullable(command.UnitId),
		dkey, rawPayload, httpCode, delivStatus)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"delivery_id":  delivID,
		"delivery_key": dkey,
		"connector_id": connectorID,
		"status":       delivStatus,
		"http_status":  httpCode,
		"deduplicated": false,
		"pii_included": false,
	}, nil
}
