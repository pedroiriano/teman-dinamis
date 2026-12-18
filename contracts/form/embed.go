package form

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

var originHost = regexp.MustCompile(`^[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?$`)

// ValidEmbedOrigins membatasi kebijakan CSP ke maksimal 10 origin eksplisit.
// Tidak menerima wildcard, kredensial, jalur, query, fragment atau directive.
// HTTP hanya untuk loopback pengembangan; situs lain harus HTTPS.
func ValidEmbedOrigins(origins []string) bool {
	if len(origins) > 10 {
		return false
	}
	seen := map[string]bool{}
	for _, origin := range origins {
		if len(origin) > 300 || seen[origin] {
			return false
		}
		seen[origin] = true
		parsed, err := url.Parse(origin)
		if err != nil || parsed.User != nil || parsed.Host == "" || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.Opaque != "" {
			return false
		}
		host := parsed.Hostname()
		if strings.HasSuffix(parsed.Host, ":") || len(host) > 253 {
			return false
		}
		if host != "::1" {
			for _, label := range strings.Split(host, ".") {
				if len(label) == 0 || len(label) > 63 || strings.HasPrefix(label, "-") || strings.HasSuffix(label, "-") {
					return false
				}
			}
		}
		local := host == "localhost" || host == "127.0.0.1" || host == "::1"
		if !originHost.MatchString(host) && host != "::1" {
			return false
		}
		if parsed.Scheme != "https" && !(parsed.Scheme == "http" && local) {
			return false
		}
		if origin != parsed.Scheme+"://"+strings.ToLower(parsed.Host) {
			return false
		}
		if port := parsed.Port(); port != "" {
			number, err := strconv.Atoi(port)
			if err != nil || number < 1 || number > 65535 {
				return false
			}
		}
	}
	return true
}
