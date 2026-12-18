package forms

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRegisteredOptionSources(t *testing.T) {
	resetSourceCacheForTest()
	ssrfAllowLoopbackForTest = true
	t.Cleanup(func() { ssrfAllowLoopbackForTest = false; resetSourceCacheForTest() })
	option := newID()
	scope := requestScope{entity: newID(), unit: newID()}
	source := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"options": []Option{{ID: option, Label: "Opsi sintetis"}}})
	}))
	defer source.Close()
	config, _ := json.Marshal(map[string]optionSource{"synthetic": {URL: source.URL, EntityID: scope.entity, UnitID: scope.unit}})
	t.Setenv("FORM_OPTION_SOURCES", string(config))
	input := draftInput{Title: "Sintetis", Fields: []Field{{Type: "select_combo", Label: "API", Config: Config{OptionSource: "synthetic"}}}}
	if err := resolveSources(context.Background(), &input, source.Client(), scope); err != nil {
		t.Fatal(err)
	}
	if err := input.normalize(nil); err != nil {
		t.Fatal(err)
	}
	if input.Fields[0].Options[0].ID != option {
		t.Fatal("source identity changed")
	}
	if err := resolveSources(context.Background(), &input, source.Client(), requestScope{entity: scope.entity, unit: newID()}); err == nil {
		t.Fatal("source unit isolation failed")
	}
	input.Fields[0].Config.OptionSource = "https://arbitrary.invalid"
	if err := resolveSources(context.Background(), &input, source.Client(), scope); err == nil {
		t.Fatal("arbitrary endpoint accepted")
	}
	t.Setenv("FORM_OPTION_SOURCES", string(mustSourceJSON(optionSource{URL: "http://127.0.0.1/private", EntityID: scope.entity, UnitID: scope.unit})))
	input.Fields[0].Config.OptionSource = "synthetic"
	if err := resolveSources(context.Background(), &input, source.Client(), scope); err == nil {
		t.Fatal("non HTTPS accepted")
	}
}

func TestSourceRedirectAndMissingIDsRejected(t *testing.T) {
	resetSourceCacheForTest()
	ssrfAllowLoopbackForTest = true
	t.Cleanup(func() { ssrfAllowLoopbackForTest = false; resetSourceCacheForTest() })
	scope := requestScope{entity: newID()}
	for _, redirect := range []bool{false, true} {
		t.Run(map[bool]string{false: "no IDs", true: "redirect"}[redirect], func(t *testing.T) {
			source := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if redirect {
					http.Redirect(w, r, "https://arbitrary.invalid", 302)
					return
				}
				writeJSON(w, 200, map[string]any{"options": []Option{{Label: "Tanpa ID"}}})
			}))
			defer source.Close()
			config, _ := json.Marshal(map[string]optionSource{"synthetic": {URL: source.URL, EntityID: scope.entity, UnitID: scope.unit}})
			t.Setenv("FORM_OPTION_SOURCES", string(config))
			client := source.Client()
			client.CheckRedirect = func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }
			input := draftInput{Fields: []Field{{Type: "select_combo", Config: Config{OptionSource: "synthetic"}}}}
			if err := resolveSources(context.Background(), &input, client, scope); err == nil {
				t.Fatal("invalid source accepted")
			}
		})
	}
}

func mustSourceJSON(source optionSource) []byte {
	raw, _ := json.Marshal(map[string]optionSource{"synthetic": source})
	return raw
}
