package form

import "testing"

func TestEmbedOriginsAreExactAndSafe(t *testing.T) {
	if !ValidEmbedOrigins([]string{"https://layanan.example.invalid", "http://127.0.0.1:19090"}) {
		t.Fatal("valid origins rejected")
	}
	for _, origin := range []string{"*", "https://*.example.invalid", "https://x.invalid/path", "https://x.invalid?token=x", "https://user:pass@x.invalid", "https://x.invalid\r\nX-Test: hi", "http://external.invalid", "https://x.invalid:99999", "'self'", "https://X.invalid"} {
		if ValidEmbedOrigins([]string{origin}) {
			t.Fatal("unsafe origin accepted", origin)
		}
	}
	if ValidEmbedOrigins([]string{"https://x.invalid", "https://x.invalid"}) {
		t.Fatal("duplicate origin accepted")
	}
}
