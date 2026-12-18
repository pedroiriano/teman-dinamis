package forms

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestIAMAuthorizationFailsClosed(t *testing.T) {
	const entity = "019aa111-1111-7111-8111-111111111111"
	const actor = "019aa111-1111-7111-8111-222222222222"
	tests := []struct {
		name      string
		iamStatus int
		body      string
		want      int
	}{
		{"IAM unavailable", 503, "offline", 503},
		{"session expired", 401, "{}", 401},
		{"scope denied", 403, "{}", 403},
		{"invalid actor", 200, `{"actor_id":"untrusted","permissions":["form:create"]}`, 503},
		{"missing permission", 200, `{"actor_id":"` + actor + `","permissions":[]}`, 403},
		{"legacy grant alone", 200, `{"actor_id":"019aa111-1111-7111-8111-222222222222","permissions":["form:schema:update","form:publish:approve"]}`, 403},
		{"valid grant", 200, `{"actor_id":"` + actor + `","permissions":["form:create"]}`, 204},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				cookie, err := r.Cookie("__Host-td_session")
				if err != nil || cookie.Value != "synthetic-session" || r.Header.Get("Authorization") != "Bearer synthetic-service-key" {
					t.Error("IAM request must carry the session and service identity")
				}
				w.WriteHeader(test.iamStatus)
				_, _ = w.Write([]byte(test.body))
			}))
			defer mock.Close()
			app := &server{iamURL: mock.URL, serviceKey: "synthetic-service-key", client: &http.Client{Timeout: time.Second}}
			r := httptest.NewRequest("GET", "/entities/"+entity+"/drafts", nil)
			r.SetPathValue("entity", entity)
			r.AddCookie(&http.Cookie{Name: "__Host-td_session", Value: "synthetic-session"})
			w := httptest.NewRecorder()
			app.authorized(func(w http.ResponseWriter, _ *http.Request, scope requestScope) {
				if scope.user.ActorID != actor {
					t.Error("actor must come from IAM")
				}
				w.WriteHeader(204)
			})(w, r)
			if w.Code != test.want {
				t.Fatalf("want %d, got %d", test.want, w.Code)
			}
		})
	}
}

func TestRejectUnknownDraftProperties(t *testing.T) {
	r := httptest.NewRequest("PUT", "/", strings.NewReader(`{"title":"Survey","entity_id":"injected"}`))
	r.Header.Set("Content-Type", "application/json")
	_, err := readInput(httptest.NewRecorder(), r)
	if err == nil {
		t.Fatal("transport must reject properties that could move a draft")
	}
}
