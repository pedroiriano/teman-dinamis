package forms

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
)

// responseAccess membuktikan owner dari created_by atau penugasan grader aktif
// yang terikat scope. Admin/VIEW/EDIT tidak memperoleh hak respons otomatis.
func (s *server) responseAccess(ctx context.Context, scope requestScope, id string, grading bool) (string, error) {
	access := ""
	err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		var owner bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM form_schema.drafts WHERE id=$1 AND created_by=$2)`, id, scope.user.ActorID).Scan(&owner); err != nil {
			return err
		}
		if owner {
			access = "OWNER"
			return nil
		}
		if grading {
			var assigned bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM form_schema.grader_assignments WHERE draft_id=$1 AND actor_id=$2)`, id, scope.user.ActorID).Scan(&assigned); err != nil {
				return err
			}
			if assigned {
				access = "GRADER"
				return nil
			}
		}
		return requestError{403, "Akses respons memerlukan kepemilikan atau penugasan penilai untuk jalur penilaian."}
	})
	return access, err
}
func responseFailure(err error) error {
	switch status.Code(err) {
	case codes.NotFound:
		return requestError{404, "Respons/versi tidak tersedia."}
	case codes.PermissionDenied:
		return requestError{403, "Akses ditolak."}
	case codes.InvalidArgument:
		return requestError{422, status.Convert(err).Message()}
	case codes.Aborted, codes.AlreadyExists:
		return requestError{409, status.Convert(err).Message()}
	case codes.FailedPrecondition:
		return requestError{409, status.Convert(err).Message()}
	default:
		return requestError{503, "Layanan respons belum dapat memastikan hasil. Coba permintaan yang sama."}
	}
}
func (s *server) responseCommand(w http.ResponseWriter, r *http.Request, scope requestScope) {
	channel := r.PathValue("channel")
	if channel != "responses" && channel != "grading-responses" {
		writeError(w, requestError{404, "Halaman tidak tersedia."})
		return
	}
	grading := channel == "grading-responses"
	access, err := s.responseAccess(r.Context(), scope, r.PathValue("draft"), grading)
	if err != nil {
		writeError(w, err)
		return
	}
	if s.responses == nil {
		writeError(w, requestError{503, "Kanal pengelolaan respons belum tersedia."})
		return
	}
	action := r.PathValue("operation")
	allowed := map[string]string{
		"summary": "SUMMARY", "list": "LIST", "read": "READ", "unmask": "UNMASK", "grade": "GRADE", "release": "RELEASE",
		"question-answers": "QUESTION_ANSWERS", "grade-question": "GRADE_QUESTION", "regrade-version": "REGRADE_VERSION",
		"quiz-analytics": "QUIZ_ANALYTICS", "export-jobs": "EXPORT_JOB_CREATE", "export-jobs-list": "EXPORT_JOB_LIST",
		"certificates-list": "CERTIFICATE_LIST", "certificate-issue": "CERTIFICATE_ISSUE", "certificate-revoke": "CERTIFICATE_REVOKE",
		"connectors-list": "CONNECTOR_LIST", "connector-grant": "CONNECTOR_GRANT", "connector-revoke": "CONNECTOR_REVOKE", "connector-dispatch": "CONNECTOR_DISPATCH",
		"participant-links": "PARTICIPANT_LINKS_LIST", "create-participant-link": "PARTICIPANT_LINKS_CREATE",
		"revoke-participant-link": "PARTICIPANT_LINKS_REVOKE",
	}
	commandAction, ok := allowed[action]
	if !ok {
		writeError(w, requestError{404, "Tindakan tidak tersedia."})
		return
	}
	if access == "GRADER" && commandAction != "LIST" && commandAction != "READ" && commandAction != "GRADE" &&
		commandAction != "QUESTION_ANSWERS" && commandAction != "GRADE_QUESTION" {
		writeError(w, requestError{403, "Penilai tidak memperoleh hak ringkasan, analitik, ekspor, sertifikat, konektor, pelepasan nilai, regrade massal, atau membuka data PDP."})
		return
	}
	if commandAction == "UNMASK" && !slices.Contains(scope.user.Permissions, "pdp:responses:unmask") {
		writeError(w, structuredError{status: 403, body: map[string]any{"code": "PDP_UNMASK_FORBIDDEN", "error": "Anda memerlukan kapabilitas pdp:responses:unmask untuk membuka nilai Data Pribadi."}})
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256*1024))
	if err != nil || !json.Valid(raw) {
		writeError(w, requestError{400, "JSON permintaan tidak sah."})
		return
	}
	if commandAction == "EXPORT_JOB_CREATE" {
		var probe struct {
			Unmask bool `json:"unmask"`
		}
		if json.Unmarshal(raw, &probe) == nil && probe.Unmask && !slices.Contains(scope.user.Permissions, "pdp:responses:export") {
			writeError(w, structuredError{status: 403, body: map[string]any{"code": "PDP_EXPORT_FORBIDDEN", "error": "Anda memerlukan kapabilitas pdp:responses:export untuk mengekspor nilai Data Pribadi terbuka."}})
			return
		}
	}
	reply, err := s.responses.Manage(r.Context(), &pb.ResponseCommand{FormId: r.PathValue("draft"), EntityId: scope.entity, UnitId: scope.unit,
		ActorId: scope.user.ActorID, Access: access, Action: commandAction, PayloadJson: raw})
	if err != nil {
		writeError(w, responseFailure(err))
		return
	}
	// Sertakan kapabilitas PDP pemilik pada respons SUMMARY & READ agar UI menampilkan kontrol secara jujur.
	body := reply.BodyJson
	if access == "OWNER" && (commandAction == "SUMMARY" || commandAction == "READ") {
		var payload map[string]any
		if json.Unmarshal(body, &payload) == nil && payload != nil {
			payload["pdp_permissions"] = map[string]bool{
				"unmask": slices.Contains(scope.user.Permissions, "pdp:responses:unmask"),
				"export": slices.Contains(scope.user.Permissions, "pdp:responses:export"),
			}
			if enriched, err := json.Marshal(payload); err == nil {
				body = enriched
			}
		}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(200)
	_, _ = w.Write(body)
}
func (s *server) exportResponses(w http.ResponseWriter, r *http.Request, scope requestScope) {
	access, err := s.responseAccess(r.Context(), scope, r.PathValue("draft"), false)
	if err != nil {
		writeError(w, err)
		return
	}
	if s.responses == nil {
		writeError(w, requestError{503, "Kanal ekspor belum tersedia."})
		return
	}
	version, err := strconv.Atoi(r.URL.Query().Get("version"))
	if err != nil || version < 1 {
		writeError(w, requestError{422, "Pilih versi untuk ekspor."})
		return
	}
	unmask := r.URL.Query().Get("unmask") == "1" || r.URL.Query().Get("unmask") == "true"
	reason := strings.TrimSpace(r.URL.Query().Get("reason"))
	if unmask {
		if !slices.Contains(scope.user.Permissions, "pdp:responses:export") {
			writeError(w, structuredError{status: 403, body: map[string]any{"code": "PDP_EXPORT_FORBIDDEN", "error": "Anda memerlukan kapabilitas pdp:responses:export untuk mengekspor nilai Data Pribadi terbuka."}})
			return
		}
		if len(reason) < 5 || len(reason) > 300 {
			writeError(w, requestError{422, "Alasan ekspor data PDP terbuka wajib 5 hingga 300 karakter."})
			return
		}
	}
	raw, _ := json.Marshal(map[string]any{"version": version, "unmask": unmask, "reason": reason})
	stream, err := s.responses.Export(r.Context(), &pb.ResponseCommand{FormId: r.PathValue("draft"), EntityId: scope.entity, UnitId: scope.unit, ActorId: scope.user.ActorID, Access: access, Action: "EXPORT", PayloadJson: raw})
	if err != nil {
		writeError(w, responseFailure(err))
		return
	}
	first, err := stream.Recv()
	if err != nil {
		writeError(w, responseFailure(err))
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="respons-`+r.PathValue("draft")+`-v`+strconv.Itoa(version)+`.csv"`)
	w.WriteHeader(200)
	_, err = w.Write(first.Csv)
	if err != nil {
		return
	}
	if flush, ok := w.(http.Flusher); ok {
		flush.Flush()
	}
	for {
		chunk, err := stream.Recv()
		if err == io.EOF {
			return
		}
		if err != nil {
			panic(http.ErrAbortHandler)
		}
		if _, err = w.Write(chunk.Csv); err != nil {
			return
		}
		if flush, ok := w.(http.Flusher); ok {
			flush.Flush()
		}
	}
}

// downloadExportJob memverifikasi ulang kepemilikan & lingkup setiap kali snapshot
// ekspor diunduh, dan menolak job kedaluwarsa dengan 410 Gone (EXPORT_JOB_EXPIRED).
func (s *server) downloadExportJob(w http.ResponseWriter, r *http.Request, scope requestScope) {
	access, err := s.responseAccess(r.Context(), scope, r.PathValue("draft"), false)
	if err != nil {
		writeError(w, err)
		return
	}
	if s.responses == nil {
		writeError(w, requestError{503, "Kanal ekspor belum tersedia."})
		return
	}
	jobID := r.PathValue("job")
	if !validID(jobID) {
		writeError(w, requestError{404, "Job ekspor tidak tersedia."})
		return
	}
	raw, _ := json.Marshal(map[string]string{"job_id": jobID})
	stream, err := s.responses.Download(r.Context(), &pb.ResponseCommand{
		FormId:      r.PathValue("draft"),
		EntityId:    scope.entity,
		UnitId:      scope.unit,
		ActorId:     scope.user.ActorID,
		Access:      access,
		Action:      "DOWNLOAD_EXPORT_JOB",
		PayloadJson: raw,
	})
	if err != nil {
		writeError(w, responseFailure(err))
		return
	}
	head, err := stream.Recv()
	if err != nil {
		if status.Code(err) == codes.FailedPrecondition && strings.Contains(status.Convert(err).Message(), "EXPORT_JOB_EXPIRED") {
			writeError(w, structuredError{status: 410, body: map[string]any{"code": "EXPORT_JOB_EXPIRED", "error": "Masa unduh snapshot ekspor telah kedaluwarsa. Buat snapshot baru."}})
			return
		}
		writeError(w, responseFailure(err))
		return
	}
	w.Header().Set("Content-Type", head.Mime)
	w.Header().Set("Content-Disposition", `attachment; filename="`+strings.ReplaceAll(head.Name, `"`, "")+`"`)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(200)
	if len(head.Data) > 0 {
		if _, err = w.Write(head.Data); err != nil {
			return
		}
	}
	for {
		chunk, err := stream.Recv()
		if err == io.EOF {
			return
		}
		if err != nil {
			panic(http.ErrAbortHandler)
		}
		if _, err = w.Write(chunk.Data); err != nil {
			return
		}
		if flush, ok := w.(http.Flusher); ok {
			flush.Flush()
		}
	}
}
