package forms

import (
	"encoding/json"
	"net/http"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
)

func (s *server) shortLink(w http.ResponseWriter, r *http.Request, scope requestScope) {
	form := r.PathValue("draft")
	if !validID(form) {
		writeError(w, requestError{404, "Formulir tidak ditemukan."})
		return
	}
	access, err := s.responseAccess(r.Context(), scope, form, false)
	if err != nil {
		writeError(w, err)
		return
	}
	if s.responses == nil {
		writeError(w, requestError{503, "Pengelolaan tautan belum tersedia."})
		return
	}
	action := "LINK_GET"
	payload := []byte("{}")
	if r.Method == http.MethodPut || r.Method == http.MethodDelete {
		var input struct {
			Slug     string `json:"slug,omitempty"`
			Revision *int   `json:"revision"`
		}
		if err = readSmallJSON(w, r, &input); err != nil {
			writeError(w, err)
			return
		}
		action = "LINK_SET"
		if r.Method == http.MethodDelete {
			action = "LINK_DISABLE"
		}
		payload, _ = json.Marshal(input)
	}
	response, err := s.responses.Manage(r.Context(), &pb.ResponseCommand{
		FormId: form, EntityId: scope.entity, UnitId: scope.unit, ActorId: scope.user.ActorID, Access: access, Action: action, PayloadJson: payload,
	})
	if err != nil {
		code := ""
		switch status.Code(err) {
		case codes.AlreadyExists:
			code = "NAME_TAKEN"
		case codes.Aborted:
			code = "REVISION_CONFLICT"
		case codes.FailedPrecondition:
			code = "LINK_NOT_PUBLIC"
		}
		if code != "" {
			writeJSON(w, http.StatusConflict, map[string]string{"code": code, "error": status.Convert(err).Message()})
			return
		}
		writeError(w, responseFailure(err))
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(response.BodyJson)
}
