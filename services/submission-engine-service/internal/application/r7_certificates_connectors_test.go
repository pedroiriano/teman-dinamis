package application

import "testing"

func TestR72ConnectorTargetURLAntiSSRF(t *testing.T) {
	if err := validateConnectorTargetURL("https://teman-belajar.depok.go.id/hooks/quiz"); err != nil {
		t.Fatalf("expected public HTTPS URL accepted, got %v", err)
	}
	for _, bad := range []string{
		"http://teman-belajar.depok.go.id/hooks",
		"https://127.0.0.1/internal",
		"https://10.0.0.5/secret",
		"https://169.254.169.254/latest/meta-data",
		"https://iam.internal/admin",
		"javascript:alert(1)",
	} {
		if validateConnectorTargetURL(bad) == nil {
			t.Fatalf("expected SSRF/unsafe URL rejected: %s", bad)
		}
	}
}
