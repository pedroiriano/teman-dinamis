package obs

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"runtime"
	"sync/atomic"
	"time"
)

type ctxKey struct{}

// RequestIDHeader adalah nama header korelasi permintaan lintas gateway dan layanan Go.
const RequestIDHeader = "X-Request-ID"

// RequestID mengembalikan ID korelasi permintaan dari context bila tersedia.
func RequestID(ctx context.Context) string {
	if v, ok := ctx.Value(ctxKey{}).(string); ok {
		return v
	}
	return ""
}

// SanitizeRequestID memvalidasi header X-Request-ID agar hanya berisi karakter aman
// [A-Za-z0-9._-] panjang 8..64 sehingga bebas injeksi log/CRLF dan PII.
func SanitizeRequestID(raw string) string {
	if len(raw) >= 8 && len(raw) <= 64 {
		valid := true
		for i := 0; i < len(raw); i++ {
			c := raw[i]
			if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.') {
				valid = false
				break
			}
		}
		if valid {
			return raw
		}
	}
	var buf [16]byte
	_, _ = rand.Read(buf[:])
	return hex.EncodeToString(buf[:])
}

// Registry menyimpan metrik operasional ringan per layanan tanpa dependensi eksternal.
type Registry struct {
	service      string
	startedAt    time.Time
	inFlight     atomic.Int64
	req2xx       atomic.Uint64
	req3xx       atomic.Uint64
	req4xx       atomic.Uint64
	req5xx       atomic.Uint64
	reqCount     atomic.Uint64
	durationNano atomic.Uint64
}

// New membuat registry metrik operasional baru untuk nama layanan tertentu.
func New(service string) *Registry {
	return &Registry{
		service:   service,
		startedAt: time.Now().UTC(),
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusRecorder) Flush() {
	if f, ok := s.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (s *statusRecorder) Unwrap() http.ResponseWriter {
	return s.ResponseWriter
}

// ServeMetrics menulis metrik format teks Prometheus/OpenMetrics 0.0.4 (hanya jaringan internal).
func (m *Registry) ServeMetrics(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	uptime := time.Since(m.startedAt).Seconds()
	durSec := float64(m.durationNano.Load()) / 1e9
	svc := m.service
	_, _ = fmt.Fprintf(w,
		"# HELP td_http_requests_total Total permintaan HTTP berdasarkan kelas status.\n"+
			"# TYPE td_http_requests_total counter\n"+
			"td_http_requests_total{service=%q,status_class=\"2xx\"} %d\n"+
			"td_http_requests_total{service=%q,status_class=\"3xx\"} %d\n"+
			"td_http_requests_total{service=%q,status_class=\"4xx\"} %d\n"+
			"td_http_requests_total{service=%q,status_class=\"5xx\"} %d\n"+
			"# HELP td_http_request_duration_seconds Akumulasi durasi permintaan HTTP.\n"+
			"# TYPE td_http_request_duration_seconds summary\n"+
			"td_http_request_duration_seconds_sum{service=%q} %.6f\n"+
			"td_http_request_duration_seconds_count{service=%q} %d\n"+
			"# HELP td_http_in_flight_requests Jumlah permintaan HTTP aktif saat ini.\n"+
			"# TYPE td_http_in_flight_requests gauge\n"+
			"td_http_in_flight_requests{service=%q} %d\n"+
			"# HELP td_process_uptime_seconds Lama proses layanan aktif dalam detik.\n"+
			"# TYPE td_process_uptime_seconds gauge\n"+
			"td_process_uptime_seconds{service=%q} %.3f\n"+
			"# HELP td_goroutines Jumlah goroutine aktif pada layanan.\n"+
			"# TYPE td_goroutines gauge\n"+
			"td_goroutines{service=%q} %d\n",
		svc, m.req2xx.Load(),
		svc, m.req3xx.Load(),
		svc, m.req4xx.Load(),
		svc, m.req5xx.Load(),
		svc, durSec,
		svc, m.reqCount.Load(),
		svc, m.inFlight.Load(),
		svc, uptime,
		svc, runtime.NumGoroutine(),
	)
}

// Wrap membungkus http.Handler dengan propagasi X-Request-ID, pencatatan metrik,
// serta endpoint internal GET /metrics (diblokir dari publik oleh Nginx).
func (m *Registry) Wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/metrics" {
			m.ServeMetrics(w, r)
			return
		}
		reqID := SanitizeRequestID(r.Header.Get(RequestIDHeader))
		w.Header().Set(RequestIDHeader, reqID)
		ctx := context.WithValue(r.Context(), ctxKey{}, reqID)
		start := time.Now()
		m.inFlight.Add(1)
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		defer func() {
			m.inFlight.Add(-1)
			m.reqCount.Add(1)
			m.durationNano.Add(uint64(time.Since(start).Nanoseconds()))
			switch rec.status / 100 {
			case 2:
				m.req2xx.Add(1)
			case 3:
				m.req3xx.Add(1)
			case 4:
				m.req4xx.Add(1)
			default:
				m.req5xx.Add(1)
			}
		}()
		next.ServeHTTP(rec, r.WithContext(ctx))
	})
}
