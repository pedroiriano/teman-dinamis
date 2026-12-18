package forms

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"

	"teman-dinamis/contracts/events"
	"teman-dinamis/contracts/transport"
)

func notificationClient() *http.Client {
	directory := os.Getenv("ACTIVATION_TLS_DIR")
	if directory == "" {
		return nil
	}
	config, err := transport.TLS(directory, transport.Form, transport.Notification, false)
	if err != nil {
		return nil
	}
	return &http.Client{Timeout: 11 * time.Second, Transport: &http.Transport{TLSClientConfig: config},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func (s *server) forwardNotification(r *http.Request, scope requestScope, path string, body []byte) ([]byte, error) {
	if s.notifications == nil {
		return nil, errors.New("notification unavailable")
	}
	endpoint := "https://notification-audit-service:9085/forms/" + r.PathValue("draft") + "/" + path
	request, err := http.NewRequestWithContext(r.Context(), r.Method, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	// Hanya nilai yang telah diotorisasi Form Schema diteruskan. Jangan
	// meneruskan cookie, header lingkup, atau header aktor dari browser.
	request.Header.Set("X-TD-Entity", scope.entity)
	request.Header.Set("X-TD-Unit", scope.unit)
	request.Header.Set("X-TD-Actor", scope.user.ActorID)
	if len(body) > 0 {
		request.Header.Set("Content-Type", "application/json")
	}
	reply, err := s.notifications.Do(request)
	if err != nil {
		return nil, err
	}
	defer reply.Body.Close()
	switch reply.StatusCode {
	case http.StatusBadRequest:
		return nil, requestError{400, "Tujuan webhook atau kursor tidak sah."}
	case http.StatusConflict:
		return nil, requestError{409, "Pengaturan berubah pada sesi lain. Muat ulang sebelum menyimpan."}
	case http.StatusOK:
		return io.ReadAll(io.LimitReader(reply.Body, 64*1024))
	default:
		return nil, errors.New("notification request unavailable")
	}
}

func (s *server) notificationWebhook(w http.ResponseWriter, r *http.Request, scope requestScope) {
	if _, err := s.responseAccess(r.Context(), scope, r.PathValue("draft"), false); err != nil {
		writeError(w, err)
		return
	}
	var raw []byte
	if r.Method == http.MethodPut {
		var input struct {
			Target   string `json:"target"`
			Revision int    `json:"revision"`
		}
		if err := readSmallJSON(w, r, &input); err != nil {
			writeError(w, err)
			return
		}
		raw, _ = json.Marshal(input)
	}
	body, err := s.forwardNotification(r, scope, "webhook", raw)
	if err != nil {
		writeError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(body)
}

func (s *server) notificationStream(w http.ResponseWriter, r *http.Request, scope requestScope) {
	form := r.PathValue("draft")
	if _, err := s.responseAccess(r.Context(), scope, form, false); err != nil {
		writeError(w, err)
		return
	}
	cursor := r.Header.Get("Last-Event-ID")
	if cursor != "" && !events.ValidID(cursor) {
		writeError(w, requestError{400, "Kursor aktivitas tidak sah."})
		return
	}
	body, err := s.forwardNotification(r, scope, "events?"+url.Values{"after": {cursor}}.Encode(), nil)
	if err != nil {
		writeError(w, err)
		return
	}
	var list []events.Response
	if err := json.Unmarshal(body, &list); err != nil {
		writeError(w, err)
		return
	}
	for _, event := range list {
		if !event.Valid() || event.Scope != (events.Scope{Form: form, Entity: scope.entity, Unit: scope.unit}) {
			writeError(w, errors.New("notification envelope outside scope"))
			return
		}
	}
	// Sesi atau izin dapat berubah saat consumer menunggu event. Verifikasi
	// ulang sebelum mengirim batch nonkosong ke browser.
	send := func(w http.ResponseWriter, r *http.Request, verified requestScope) {
		if verified.user.ActorID != scope.user.ActorID {
			writeError(w, requestError{403, "Sesi telah berubah."})
			return
		}
		if len(list) > 0 {
			if _, err := s.responseAccess(r.Context(), verified, form, false); err != nil {
				writeError(w, err)
				return
			}
		}
		w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
		w.Header().Set("X-Accel-Buffering", "no")
		_, _ = io.WriteString(w, "retry: 2000\n\n")
		for _, event := range list {
			raw, _ := json.Marshal(event)
			_, _ = fmt.Fprintf(w, "id: %s\nevent: activity\ndata: %s\n\n", event.ID, raw)
		}
		if len(list) == 0 {
			_, _ = io.WriteString(w, ": heartbeat\n\n")
		}
		_ = http.NewResponseController(w).Flush()
	}
	if len(list) > 0 {
		s.authorized(send)(w, r)
	} else {
		send(w, r, scope)
	}
}
