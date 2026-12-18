package forms

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	shared "teman-dinamis/contracts/form"
	sharedquiz "teman-dinamis/contracts/quiz"
	"time"
)

type PublicationSettings struct {
	EmbedOrigins []string   `json:"embed_origins,omitempty"`
	AccessMode   string     `json:"access_mode"`
	Indexable    bool       `json:"indexable"`
	Timezone     string     `json:"timezone"`
	StartsAt     *time.Time `json:"starts_at,omitempty"`
	EndsAt       *time.Time `json:"ends_at,omitempty"`
	Quota        *int64     `json:"quota,omitempty"`
	SSOProvider  string     `json:"sso_provider,omitempty"`
	CollectEmail bool       `json:"collect_email,omitempty"`
	CollectName  bool       `json:"collect_name,omitempty"`
	AllowEdit    bool       `json:"allow_response_edit,omitempty"`
}

func (s PublicationSettings) validate() error {
	if !shared.ValidEmbedOrigins(s.EmbedOrigins) {
		return errors.New("Daftar embed harus maksimal 10 origin HTTPS eksplisit, tanpa wildcard, jalur atau duplikat. HTTP hanya untuk localhost.")
	}
	if !slices.Contains([]string{"PUBLIC", "TOKEN", "SSO"}, s.AccessMode) {
		return errors.New("Mode akses tidak sah.")
	}
	if s.Indexable && s.AccessMode != "PUBLIC" {
		return errors.New("Pengindeksan hanya untuk mode publik.")
	}
	if _, err := time.LoadLocation(s.Timezone); err != nil {
		return errors.New("Zona waktu IANA tidak sah.")
	}
	if s.StartsAt != nil && s.EndsAt != nil && !s.StartsAt.Before(*s.EndsAt) {
		return errors.New("Jadwal mulai harus sebelum jadwal selesai.")
	}
	if s.Quota != nil && (*s.Quota < 1 || *s.Quota > 1000000000) {
		return errors.New("Kuota harus 1–1.000.000.000 atau kosong.")
	}
	if !textLength(s.SSOProvider, 100, false) || (s.SSOProvider != "" && s.AccessMode != "SSO") {
		return errors.New("Provider SSO hanya pada mode SSO.")
	}
	return nil
}

type Workflow struct {
	DraftID                   string              `json:"draft_id"`
	Code                      string              `json:"code"`
	Revision                  int                 `json:"revision"`
	ReviewRequired            bool                `json:"review_required"`
	ReviewState               string              `json:"review_state"`
	ReviewRevision            *int                `json:"review_revision"`
	ApprovedRevision          *int                `json:"approved_revision"`
	ApprovedBy                string              `json:"approved_by"`
	ApprovedAt                *time.Time          `json:"approved_at"`
	Reason                    string              `json:"reason"`
	Settings                  PublicationSettings `json:"settings"`
	DesiredStatus             string              `json:"desired_status"`
	EffectiveStatus           string              `json:"effective_status"`
	DesiredVersion            *int                `json:"desired_version"`
	EffectiveVersion          *int                `json:"effective_version"`
	Sequence                  int64               `json:"sequence"`
	AckedSequence             int64               `json:"acked_sequence"`
	UpdatedAt                 time.Time           `json:"updated_at"`
	Pending                   bool                `json:"pending"`
	CanApprove                bool                `json:"can_approve"`
	OwnerConfirmationRequired bool                `json:"owner_confirmation_required"`
	Delivery                  *Delivery           `json:"delivery,omitempty"`
}
type Delivery struct {
	ID          string    `json:"id"`
	Status      string    `json:"status"`
	Attempts    int       `json:"attempts"`
	Error       string    `json:"error"`
	NextAttempt time.Time `json:"next_attempt"`
}
type workflowInput struct {
	DraftRevision  int                  `json:"draft_revision"`
	Revision       int                  `json:"revision"`
	RequestID      string               `json:"request_id"`
	Settings       *PublicationSettings `json:"settings,omitempty"`
	ReviewRequired *bool                `json:"review_required,omitempty"`
	Reason         string               `json:"reason,omitempty"`
}
type VersionSnapshot struct {
	FormID         string              `json:"form_id"`
	EntityID       string              `json:"entity_id"`
	UnitID         string              `json:"unit_id"`
	SourceRevision int                 `json:"source_revision"`
	Title          string              `json:"title"`
	Fields         []Field             `json:"fields"`
	Metadata       Metadata            `json:"metadata"`
	Compiled       json.RawMessage     `json:"compiled_schema"`
	Settings       PublicationSettings `json:"settings"`
	ReviewRequired bool                `json:"review_required"`
	ApprovedBy     string              `json:"approved_by"`
	ApprovedAt     *time.Time          `json:"approved_at"`
}
type Version struct {
	ID        string          `json:"id"`
	Number    int             `json:"version"`
	Digest    string          `json:"digest"`
	Snapshot  VersionSnapshot `json:"snapshot"`
	CreatedAt time.Time       `json:"created_at"`
}
type Projection struct {
	Theme       *Theme                         `json:"theme,omitempty"`
	Title       string                         `json:"title"`
	Description string                         `json:"description"`
	Fields      []Field                        `json:"fields"`
	Compiled    json.RawMessage                `json:"compiled_schema"`
	Layout      *Layout                        `json:"layout,omitempty"`
	Mode        string                         `json:"mode,omitempty"`
	PDPNotice   *shared.PDPNotice              `json:"pdp_notice,omitempty"`
	Exam        *sharedquiz.PublicExamSettings `json:"exam,omitempty"`
}
type Command struct {
	Protocol      string               `json:"protocol"`
	ID            string               `json:"command_id"`
	FormID        string               `json:"form_id"`
	EntityID      string               `json:"entity_id"`
	UnitID        string               `json:"unit_id"`
	Sequence      int64                `json:"sequence"`
	Version       int                  `json:"version"`
	VersionHash   string               `json:"version_hash"`
	Status        string               `json:"status"`
	CorrelationID string               `json:"correlation_id"`
	Settings      *PublicationSettings `json:"settings,omitempty"`
	Projection    *Projection          `json:"projection,omitempty"`
}

func digest(value any) string {
	raw, _ := json.Marshal(value)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func (w Workflow) editableStatus() string {
	if w.OwnerConfirmationRequired {
		return w.EffectiveStatus
	}
	return w.DesiredStatus
}

func retiredReview(action string) bool {
	return slices.Contains([]string{"request-review", "approve", "return"}, action)
}

func checkTransition(action string, w Workflow, now time.Time) error {
	if w.editableStatus() == "ARCHIVED" {
		return requestError{409, "Formulir diarsipkan. Versi lama tetap tersedia."}
	}
	waitingForAck := w.Pending && !w.OwnerConfirmationRequired
	switch action {
	case "configure":
	case "publish":
		if waitingForAck {
			return requestError{409, "Tunggu ACK perintah aktif sebelum menerbitkan versi berikutnya."}
		}
		if w.Settings.EndsAt != nil && !w.Settings.EndsAt.After(now) {
			return requestError{422, "Jadwal penerimaan sudah berakhir."}
		}
	case "close":
		if w.editableStatus() != "PUBLISHED" {
			return requestError{409, "Hanya formulir yang diminta terbit dapat ditutup."}
		}
	case "reopen":
		if waitingForAck || w.EffectiveStatus != "CLOSED" || w.EffectiveVersion == nil {
			return requestError{409, "Buka kembali memerlukan versi tertutup yang telah diakui."}
		}
	case "archive":
	default:
		return requestError{404, "Tindakan tidak tersedia."}
	}
	return nil
}
