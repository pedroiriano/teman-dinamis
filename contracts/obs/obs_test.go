package obs

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSanitizeRequestIDAndMiddlewareMetrics(t *testing.T) {
	if got := SanitizeRequestID("req-1234_abcd.99"); got != "req-1234_abcd.99" {
		t.Fatalf("expected valid request id preserved, got %q", got)
	}
	// Reject CRLF/PII/too-short headers and replace with random 32-char hex
	for _, bad := range []string{"", "short", "bad\r\nid-value", "has space 123456"} {
		got := SanitizeRequestID(bad)
		if len(got) != 32 || got == bad {
			t.Fatalf("expected regenerated 32-hex id for %q, got %q", bad, got)
		}
	}

	reg := New("test-service")
	var seenID string
	handler := reg.Wrap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenID = RequestID(r.Context())
		if r.URL.Path == "/fail" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))

	req1 := httptest.NewRequest(http.MethodGet, "/ok", nil)
	req1.Header.Set(RequestIDHeader, "abcd1234efgh5678")
	rec1 := httptest.NewRecorder()
	handler.ServeHTTP(rec1, req1)
	if rec1.Header().Get(RequestIDHeader) != "abcd1234efgh5678" || seenID != "abcd1234efgh5678" {
		t.Fatalf("request id not propagated: header=%q ctx=%q", rec1.Header().Get(RequestIDHeader), seenID)
	}

	req2 := httptest.NewRequest(http.MethodGet, "/fail", nil)
	rec2 := httptest.NewRecorder()
	handler.ServeHTTP(rec2, req2)

	mReq := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	mRec := httptest.NewRecorder()
	handler.ServeHTTP(mRec, mReq)
	body := mRec.Body.String()
	if mRec.Code != http.StatusOK || !strings.Contains(mRec.Header().Get("Content-Type"), "text/plain") {
		t.Fatalf("unexpected metrics response: code=%d ct=%q", mRec.Code, mRec.Header().Get("Content-Type"))
	}
	for _, expected := range []string{
		`td_http_requests_total{service="test-service",status_class="2xx"} 1`,
		`td_http_requests_total{service="test-service",status_class="4xx"} 1`,
		`td_http_request_duration_seconds_count{service="test-service"} 2`,
		`td_http_in_flight_requests{service="test-service"} 0`,
	} {
		if !strings.Contains(body, expected) {
			t.Fatalf("metrics output missing %q:\n%s", expected, body)
		}
	}
}
