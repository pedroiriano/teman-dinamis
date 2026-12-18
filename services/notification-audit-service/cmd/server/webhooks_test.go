package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"teman-dinamis/contracts/events"
	"teman-dinamis/contracts/obs"
)

func TestWebhookSignedRetryAndDeduplication(t *testing.T) {
	key := strings.Repeat("fe", 32)
	const id = "00000000-0000-0000-0000-000000000010"
	attempts := 0
	applied := map[string]bool{}
	var lock sync.Mutex
	target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lock.Lock()
		defer lock.Unlock()
		packet, _ := io.ReadAll(r.Body)
		secret, _ := hex.DecodeString(key)
		mac := hmac.New(sha256.New, secret)
		_, _ = mac.Write([]byte(r.Header.Get("X-TD-Timestamp") + "."))
		_, _ = mac.Write(packet)
		if r.Header.Get("X-TD-Signature") != "sha256="+hex.EncodeToString(mac.Sum(nil)) ||
			r.Header.Get("X-TD-Event-ID") != id || strings.Contains(string(packet), "response_id") {
			t.Error("wrong signature, event identity or webhook projection")
		}
		applied[r.Header.Get("X-TD-Event-ID")] = true
		attempts++
		if attempts == 1 {
			// Receiver committed, but the sender cannot tell.
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer target.Close()
	event := events.Response{ID: id, Type: "response.accepted.v1", Version: 1, Time: time.Now()}
	destination := webhookTarget{URL: target.URL, Key: key}
	if got := sendWebhook(context.Background(), target.Client(), destination, event); got != "RETRY" {
		t.Fatalf("first delivery: %s", got)
	}
	if got := sendWebhook(context.Background(), target.Client(), destination, event); got != "DELIVERED" {
		t.Fatalf("retry delivery: %s", got)
	}
	lock.Lock()
	defer lock.Unlock()
	if attempts != 2 || len(applied) != 1 {
		t.Fatal("receiver did not collapse retry to one event")
	}
}

func TestWebhookConsentBindsEndpoint(t *testing.T) {
	first := webhookTarget{ID: "receiver", URL: "https://one.example/hook"}
	second := webhookTarget{ID: first.ID, URL: "https://two.example/hook"}
	if first.binding() == second.binding() {
		t.Fatal("target consent survived a destination change")
	}
}

func TestWebhookFiltersInternalAddresses(t *testing.T) {
	for _, host := range []string{"127.0.0.1", "10.2.0.4", "100.64.0.1", "169.254.169.254", "::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "192.0.2.1"} {
		if publicIP(netip.MustParseAddr(host)) {
			t.Fatalf("address allowed: %s", host)
		}
	}
	if !publicIP(netip.MustParseAddr("8.8.8.8")) {
		t.Fatal("valid public address rejected")
	}
}

func TestSafeTargetURLAndLoadTargetsRejectsUnsafeConfigs(t *testing.T) {
	badURLs := []string{
		"http://hook.depok.go.id/events",
		"https://127.0.0.1/events",
		"https://8.8.8.8/events",
		"https://localhost/events",
		"https://hook.depok.go.id:8443/events",
		"https://user:pass@hook.depok.go.id/events",
		"https://hook.depok.go.id/events?token=secret",
		"https://hook.depok.go.id/events#frag",
	}
	for _, raw := range badURLs {
		u, err := url.Parse(raw)
		if err == nil && safeTargetURL(u) {
			t.Fatalf("expected unsafe webhook URL rejected: %s", raw)
		}
	}
	good, _ := url.Parse("https://hook.depok.go.id/events")
	if !safeTargetURL(good) {
		t.Fatal("expected valid HTTPS webhook URL accepted")
	}

	dir := t.TempDir()
	validKey := strings.Repeat("ab", 32)
	validPath := filepath.Join(dir, "valid.json")
	if err := os.WriteFile(validPath, []byte(`[{"id":"teman-belajar","url":"https://hook.depok.go.id/events","key":"`+validKey+`"}]`), 0o600); err != nil {
		t.Fatal(err)
	}
	targets, err := loadTargets(validPath)
	if err != nil || len(targets) != 1 || targets["teman-belajar"].URL != "https://hook.depok.go.id/events" {
		t.Fatalf("expected valid target loaded, got err=%v targets=%+v", err, targets)
	}

	dupPath := filepath.Join(dir, "dup.json")
	if err := os.WriteFile(dupPath, []byte(`[{"id":"dup-id","url":"https://a.depok.go.id/h","key":"`+validKey+`"},{"id":"dup-id","url":"https://b.depok.go.id/h","key":"`+validKey+`"}]`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadTargets(dupPath); err == nil {
		t.Fatal("expected duplicate target IDs rejected")
	}

	shortKeyPath := filepath.Join(dir, "short.json")
	if err := os.WriteFile(shortKeyPath, []byte(`[{"id":"short-key","url":"https://a.depok.go.id/h","key":"abcd"}]`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadTargets(shortKeyPath); err == nil {
		t.Fatal("expected short webhook key rejected")
	}
}

func TestNotificationMetricsAndRequestIDMiddleware(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health/ready", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	wrapped := obs.New("notification-audit-service").Wrap(mux)

	req := httptest.NewRequest(http.MethodGet, "/health/ready", nil)
	req.Header.Set(obs.RequestIDHeader, "notif-req-0001")
	rec := httptest.NewRecorder()
	wrapped.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent || rec.Header().Get(obs.RequestIDHeader) != "notif-req-0001" {
		t.Fatalf("unexpected health/request-id response: code=%d id=%q", rec.Code, rec.Header().Get(obs.RequestIDHeader))
	}

	mReq := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	mRec := httptest.NewRecorder()
	wrapped.ServeHTTP(mRec, mReq)
	if mRec.Code != http.StatusOK || !strings.Contains(mRec.Body.String(), `td_http_requests_total{service="notification-audit-service",status_class="2xx"} 1`) {
		t.Fatalf("unexpected notification metrics output: code=%d body=%s", mRec.Code, mRec.Body.String())
	}
}
