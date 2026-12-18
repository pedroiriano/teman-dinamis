package forms

import (
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"strconv"

	pb "teman-dinamis/contracts/gen/activation/v1"
)

func (s *server) downloadAttachment(w http.ResponseWriter, r *http.Request, scope requestScope) {
	formID, assetID := r.PathValue("draft"), r.PathValue("asset")
	if !validID(formID) || !validID(assetID) {
		writeError(w, requestError{404, "Lampiran tidak tersedia."})
		return
	}
	access, err := s.responseAccess(r.Context(), scope, formID, false)
	if err != nil {
		writeError(w, err)
		return
	}
	if s.responses == nil {
		writeError(w, requestError{503, "Kanal lampiran belum tersedia."})
		return
	}
	raw, _ := json.Marshal(map[string]string{"asset_id": assetID})
	stream, err := s.responses.Download(r.Context(), &pb.ResponseCommand{FormId: formID, EntityId: scope.entity, UnitId: scope.unit, ActorId: scope.user.ActorID, Access: access, Action: "DOWNLOAD_ASSET", PayloadJson: raw})
	if err != nil {
		writeError(w, responseFailure(err))
		return
	}
	header, err := stream.Recv()
	if err != nil {
		writeError(w, responseFailure(err))
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": header.Name}))
	w.Header().Set("Content-Length", strconv.FormatInt(header.Size, 10))
	w.WriteHeader(http.StatusOK)
	for {
		part, err := stream.Recv()
		if err == io.EOF {
			return
		}
		if err != nil {
			panic(http.ErrAbortHandler)
		}
		if _, err = w.Write(part.Data); err != nil {
			return
		}
	}
}
