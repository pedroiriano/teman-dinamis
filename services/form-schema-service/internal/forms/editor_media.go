package forms

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"os"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"teman-dinamis/contracts/assetmedia"
	shared "teman-dinamis/contracts/form"
)

const editorMediaBytes = 2 << 20
const editorMediaCount = 30

var editorUploadSlots = make(chan struct{}, 4)

func sanitizeEditorImage(body []byte) (string, []byte, error) {
	mime := http.DetectContentType(body)
	if mime != "image/png" && mime != "image/jpeg" {
		return "", nil, requestError{422, "Pilih gambar PNG atau JPEG."}
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(body))
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 2400 || config.Height > 2400 {
		return "", nil, requestError{422, "Dimensi gambar maksimal 2.400 × 2.400 piksel."}
	}
	decoded, _, err := image.Decode(bytes.NewReader(body))
	if err != nil {
		return "", nil, requestError{422, "Berkas gambar rusak."}
	}
	// Encode ulang agar payload, metadata kamera, dan data tambahan tidak
	// ikut ditayangkan. Hanya format gambar yang sudah didekode dilayani.
	var clean bytes.Buffer
	if mime == "image/png" {
		err = png.Encode(&clean, decoded)
	} else {
		err = jpeg.Encode(&clean, decoded, &jpeg.Options{Quality: 88})
	}
	if err != nil || clean.Len() > editorMediaBytes {
		return "", nil, requestError{422, "Gambar melampaui batas 2 MiB setelah diproses."}
	}
	return mime, clean.Bytes(), nil
}

func editableMediaDraft(ctx context.Context, tx pgx.Tx, draft string, lock bool) error {
	query := `SELECT id::text FROM form_schema.drafts WHERE id=$1
		AND form_schema.draft_access(id,created_by) IN ('OWNER','EDIT')`
	if lock {
		query += " FOR UPDATE"
	}
	var id string
	return tx.QueryRow(ctx, query, draft).Scan(&id)
}

func (s *server) uploadEditorMedia(w http.ResponseWriter, r *http.Request, scope requestScope) {
	ctx, draft := r.Context(), r.PathValue("draft")
	if err := s.scoped(ctx, scope, func(tx pgx.Tx) error {
		return editableMediaDraft(ctx, tx, draft, false)
	}); err != nil {
		writeError(w, err)
		return
	}
	select {
	case editorUploadSlots <- struct{}{}:
		defer func() { <-editorUploadSlots }()
	default:
		writeError(w, requestError{429, "Antrean unggah penuh. Coba kembali sebentar lagi."})
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, editorMediaBytes)
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, requestError{413, "Gambar melampaui batas 2 MiB atau gagal dibaca."})
		return
	}
	scanner := os.Getenv("CLAMAV_ADDRESS")
	if scanner == "" {
		writeError(w, requestError{503, "Pemindai gambar belum tersedia."})
		return
	}
	infected, err := assetmedia.Scan(ctx, scanner, body)
	if err != nil {
		writeError(w, requestError{503, "Pemindaian belum selesai. Coba unggah kembali."})
		return
	}
	if infected {
		writeError(w, requestError{422, "Pemindai menolak gambar ini."})
		return
	}
	mime, clean, err := sanitizeEditorImage(body)
	if err != nil {
		writeError(w, err)
		return
	}
	var id string
	err = s.scoped(ctx, scope, func(tx pgx.Tx) error {
		// Validasi ulang izin setelah pemindaian. Kunci draf juga
		// menyerialkan kuota dengan impor dan unggahan paralel.
		if err := editableMediaDraft(ctx, tx, draft, true); err != nil {
			return err
		}
		if err := editorMediaCapacity(ctx, tx, draft, 1); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `INSERT INTO form_schema.editor_media(draft_id,mime,body,expires_at)
			VALUES($1,$2,$3,now()+interval '24 hours') RETURNING asset_id::text`, draft, mime, clean).Scan(&id)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 201, map[string]string{"asset_id": id})
}

func editorMediaCapacity(ctx context.Context, tx pgx.Tx, draft string, added int) error {
	if _, err := tx.Exec(ctx, `DELETE FROM form_schema.editor_media WHERE draft_id=$1 AND expires_at<=now()`, draft); err != nil {
		return err
	}
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM form_schema.editor_media WHERE draft_id=$1`, draft).Scan(&count); err != nil {
		return err
	}
	if count+added > editorMediaCount {
		return requestError{422, "Batas 30 aset termasuk riwayat formulir telah tercapai."}
	}
	return nil
}

func pinEditorMedia(ctx context.Context, tx pgx.Tx, draft string, layout *Layout, theme *Theme) error {
	ids := shared.EditorMediaIDs(layout, theme)
	if len(ids) == 0 {
		return nil
	}
	result, err := tx.Exec(ctx, `UPDATE form_schema.editor_media SET expires_at=NULL
		WHERE draft_id=$1 AND asset_id::text=ANY($2::text[]) AND (expires_at IS NULL OR expires_at>now())`, draft, ids)
	if err == nil && result.RowsAffected() != int64(len(ids)) {
		return requestError{422, "Satu atau lebih gambar bukan milik draf ini atau sudah kedaluwarsa."}
	}
	return err
}

type editorMediaOwner struct{ draft, template string }

func copyEditorMedia(ctx context.Context, tx pgx.Tx, source, destination editorMediaOwner, ids []string, staged bool) error {
	if len(ids) == 0 {
		return nil
	}
	result, err := tx.Exec(ctx, `INSERT INTO form_schema.editor_media(asset_id,draft_id,template_id,mime,body,expires_at)
		SELECT asset_id,$3,$4,mime,body,CASE WHEN $6 THEN now()+interval '24 hours' END
		FROM form_schema.editor_media WHERE
		(draft_id=$1 OR template_id=$2) AND asset_id::text=ANY($5::text[]) AND expires_at IS NULL
		ON CONFLICT DO NOTHING`, nullable(source.draft), nullable(source.template), nullable(destination.draft),
		nullable(destination.template), ids, staged)
	if err == nil && !staged && result.RowsAffected() != int64(len(ids)) {
		return requestError{422, "Gambar sumber tidak tersedia."}
	}
	return err
}

func writeEditorMedia(w http.ResponseWriter, mime string, body []byte) {
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(body)
}

func (s *server) readEditorMedia(w http.ResponseWriter, r *http.Request, scope requestScope) {
	asset := r.PathValue("asset")
	if !validID(asset) {
		writeError(w, pgx.ErrNoRows)
		return
	}
	var mime string
	var body []byte
	err := s.scoped(r.Context(), scope, func(tx pgx.Tx) error {
		return tx.QueryRow(r.Context(), `SELECT mime,body FROM form_schema.editor_media
			WHERE (draft_id=$1 OR template_id=$2) AND asset_id=$3 AND (expires_at IS NULL OR expires_at>now())`,
			nullable(r.PathValue("draft")), nullable(r.PathValue("template")), asset).Scan(&mime, &body)
	})
	if err != nil {
		writeError(w, err)
		return
	}
	writeEditorMedia(w, mime, body)
}

func (s *server) readPublishedEditorMedia(w http.ResponseWriter, r *http.Request) {
	formID, asset := r.PathValue("form"), r.PathValue("asset")
	if !validID(formID) || !validID(asset) {
		writeError(w, pgx.ErrNoRows)
		return
	}
	// Hanya Submission yang mengetahui versi efektif. Gunakan tujuan
	// internal tetap dan gagal tertutup jika pemeriksaan tidak berhasil.
	check, err := http.NewRequestWithContext(r.Context(), http.MethodGet,
		"http://submission-engine-service:8083/editor-media-access/"+formID+"/"+asset, nil)
	if err != nil {
		writeError(w, err)
		return
	}
	for _, header := range []string{"X-Intake-Ticket", "X-Edit-Media-Ticket"} {
		if value := r.Header.Get(header); value != "" && len(value) <= 4096 {
			check.Header.Set(header, value)
		}
	}
	reply, err := s.client.Do(check)
	if err != nil {
		writeError(w, requestError{503, "Pemeriksaan media belum tersedia."})
		return
	}
	defer reply.Body.Close()
	if reply.StatusCode != http.StatusNoContent {
		if slices.Contains([]int{403, 404, 409, 410}, reply.StatusCode) {
			writeError(w, pgx.ErrNoRows)
		} else {
			writeError(w, requestError{503, "Pemeriksaan media belum tersedia."})
		}
		return
	}
	var mime string
	var body []byte
	err = s.pool.QueryRow(r.Context(), "SELECT mime,body FROM form_schema.read_published_editor_media($1,$2)", formID, asset).Scan(&mime, &body)
	if err != nil {
		if !errors.Is(err, pgx.ErrNoRows) {
			writeError(w, err)
			return
		}
		writeError(w, requestError{404, "Gambar tidak tersedia."})
		return
	}
	writeEditorMedia(w, mime, body)
}

func editorMediaUploadDeadline(w http.ResponseWriter) {
	controller := http.NewResponseController(w)
	_ = controller.SetReadDeadline(time.Now().Add(20 * time.Second))
	_ = controller.SetWriteDeadline(time.Now().Add(45 * time.Second))
}
