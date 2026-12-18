package application

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/submission/internal/domain"
)

var shortName = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

func validShortName(value string) bool {
	return len(value) >= 3 && len(value) <= 48 && shortName.MatchString(value)
}

type shortLinkState struct {
	Slug     string `json:"slug"`
	Revision int    `json:"revision"`
	CanEdit  bool   `json:"can_edit"`
	Status   string `json:"status"`
}

func loadShortLink(ctx context.Context, tx pgx.Tx, formID string) (shortLinkState, error) {
	link := shortLinkState{Status: "UNPUBLISHED"}
	err := tx.QueryRow(ctx, `SELECT coalesce(slug,''),revision FROM submission.short_links WHERE form_id=$1`, formID).Scan(&link.Slug, &link.Revision)
	if err != nil && err != pgx.ErrNoRows {
		return link, err
	}
	var gateStatus, mode string
	err = tx.QueryRow(ctx, `SELECT g.status,coalesce(v.settings->>'access_mode','')
		FROM submission.form_gates g LEFT JOIN submission.form_versions v ON v.form_id=g.form_id AND v.version=g.version
		WHERE g.form_id=$1`, formID).Scan(&gateStatus, &mode)
	if err == pgx.ErrNoRows {
		return link, nil
	}
	if err != nil {
		return link, err
	}
	switch {
	case gateStatus == "CLOSED" || gateStatus == "ARCHIVED":
		link.Status = gateStatus
	case gateStatus == "PUBLISHED" && mode != "PUBLIC":
		link.Status = "RESTRICTED"
	case gateStatus == "PUBLISHED" && mode == "PUBLIC":
		link.Status, link.CanEdit = "AVAILABLE", true
	}
	return link, nil
}

func (service *Responses) manageShortLink(ctx context.Context, command *pb.ResponseCommand) (*pb.ResponseResult, error) {
	if command.Access != "OWNER" {
		return nil, status.Error(codes.PermissionDenied, "Pengaturan tautan khusus pemilik formulir.")
	}
	var input struct {
		Slug     string `json:"slug"`
		Revision *int   `json:"revision"`
	}
	if len(command.PayloadJson) > 512 || domain.Decode(command.PayloadJson, &input) != nil ||
		(command.Action != "LINK_GET" && (input.Revision == nil || *input.Revision < 0)) {
		return nil, status.Error(codes.InvalidArgument, "Permintaan pengaturan tautan tidak valid.")
	}
	if command.Action == "LINK_SET" && !validShortName(input.Slug) {
		return nil, status.Error(codes.InvalidArgument, "Gunakan 3–48 huruf kecil, angka atau tanda hubung tunggal di antara kata.")
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	var link shortLinkState
	err := pgx.BeginFunc(ctx, service.Pool, func(tx pgx.Tx) error {
		if err := setIntakeScope(ctx, tx, command.EntityId, command.UnitId); err != nil {
			return err
		}
		if command.Action != "LINK_GET" {
			// Selaraskan mutasi nama dengan publikasi, penutupan dan penghapusan.
			if err := lockIntake(ctx, tx, command.FormId); err != nil {
				return err
			}
		}
		var err error
		link, err = loadShortLink(ctx, tx, command.FormId)
		if err != nil || command.Action == "LINK_GET" {
			return err
		}
		if *input.Revision != link.Revision {
			return status.Error(codes.Aborted, "Tautan sudah diubah pada sesi lain. Muat ulang sebelum menyimpan.")
		}
		slug := ""
		if command.Action == "LINK_SET" {
			if !link.CanEdit {
				return status.Error(codes.FailedPrecondition, "Tautan singkat hanya bisa ditetapkan pada formulir publik yang sudah terbit.")
			}
			slug = input.Slug
			// Indeks unik global juga melindungi dua pemilik yang memilih nama sama.
			if _, err = tx.Exec(ctx, `INSERT INTO submission.short_link_names(slug,form_id,entity_id,unit_id)
			 VALUES($1,$2,$3,$4) ON CONFLICT(slug) DO NOTHING`, slug, command.FormId, command.EntityId, nullable(command.UnitId)); err != nil {
				return err
			}
			var owns bool
			if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM submission.short_link_names WHERE slug=$1 AND form_id=$2)`, slug, command.FormId).Scan(&owns); err != nil {
				return err
			}
			if !owns {
				return status.Error(codes.AlreadyExists, "Nama tautan tidak tersedia. Pilih nama lain.")
			}
		}
		if link.Slug == slug {
			return nil
		}
		if _, err = tx.Exec(ctx, `INSERT INTO submission.short_links(form_id,entity_id,unit_id,slug,revision)
		 VALUES($1,$2,$3,$4,1) ON CONFLICT(form_id) DO UPDATE SET slug=excluded.slug, revision=short_links.revision+1, updated_at=now()`,
			command.FormId, command.EntityId, nullable(command.UnitId), nullable(slug)); err != nil {
			return err
		}
		link.Slug = slug
		link.Revision++
		return nil
	})
	if err != nil {
		if _, known := status.FromError(err); known {
			return nil, err
		}
		return nil, status.Error(codes.Unavailable, "Pengaturan tautan belum tersedia. Muat ulang lalu coba lagi.")
	}
	encoded, _ := json.Marshal(link)
	return &pb.ResponseResult{BodyJson: encoded}, nil
}

func (service *Intake) redirectShortLink(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	const unavailable = "Tautan formulir tidak tersedia. Periksa alamat atau minta tautan terbaru kepada pembuat formulir."
	name := r.PathValue("slug")
	if !validShortName(name) {
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, unavailable)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	var id *string
	if err := service.Pool.QueryRow(ctx, `SELECT submission.resolve_short_link($1)`, name).Scan(&id); err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = io.WriteString(w, "Tautan belum dapat dibuka. Coba lagi sebentar.")
		return
	}
	if id == nil || !intakeID.MatchString(*id) {
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, unavailable)
		return
	}
	// Lokasi selalu internal dan dibentuk dari UUID hasil resolver. Query masuk
	// tidak diteruskan, sehingga tidak dapat menyuntikkan token atau tujuan lain.
	w.Header().Set("Location", "/f/"+*id)
	w.WriteHeader(http.StatusFound)
}
