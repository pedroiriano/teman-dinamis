package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"teman-dinamis/contracts/obs"
)

func TestValidateAndDecodeNonPIIEventEnforcesIsolation(t *testing.T) {
	validJSON := []byte(`{
		"id":"11111111-1111-4111-8111-111111111111",
		"type":"response.accepted.v1",
		"form_id":"22222222-2222-4222-8222-222222222222",
		"entity_id":"33333333-3333-4333-8333-333333333333",
		"occurred_at":"2026-11-19T06:00:00Z",
		"version":1,
		"response_id":"44444444-4444-4444-8444-444444444444"
	}`)
	ev, err := ValidateAndDecodeNonPIIEvent(validJSON)
	if err != nil {
		t.Fatalf("expected clean non-PII event accepted, got %v", err)
	}
	if ev.Type != "response.accepted.v1" || ev.Version != 1 {
		t.Fatalf("unexpected decoded event: %+v", ev)
	}

	forbiddenPayloads := []string{
		`{"id":"11111111-1111-4111-8111-111111111111","type":"response.accepted.v1","form_id":"22222222-2222-4222-8222-222222222222","entity_id":"33333333-3333-4333-8333-333333333333","occurred_at":"2026-11-19T06:00:00Z","version":1,"response_id":"44444444-4444-4444-8444-444444444444","answers":{"f1":"3276010101900001"}}`,
		`{"id":"11111111-1111-4111-8111-111111111111","type":"response.accepted.v1","form_id":"22222222-2222-4222-8222-222222222222","entity_id":"33333333-3333-4333-8333-333333333333","occurred_at":"2026-11-19T06:00:00Z","version":1,"response_id":"44444444-4444-4444-8444-444444444444","signature":"asset-id"}`,
		`{"id":"11111111-1111-4111-8111-111111111111","type":"response.accepted.v1","form_id":"22222222-2222-4222-8222-222222222222","entity_id":"33333333-3333-4333-8333-333333333333","occurred_at":"2026-11-19T06:00:00Z","version":1,"response_id":"44444444-4444-4444-8444-444444444444","masked_preview":"3276********0001"}`,
		`{"id":"11111111-1111-4111-8111-111111111111","type":"response.accepted.v1","form_id":"22222222-2222-4222-8222-222222222222","entity_id":"33333333-3333-4333-8333-333333333333","occurred_at":"2026-11-19T06:00:00Z","version":1,"response_id":"44444444-4444-4444-8444-444444444444","email":"warga@example.invalid"}`,
		`{"id":"11111111-1111-4111-8111-111111111111","type":"response.accepted.v1","form_id":"22222222-2222-4222-8222-222222222222","entity_id":"33333333-3333-4333-8333-333333333333","occurred_at":"2026-11-19T06:00:00Z","version":1,"response_id":"44444444-4444-4444-8444-444444444444","answer_key":"opt-1"}`,
		`{"id":"11111111-1111-4111-8111-111111111111","type":"response.accepted.v1","form_id":"22222222-2222-4222-8222-222222222222","entity_id":"33333333-3333-4333-8333-333333333333","occurred_at":"2026-11-19T06:00:00Z","version":1,"response_id":"44444444-4444-4444-8444-444444444444","extra_note":"3276010101900001"}`,
	}
	for _, p := range forbiddenPayloads {
		_, err := ValidateAndDecodeNonPIIEvent([]byte(p))
		if err == nil || !strings.Contains(err.Error(), "PII_PROJECTION_FORBIDDEN") {
			t.Fatalf("expected PII_PROJECTION_FORBIDDEN for payload %s, got %v", p, err)
		}
	}
}

func TestValidateAndDecodeNonPIIEventRejectsNestingAndMalformed(t *testing.T) {
	// Nested 16-digit NIK inside array & excessive nesting depth must be rejected.
	nestedNIK := `{"id":"11111111-1111-4111-8111-111111111111","type":"response.accepted.v1","form_id":"22222222-2222-4222-8222-222222222222","entity_id":"33333333-3333-4333-8333-333333333333","occurred_at":"2026-11-19T06:00:00Z","version":1,"response_id":"44444444-4444-4444-8444-444444444444","meta":["ok","3276010101900001"]}`
	if _, err := ValidateAndDecodeNonPIIEvent([]byte(nestedNIK)); err == nil || !strings.Contains(err.Error(), "PII_PROJECTION_FORBIDDEN") {
		t.Fatalf("expected PII_PROJECTION_FORBIDDEN for nested slice NIK, got %v", err)
	}

	deep := `{"a":{"b":{"c":{"d":{"e":{"f":{"g":{"h":1}}}}}}}}`
	if _, err := ValidateAndDecodeNonPIIEvent([]byte(deep)); err == nil || !strings.Contains(err.Error(), "nesting limit") {
		t.Fatalf("expected nesting limit error, got %v", err)
	}

	trailing := `{"id":"11111111-1111-4111-8111-111111111111","type":"response.accepted.v1","form_id":"22222222-2222-4222-8222-222222222222","entity_id":"33333333-3333-4333-8333-333333333333","occurred_at":"2026-11-19T06:00:00Z","version":1,"response_id":"44444444-4444-4444-8444-444444444444"}{"extra":1}`
	if _, err := ValidateAndDecodeNonPIIEvent([]byte(trailing)); err == nil {
		t.Fatal("expected trailing JSON rejected")
	}
}

func TestIngestEventAuthAndSummaryInputGuards(t *testing.T) {
	srv := &analyticsServer{internalKey: "super-secret-internal-key-32bytes!!"}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /internal/events", srv.ingestEvent)
	mux.HandleFunc("GET /entities/{entity}/summary", srv.summary)
	wrapped := obs.New("analytics-aggregation-service").Wrap(mux)

	// Missing X-Internal-Key -> 401
	reqUnauth := httptest.NewRequest(http.MethodPost, "/internal/events", strings.NewReader(`{}`))
	recUnauth := httptest.NewRecorder()
	wrapped.ServeHTTP(recUnauth, reqUnauth)
	if recUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without internal key, got %d", recUnauth.Code)
	}

	// Valid key but forbidden PII field -> 400 (never touches DB)
	reqPII := httptest.NewRequest(http.MethodPost, "/internal/events", strings.NewReader(`{"email":"warga@example.invalid"}`))
	reqPII.Header.Set("X-Internal-Key", srv.internalKey)
	reqPII.Header.Set(obs.RequestIDHeader, "req-analytics-001")
	recPII := httptest.NewRecorder()
	wrapped.ServeHTTP(recPII, reqPII)
	if recPII.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for PII payload, got %d", recPII.Code)
	}
	if recPII.Header().Get(obs.RequestIDHeader) != "req-analytics-001" {
		t.Fatalf("expected X-Request-ID propagated, got %q", recPII.Header().Get(obs.RequestIDHeader))
	}

	// Invalid entity UUID -> 400
	reqBadEntity := httptest.NewRequest(http.MethodGet, "/entities/not-a-uuid/summary", nil)
	recBadEntity := httptest.NewRecorder()
	wrapped.ServeHTTP(recBadEntity, reqBadEntity)
	if recBadEntity.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid entity uuid, got %d", recBadEntity.Code)
	}

	// Metrics endpoint must count those 4xx responses
	reqMetrics := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	recMetrics := httptest.NewRecorder()
	wrapped.ServeHTTP(recMetrics, reqMetrics)
	if recMetrics.Code != http.StatusOK || !strings.Contains(recMetrics.Body.String(), `td_http_requests_total{service="analytics-aggregation-service",status_class="4xx"} 3`) {
		t.Fatalf("unexpected analytics metrics output: code=%d body=%s", recMetrics.Code, recMetrics.Body.String())
	}
}
