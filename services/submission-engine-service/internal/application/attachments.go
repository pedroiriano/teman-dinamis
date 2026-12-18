package application

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"teman-dinamis/contracts/assetmedia"
	shared "teman-dinamis/contracts/form"
)

const attachmentLimit = 25 * 1024 * 1024

type attachment struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	MIME string `json:"mime"`
	Size int    `json:"size"`
}

func attachmentField(gate intakeGate, id string) (shared.Field, bool) {
	for _, field := range gate.Projection.Fields {
		if field.ID == id && (field.Type == "file_attachment" || field.Type == "signature" || field.Type == "audio") {
			return field, true
		}
	}
	return shared.Field{}, false
}

func (service *Intake) uploadAttachment(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	ticket, err := service.attachmentTicket(r)
	if err != nil {
		service.fail(w, err)
		return
	}
	if service.ScannerAddress == "" {
		service.fail(w, refuse(503, "SCAN_UNAVAILABLE", "Pemindai berkas belum tersedia."))
		return
	}
	select {
	case service.uploadSlots <- struct{}{}:
		defer func() { <-service.uploadSlots }()
	default:
		service.fail(w, refuse(429, "UPLOAD_BUSY", "Antrean unggah penuh. Coba sebentar lagi."))
		return
	}
	ctrl := http.NewResponseController(w)
	_ = ctrl.SetReadDeadline(time.Now().Add(60 * time.Second))
	_ = ctrl.SetWriteDeadline(time.Now().Add(85 * time.Second))
	fieldID := r.PathValue("field")
	var field shared.Field
	ctx, cancel := context.WithTimeout(r.Context(), 80*time.Second)
	defer cancel()
	readPolicy := func(tx pgx.Tx) error {
		if err := setIntakeScope(ctx, tx, ticket.Entity, ticket.Unit); err != nil {
			return err
		}
		gate, err := readGate(ctx, tx, ticket.Form)
		if err != nil {
			return err
		}
		if err := checkParticipantGate(ctx, tx, gate, ticket, time.Now(), false); err != nil {
			return err
		}
		var ok bool
		field, ok = attachmentField(gate, fieldID)
		if !ok {
			return refuse(404, "NOT_FOUND", "Isian lampiran tidak tersedia.")
		}
		return nil
	}
	if err := pgx.BeginFunc(ctx, service.Pool, readPolicy); err != nil {
		service.fail(w, err)
		return
	}
	limit := min(field.Config.MaxBytes, attachmentLimit)
	maxFiles := field.Config.MaxFiles
	if field.Type == "signature" {
		if !slices.Contains(field.Config.SignatureMethods, r.Header.Get("X-Signature-Method")) {
			service.fail(w, refuse(422, "SIGNATURE_METHOD", "Metode tanda tangan tidak diizinkan."))
			return
		}
		limit, maxFiles = signatureLimit, 1
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit+8192)
	reader, err := r.MultipartReader()
	if err != nil {
		service.fail(w, refuse(400, "INVALID_UPLOAD", "Kirim satu berkas melalui Dropzone."))
		return
	}
	part, err := reader.NextPart()
	if err != nil || part.FormName() != "file" {
		service.fail(w, refuse(400, "INVALID_UPLOAD", "Kirim satu berkas melalui Dropzone."))
		return
	}
	name := part.FileName()
	if !validAttachmentName(name) {
		service.fail(w, refuse(422, "INVALID_UPLOAD", "Nama berkas tidak valid."))
		return
	}
	body, err := io.ReadAll(io.LimitReader(part, limit+1))
	if err != nil || int64(len(body)) > limit {
		service.fail(w, refuse(413, "FILE_TOO_LARGE", "Berkas melampaui batas ukuran."))
		return
	}
	if _, err = reader.NextPart(); err != io.EOF {
		service.fail(w, refuse(400, "INVALID_UPLOAD", "Unggah satu berkas per permintaan."))
		return
	}
	mime := actualAttachmentMIME(body)
	if field.Type == "signature" && mime != "image/png" || field.Type != "signature" && (mime == "" || !slices.Contains(field.Config.MIMETypes, mime)) {
		service.fail(w, refuse(422, "FILE_TYPE", "Isi berkas tidak cocok dengan jenis yang diizinkan."))
		return
	}
	// Byte hanya diproses di area karantina request. Penyimpanan atau binding
	// baru boleh terjadi setelah pemindai mengembalikan hasil bersih eksplisit.
	infected, err := assetmedia.Scan(ctx, service.ScannerAddress, body)
	if err != nil {
		service.fail(w, refuse(503, "SCAN_UNAVAILABLE", "Pemindaian belum selesai. Coba unggah kembali."))
		return
	}
	if infected {
		service.fail(w, refuse(422, "FILE_UNSAFE", "Pemindai menolak berkas ini."))
		return
	}
	if field.Type == "signature" {
		body, err = sanitizeSignature(body)
		if err != nil {
			service.fail(w, refuse(422, "INVALID_SIGNATURE", err.Error()))
			return
		}
		name = "tanda-tangan.png"
	}
	file := attachment{ID: randomID(), Name: name, MIME: mime, Size: len(body)}
	err = pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if err := lockIntake(ctx, tx, ticket.Form); err != nil {
			return err
		}
		if err := readPolicy(tx); err != nil {
			return err
		}
		if !time.Now().Before(ticket.Expires) {
			return refuse(410, "TICKET_EXPIRED", "Sesi pengisian berakhir.")
		}
		if field.Type == "signature" {
			// Jika percabangan atau putus koneksi membuang referensi lokal,
			// ganti staging lama dalam transaksi yang sama. Aset terikat tetap utuh.
			if _, err := tx.Exec(ctx, `DELETE FROM submission.attachment_assets
				WHERE form_id=$1 AND version=$2 AND ticket_id=$3 AND field_id=$4 AND response_id IS NULL`,
				ticket.Form, ticket.Version, ticket.ID, fieldID); err != nil {
				return err
			}
		}
		var files int
		var sessionBytes, formBytes int64
		if err := tx.QueryRow(ctx, `SELECT count(*) FILTER(WHERE ticket_id=$2 AND field_id=$3),
			coalesce(sum(size) FILTER(WHERE ticket_id=$2),0),coalesce(sum(size),0) FROM submission.attachment_assets
			WHERE form_id=$1 AND response_id IS NULL AND expires_at>now()`, ticket.Form, ticket.ID, fieldID).Scan(&files, &sessionBytes, &formBytes); err != nil {
			return err
		}
		if files >= maxFiles || sessionBytes+int64(file.Size) > 100*1024*1024 || formBytes+int64(file.Size) > 512*1024*1024 {
			return refuse(422, "UPLOAD_LIMIT", "Batas lampiran tercapai. Hapus lampiran lain atau coba lagi nanti.")
		}
		_, err := tx.Exec(ctx, `INSERT INTO submission.attachment_assets(id,form_id,entity_id,unit_id,version,ticket_id,field_id,name,mime,body,expires_at)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, file.ID, ticket.Form, ticket.Entity, nullable(ticket.Unit), ticket.Version, ticket.ID, fieldID, file.Name, file.MIME, body, ticket.Expires)
		return err
	})
	if err != nil {
		service.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(file)
}

func (service *Intake) attachmentTicket(r *http.Request) (intakeTicket, error) {
	if r.Header.Get("Origin") != service.Origin {
		return intakeTicket{}, refuse(403, "ORIGIN", "Asal permintaan ditolak.")
	}
	ticket, err := openTicket(service.Key, r.Header.Get("X-Intake-Ticket"))
	if err != nil || ticket.Form != r.PathValue("form") || !intakeID.MatchString(ticket.ID) {
		return intakeTicket{}, refuse(403, "INVALID_TICKET", "Tiket pengisian tidak valid.")
	}
	if !time.Now().Before(ticket.Expires) {
		return intakeTicket{}, refuse(410, "TICKET_EXPIRED", "Sesi pengisian berakhir.")
	}
	return ticket, nil
}

func (service *Intake) discardAttachment(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	ticket, err := service.attachmentTicket(r)
	if err != nil {
		service.fail(w, err)
		return
	}
	assetID := r.PathValue("asset")
	if !intakeID.MatchString(assetID) {
		service.fail(w, refuse(404, "NOT_FOUND", "Lampiran tidak tersedia."))
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	err = pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if err := setIntakeScope(ctx, tx, ticket.Entity, ticket.Unit); err != nil {
			return err
		}
		if err := lockIntake(ctx, tx, ticket.Form); err != nil {
			return err
		}
		if ticket.Grant != "" {
			gate, err := readGate(ctx, tx, ticket.Form)
			if err != nil {
				return err
			}
			if err := checkParticipantGate(ctx, tx, gate, ticket, time.Now(), false); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `DELETE FROM submission.attachment_assets WHERE id=$1 AND form_id=$2 AND version=$3 AND ticket_id=$4 AND response_id IS NULL`, assetID, ticket.Form, ticket.Version, ticket.ID)
		return err
	})
	if err != nil {
		service.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func bindAttachments(ctx context.Context, tx pgx.Tx, ticket intakeTicket, projection publicSnapshot, answers map[string]any, responseID string) error {
	for _, field := range projection.Fields {
		if field.Type == "signature" && answers[field.ID] != nil {
			if err := bindSignature(ctx, tx, ticket, field.ID, answers[field.ID], responseID); err != nil {
				return err
			}
			continue
		}
		if field.Type != "file_attachment" && field.Type != "audio" || answers[field.ID] == nil {
			continue
		}
		var files []attachment
		raw, _ := json.Marshal(answers[field.ID])
		if json.Unmarshal(raw, &files) != nil {
			return refuse(422, "INVALID_ATTACHMENT", "Lampiran tidak valid.")
		}
		for _, file := range files {
			result, err := tx.Exec(ctx, `UPDATE submission.attachment_assets SET response_id=$8
				WHERE id=$1 AND form_id=$2 AND version=$3 AND ticket_id=$4 AND field_id=$5
				  AND name=$6 AND mime=$7 AND size=$9 AND response_id IS NULL AND expires_at>now()`,
				file.ID, ticket.Form, ticket.Version, ticket.ID, field.ID, file.Name, file.MIME, responseID, file.Size)
			if err != nil {
				return err
			}
			if result.RowsAffected() != 1 {
				return intakeError{Status: 422, Code: "INVALID_ATTACHMENT", Message: "Lampiran perlu diunggah kembali pada sesi ini.", Fields: map[string]string{field.ID: "Lampiran tidak tersedia pada sesi ini."}}
			}
		}
	}
	return nil
}

func validAttachmentName(name string) bool {
	return name != "" && name != "." && name != ".." && utf8.ValidString(name) && utf8.RuneCountInString(name) <= 255 &&
		strings.IndexFunc(name, func(r rune) bool { return unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || r == '/' || r == '\\' }) < 0
}

func actualAttachmentMIME(body []byte) string {
	switch mime := http.DetectContentType(body); mime {
	case "image/png", "image/jpeg":
		config, _, err := image.DecodeConfig(bytes.NewReader(body))
		if err == nil && config.Width > 0 && config.Width <= 8000 && config.Height > 0 && config.Height <= 8000 && config.Width*config.Height <= 32_000_000 {
			return mime
		}
	case "application/pdf":
		if bytes.HasPrefix(body, []byte("%PDF-")) && bytes.HasSuffix(bytes.TrimSpace(body), []byte("%%EOF")) {
			return mime
		}
	case "application/zip":
		reader, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
		if err != nil || len(reader.File) > 2000 {
			return ""
		}
		var size uint64
		var words, sheets, types bool
		for _, file := range reader.File {
			if file.UncompressedSize64 > 150*1024*1024 || file.Flags&1 != 0 {
				return ""
			}
			size += file.UncompressedSize64
			name := strings.ToLower(file.Name)
			if size > 150*1024*1024 || strings.Contains(name, "vbaproject") || strings.Contains(name, "macrosheets") || strings.Contains(name, "../") {
				return ""
			}
			words = words || name == "word/document.xml"
			sheets = sheets || name == "xl/workbook.xml"
			types = types || name == "[content_types].xml"
		}
		if types && words != sheets {
			if words {
				return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
			}
			return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
		}
	case "application/ogg", "audio/ogg":
		if bytes.HasPrefix(body, []byte("OggS")) {
			return "audio/ogg"
		}
	case "audio/wave", "audio/wav", "audio/x-wav":
		if len(body) >= 12 && bytes.HasPrefix(body, []byte("RIFF")) && bytes.Equal(body[8:12], []byte("WAVE")) {
			return "audio/wav"
		}
	case "audio/mpeg":
		return "audio/mpeg"
	case "video/webm", "audio/webm":
		if len(body) >= 4 && body[0] == 0x1a && body[1] == 0x45 && body[2] == 0xdf && body[3] == 0xa3 {
			return "audio/webm"
		}
	case "video/mp4", "audio/mp4":
		if len(body) >= 12 && bytes.Equal(body[4:8], []byte("ftyp")) {
			return "audio/mp4"
		}
	case "application/octet-stream":
		if bytes.HasPrefix(body, []byte("OggS")) {
			return "audio/ogg"
		}
		if len(body) >= 12 && bytes.HasPrefix(body, []byte("RIFF")) && bytes.Equal(body[8:12], []byte("WAVE")) {
			return "audio/wav"
		}
		if len(body) >= 4 && body[0] == 0x1a && body[1] == 0x45 && body[2] == 0xdf && body[3] == 0xa3 {
			return "audio/webm"
		}
		if len(body) >= 3 && (bytes.HasPrefix(body, []byte("ID3")) || (body[0] == 0xff && (body[1]&0xe0) == 0xe0)) {
			return "audio/mpeg"
		}
		if len(body) >= 12 && bytes.Equal(body[4:8], []byte("ftyp")) {
			return "audio/mp4"
		}
	}
	return ""
}

func (service *Intake) RunAttachmentCleanup(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()
	for {
		work, cancel := context.WithTimeout(ctx, 5*time.Second)
		_, _ = service.Pool.Exec(work, `SELECT submission.purge_expired_attachments()`)
		cancel()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
