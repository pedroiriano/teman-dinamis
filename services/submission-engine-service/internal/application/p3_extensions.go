package application

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	shared "teman-dinamis/contracts/form"
)

// lookupFieldValues menyediakan nilai unik non-PII secara read-only untuk blok
// GET Data from other Apps (P3.1). Menolak keras field berklasifikasi PDP/sensitif.
func lookupFieldValues(ctx context.Context, tx pgx.Tx, formID, fieldID string) (any, error) {
	if !intakeID.MatchString(fieldID) {
		return nil, status.Error(codes.InvalidArgument, "ID kolom sumber lookup tidak valid.")
	}
	var projectionRaw []byte
	err := tx.QueryRow(ctx, `SELECT projection FROM submission.form_versions
		WHERE form_id=$1 ORDER BY version DESC LIMIT 1`, formID).Scan(&projectionRaw)
	if errors.Is(err, pgx.ErrNoRows) {
		return map[string]any{"values": []string{}}, nil
	}
	if err != nil {
		return nil, err
	}
	var projection publicSnapshot
	if json.Unmarshal(projectionRaw, &projection) != nil {
		return nil, status.Error(codes.Internal, "Proyeksi formulir sumber tidak valid.")
	}
	var target *shared.Field
	for i := range projection.Fields {
		if projection.Fields[i].ID == fieldID {
			target = &projection.Fields[i]
			break
		}
	}
	if target == nil {
		return nil, status.Error(codes.NotFound, "Kolom sumber tidak ditemukan pada versi terbit formulir.")
	}
	if slices.Contains([]string{"signature", "file_attachment", "audio", "gps_location", "address", "matrix_grid", "matrix_checkbox"}, target.Type) {
		return nil, status.Error(codes.PermissionDenied, "Kolom aset atau lokasi sensitif dilarang ditarik via lookup.")
	}
	assessment := shared.EvaluatePDP(projection.Fields, nil, nil, "")
	for _, f := range assessment.Findings {
		if f.FieldID == fieldID && f.EffectiveClass != shared.PDPClassNone {
			return nil, status.Error(codes.PermissionDenied, "LOOKUP_PII_FORBIDDEN: kolom PDP dilarang diakses lewat lookup antar-formulir.")
		}
	}
	optLabels := map[string]string{}
	for _, o := range target.Options {
		optLabels[o.ID] = o.Label
	}

	rows, err := tx.Query(ctx, `SELECT answers->$2 FROM submission.responses
		WHERE form_id=$1 AND answers ? $2
		ORDER BY received_at DESC LIMIT 500`, formID, fieldID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	values := []string{}
	seen := map[string]bool{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var val any
		if json.Unmarshal(raw, &val) != nil || val == nil {
			continue
		}
		// Jangan pernah mengembalikan amplop ciphertext atau data terhapus.
		if _, isEnc := isEncryptedFieldMap(val); isEnc || isPurgedFieldMap(val) {
			continue
		}
		var text string
		switch typed := val.(type) {
		case string:
			if lbl, ok := optLabels[typed]; ok {
				text = lbl
			} else {
				text = typed
			}
		case float64:
			text = fmt.Sprintf("%g", typed)
		case bool:
			if typed {
				text = "Ya"
			} else {
				text = "Tidak"
			}
		default:
			continue
		}
		text = strings.TrimSpace(text)
		if text == "" || seen[strings.ToLower(text)] {
			continue
		}
		if _, hit := DetectRuntimeDLP(text); hit {
			continue
		}
		seen[strings.ToLower(text)] = true
		values = append(values, text)
		if len(values) >= 200 {
			break
		}
	}
	return map[string]any{"values": values}, rows.Err()
}

// geoAddress menyediakan proxy reverse-geocoding bersyarat P3.1:
// mewajibkan tiket intake sah, persetujuan lokasi eksplisit (geo_consent_accepted),
// dan provider HTTPS resmi (GEO_GEOCODER_URL). Tanpa provider, menolak jujur 503 BLOCKED_PROVIDER.
// Koordinat responden tidak pernah dicatat ke log server.
func (service *Intake) geoAddress(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Robots-Tag", "noindex")
	if r.Header.Get("Origin") != service.Origin {
		service.fail(w, refuse(403, "ORIGIN", "Asal permintaan ditolak."))
		return
	}
	var req struct {
		Ticket             string  `json:"ticket"`
		Lat                float64 `json:"lat"`
		Lng                float64 `json:"lng"`
		GeoConsentAccepted bool    `json:"geo_consent_accepted"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF {
		service.fail(w, refuse(400, "INVALID_REQUEST", "Permintaan geo-address tidak valid."))
		return
	}
	ticket, err := openTicket(service.Key, req.Ticket)
	if err != nil || ticket.Form != r.PathValue("form") {
		service.fail(w, refuse(403, "INVALID_TICKET", "Tiket formulir tidak sah atau kedaluwarsa."))
		return
	}
	if !req.GeoConsentAccepted {
		service.fail(w, refuse(422, "GEO_CONSENT_REQUIRED", "Persetujuan pemrosesan koordinat lokasi wajib diberikan sebelum reverse geocoding."))
		return
	}
	if req.Lat < -90 || req.Lat > 90 || req.Lng < -180 || req.Lng > 180 {
		service.fail(w, refuse(422, "INVALID_COORDINATES", "Koordinat lintang/bujur di luar rentang valid."))
		return
	}
	provider := strings.TrimSpace(os.Getenv("GEO_GEOCODER_URL"))
	if provider == "" {
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"code":    "PROVIDER_UNAVAILABLE",
			"status":  "BLOCKED_PROVIDER",
			"message": "Layanan Geo-Address (reverse geocoding) belum diaktifkan oleh operator. Isi alamat secara manual.",
		})
		return
	}
	u, err := url.Parse(provider)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
		service.fail(w, refuse(503, "PROVIDER_UNAVAILABLE", "Konfigurasi provider Geo-Address tidak valid."))
		return
	}
	q := u.Query()
	q.Set("lat", fmt.Sprintf("%.6f", req.Lat))
	q.Set("lon", fmt.Sprintf("%.6f", req.Lng))
	u.RawQuery = q.Encode()
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		service.fail(w, refuse(502, "GEOCODER_ERROR", "Gagal menghubungi layanan Geo-Address."))
		return
	}
	client := &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(httpReq)
	if err != nil || resp.StatusCode != http.StatusOK {
		if resp != nil {
			resp.Body.Close()
		}
		service.fail(w, refuse(502, "GEOCODER_ERROR", "Layanan Geo-Address belum dapat merespons. Isi alamat secara manual."))
		return
	}
	defer resp.Body.Close()
	var decoded map[string]any
	if json.NewDecoder(io.LimitReader(resp.Body, 64*1024)).Decode(&decoded) != nil {
		service.fail(w, refuse(502, "GEOCODER_ERROR", "Respons Geo-Address tidak valid."))
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"address":      decoded["address"],
		"display_name": decoded["display_name"],
	})
}
