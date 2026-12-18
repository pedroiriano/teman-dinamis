package forms

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"strings"
	"sync"
	"syscall"
	"time"
)

type optionSource struct {
	Label           string `json:"label,omitempty"`
	URL             string `json:"url"`
	EntityID        string `json:"entity_id"`
	UnitID          string `json:"unit_id"`
	AuthHeader      string `json:"auth_header,omitempty"`
	SecretEnv       string `json:"secret_env,omitempty"`
	SecretFile      string `json:"secret_file,omitempty"`
	CacheTTLSeconds int    `json:"cache_ttl_seconds,omitempty"`
}

type optionSourceMeta struct {
	ID              string `json:"id"`
	Label           string `json:"label"`
	CacheTTLSeconds int    `json:"cache_ttl_seconds"`
	HasServerAuth   bool   `json:"has_server_auth"`
}

type cachedSourceEntry struct {
	options   []Option
	expiresAt time.Time
}

var (
	sourceCacheMu sync.Mutex
	sourceCache   = map[string]cachedSourceEntry{}
	// ssrfAllowLoopbackForTest hanya diubah di *_test.go untuk httptest.NewTLSServer.
	ssrfAllowLoopbackForTest = false
)

// isBlockedSSRFAddr menolak loopback, RFC1918 private, link-local/cloud metadata
// (169.254.169.254), CGNAT (100.64.0.0/10), multicast, dan IPv6 ULA/link-local.
func isBlockedSSRFAddr(addr netip.Addr) bool {
	addr = addr.Unmap()
	if !addr.IsValid() {
		return true
	}
	if addr.IsLoopback() {
		return !ssrfAllowLoopbackForTest
	}
	if addr.IsPrivate() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() ||
		addr.IsMulticast() || addr.IsUnspecified() || addr.IsInterfaceLocalMulticast() {
		return true
	}
	// CGNAT 100.64.0.0/10 (RFC 6598) dan benchmark/reserved range.
	if addr.Is4() {
		b := addr.As4()
		if b[0] == 100 && b[1] >= 64 && b[1] <= 127 {
			return true
		}
		if b[0] == 0 || b[0] >= 240 {
			return true
		}
	}
	return false
}

// validateSSRFSafeURL memeriksa skema HTTPS, larangan userinfo/fragment,
// serta allowlist host opsional (FORM_REST_ALLOWLIST).
func validateSSRFSafeURL(rawURL string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return nil, errors.New("Sumber API wajib memakai URL HTTPS valid tanpa kredensial di URL.")
	}
	host := strings.ToLower(u.Hostname())
	if ip, err := netip.ParseAddr(host); err == nil {
		if isBlockedSSRFAddr(ip) {
			return nil, errors.New("SSRF_BLOCKED: alamat IP internal/privat/metadata ditolak.")
		}
	}
	if allowlist := strings.TrimSpace(os.Getenv("FORM_REST_ALLOWLIST")); allowlist != "" {
		allowed := false
		for _, entry := range strings.Split(allowlist, ",") {
			if strings.EqualFold(strings.TrimSpace(entry), host) {
				allowed = true
				break
			}
		}
		if !allowed {
			return nil, errors.New("HOST_NOT_ALLOWED: host sumber API tidak tercantum pada allowlist operator.")
		}
	}
	return u, nil
}

// newSSRFSafeHTTPClient membuat HTTP client anti-SSRF yang memvalidasi IP hasil
// resolusi DNS tepat saat dial TCP dan memblokir seluruh HTTP redirect.
func newSSRFSafeHTTPClient(timeout time.Duration) *http.Client {
	dialer := &net.Dialer{
		Timeout:   timeout,
		KeepAlive: 15 * time.Second,
		Control: func(network, address string, _ syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return errors.New("SSRF_BLOCKED: alamat tujuan tidak valid")
			}
			ip, err := netip.ParseAddr(host)
			if err != nil || isBlockedSSRFAddr(ip) {
				return errors.New("SSRF_BLOCKED: koneksi ke IP internal/privat/metadata diblokir")
			}
			return nil
		},
	}
	return &http.Client{
		Timeout: timeout,
		Transport: &http.Transport{
			DialContext:           dialer.DialContext,
			ForceAttemptHTTP2:     true,
			MaxIdleConns:          8,
			IdleConnTimeout:       30 * time.Second,
			TLSHandshakeTimeout:   timeout,
			ExpectContinueTimeout: 1 * time.Second,
		},
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

func readServerSecret(envName, filePath string) (string, error) {
	if filePath != "" {
		raw, err := os.ReadFile(filePath)
		if err != nil {
			return "", errors.New("Kredensial sumber API belum tersedia di server.")
		}
		return strings.TrimSpace(string(raw)), nil
	}
	if envName != "" {
		val := strings.TrimSpace(os.Getenv(envName))
		if val == "" {
			return "", errors.New("Kredensial sumber API belum dikonfigurasi di server.")
		}
		return val, nil
	}
	return "", nil
}

func loadRegisteredOptionSources() (map[string]optionSource, error) {
	raw := strings.TrimSpace(os.Getenv("FORM_OPTION_SOURCES"))
	if raw == "" {
		return nil, errors.New("Sumber opsi belum didaftarkan operator.")
	}
	var registered map[string]optionSource
	if err := json.Unmarshal([]byte(raw), &registered); err != nil {
		return nil, errors.New("Konfigurasi sumber opsi operator tidak valid.")
	}
	return registered, nil
}

// listOptionSourcesMeta hanya mengembalikan metadata non-rahasia (tanpa URL/secret)
// untuk ditampilkan pada antarmuka penyusun formulir sesuai lingkup entitas/unit.
func listOptionSourcesMeta(scope requestScope) []optionSourceMeta {
	registered, err := loadRegisteredOptionSources()
	if err != nil {
		return []optionSourceMeta{}
	}
	out := make([]optionSourceMeta, 0, len(registered))
	for id, src := range registered {
		if src.EntityID != scope.entity || src.UnitID != scope.unit {
			continue
		}
		label := strings.TrimSpace(src.Label)
		if label == "" {
			label = id
		}
		ttl := src.CacheTTLSeconds
		if ttl <= 0 {
			ttl = 60
		}
		out = append(out, optionSourceMeta{
			ID:              id,
			Label:           label,
			CacheTTLSeconds: ttl,
			HasServerAuth:   src.AuthHeader != "" && (src.SecretEnv != "" || src.SecretFile != ""),
		})
	}
	return out
}

func resetSourceCacheForTest() {
	sourceCacheMu.Lock()
	sourceCache = map[string]cachedSourceEntry{}
	sourceCacheMu.Unlock()
}

// resolveSources hanya mengambil endpoint HTTPS yang didaftarkan operator dengan
// proteksi anti-SSRF, allowlist host, kredensial khusus server, dan cache TTL terbatas.
// Opsi diarsipkan sebagai snapshot ber-ID stabil; URL & kredensial tidak pernah ditulis ke draf.
func resolveSources(ctx context.Context, input *draftInput, client *http.Client, scope requestScope) error {
	for i := range input.Fields {
		field := &input.Fields[i]
		if field.Config.OptionSource == "" {
			continue
		}
		if field.Type != "select_combo" {
			return errors.New("Sumber API hanya tersedia untuk daftar pilihan.")
		}
		registered, err := loadRegisteredOptionSources()
		if err != nil {
			return err
		}
		registeredSource, exists := registered[field.Config.OptionSource]
		if !exists || registeredSource.EntityID != scope.entity || registeredSource.UnitID != scope.unit {
			return errors.New("Sumber opsi tidak tersedia pada lingkup ini.")
		}
		if _, err := validateSSRFSafeURL(registeredSource.URL); err != nil {
			return err
		}
		ttl := time.Duration(registeredSource.CacheTTLSeconds) * time.Second
		if ttl <= 0 {
			ttl = 60 * time.Second
		}
		if ttl > 300*time.Second {
			ttl = 300 * time.Second
		}
		cacheKey := scope.entity + "|" + scope.unit + "|" + field.Config.OptionSource + "|" + registeredSource.URL
		sourceCacheMu.Lock()
		if entry, ok := sourceCache[cacheKey]; ok && time.Now().Before(entry.expiresAt) {
			cloned := make([]Option, len(entry.options))
			copy(cloned, entry.options)
			sourceCacheMu.Unlock()
			field.Options = cloned
			continue
		}
		sourceCacheMu.Unlock()

		reqCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, registeredSource.URL, nil)
		if err != nil {
			cancel()
			return errors.New("Sumber opsi tidak valid.")
		}
		if registeredSource.AuthHeader != "" && (registeredSource.SecretEnv != "" || registeredSource.SecretFile != "") {
			secret, err := readServerSecret(registeredSource.SecretEnv, registeredSource.SecretFile)
			if err != nil {
				cancel()
				return err
			}
			req.Header.Set(registeredSource.AuthHeader, secret)
		}
		httpClient := client
		if httpClient == nil {
			httpClient = newSSRFSafeHTTPClient(5 * time.Second)
		}
		response, err := httpClient.Do(req)
		cancel()
		if err != nil {
			return errors.New("Sumber opsi tidak dapat dihubungi atau diblokir oleh kebijakan anti-SSRF.")
		}
		var document struct {
			Options []Option `json:"options"`
		}
		decoder := json.NewDecoder(io.LimitReader(response.Body, 256*1024))
		decoder.DisallowUnknownFields()
		err = decoder.Decode(&document)
		extra := decoder.Decode(new(any))
		response.Body.Close()
		if response.StatusCode != 200 || err != nil || extra != io.EOF {
			return errors.New("Jawaban sumber opsi tidak valid.")
		}
		if len(document.Options) < 1 || len(document.Options) > 100 {
			return errors.New("Sumber opsi wajib mengembalikan 1–100 pilihan.")
		}
		for _, option := range document.Options {
			if !validID(option.ID) {
				return errors.New("Sumber opsi wajib menyediakan ID stabil.")
			}
		}
		sourceCacheMu.Lock()
		if len(sourceCache) >= 128 {
			sourceCache = map[string]cachedSourceEntry{}
		}
		cloned := make([]Option, len(document.Options))
		copy(cloned, document.Options)
		sourceCache[cacheKey] = cachedSourceEntry{options: cloned, expiresAt: time.Now().Add(ttl)}
		sourceCacheMu.Unlock()
		field.Options = document.Options
	}
	return nil
}
