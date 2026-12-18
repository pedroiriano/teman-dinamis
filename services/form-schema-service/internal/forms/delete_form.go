package forms

import (
	"net/http"

	"github.com/jackc/pgx/v5"
	pb "teman-dinamis/contracts/gen/activation/v1"
)

func (s *server) deleteForm(w http.ResponseWriter, r *http.Request, scope requestScope) {
	var input struct {
		Revision int `json:"revision"`
	}
	if err := readSmallJSON(w, r, &input); err != nil {
		writeError(w, err)
		return
	}
	if input.Revision < 1 {
		writeError(w, requestError{422, "Revisi formulir diperlukan untuk menghapus."})
		return
	}
	id := r.PathValue("draft")
	if !validID(id) {
		writeError(w, requestError{404, "Formulir tidak ditemukan."})
		return
	}
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		// Kunci draf menahan publikasi dan sunting serentak sampai Submission
		// menutup gerbang penerimaan. Form Schema hanya menghapus skema sendiri.
		var revision int
		if err := tx.QueryRow(r.Context(), `SELECT revision FROM form_schema.drafts WHERE id=$1 AND created_by=$2 FOR UPDATE`, id, scope.user.ActorID).Scan(&revision); err != nil {
			return err
		}
		if revision != input.Revision {
			return requestError{409, "Formulir berubah. Muat ulang koleksi sebelum menghapus."}
		}
		if s.responses == nil {
			return requestError{503, "Status respons belum dapat diperiksa."}
		}
		_, err := s.responses.Manage(r.Context(), &pb.ResponseCommand{FormId: id, EntityId: scope.entity, UnitId: scope.unit,
			ActorId: scope.user.ActorID, Access: "OWNER", Action: "DELETE_EMPTY", PayloadJson: []byte("{}")})
		if err != nil {
			return responseFailure(err)
		}
		// Apabila commit ini terputus, retry memakai penanda idempoten Submission.
		result, err := tx.Exec(r.Context(), `DELETE FROM form_schema.drafts WHERE id=$1 AND created_by=$2`, id, scope.user.ActorID)
		if err == nil && result.RowsAffected() != 1 {
			return pgx.ErrNoRows
		}
		return err
	})
	if err != nil {
		writeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
