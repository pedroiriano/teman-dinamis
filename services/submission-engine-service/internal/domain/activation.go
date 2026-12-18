package domain

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"slices"

	jsonschema "github.com/santhosh-tekuri/jsonschema/v6"
	"google.golang.org/protobuf/proto"
	shared "teman-dinamis/contracts/form"
	pb "teman-dinamis/contracts/gen/activation/v1"
	"teman-dinamis/contracts/quiz"
)

var uuid = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
var hash = regexp.MustCompile(`^[0-9a-f]{64}$`)

type Projection struct {
	Theme       *shared.Theme            `json:"theme,omitempty"`
	Title       string                   `json:"title"`
	Description string                   `json:"description"`
	Fields      []Field                  `json:"fields"`
	Compiled    json.RawMessage          `json:"compiled_schema"`
	Layout      json.RawMessage          `json:"layout,omitempty"`
	Mode        string                   `json:"mode,omitempty"`
	PDPNotice   *shared.PDPNotice        `json:"pdp_notice,omitempty"`
	Exam        *quiz.PublicExamSettings `json:"exam,omitempty"`
}

type Field struct {
	ID          string          `json:"id"`
	Type        string          `json:"type"`
	Label       string          `json:"label"`
	Description string          `json:"description,omitempty"`
	Required    bool            `json:"required"`
	Config      json.RawMessage `json:"config,omitempty"`
	Options     []Option        `json:"options,omitempty"`
	Rows        []Option        `json:"rows,omitempty"`
	Columns     []Option        `json:"columns,omitempty"`
	Condition   json.RawMessage `json:"condition,omitempty"`
}

type Option struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Group    string `json:"group,omitempty"`
	Required *bool  `json:"required,omitempty"`
}

// Decode memakai allowlist properti. Batas gRPC melindungi ukuran total pesan.
func Decode(raw []byte, target any) error {
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	decoder.UseNumber()
	if decoder.Decode(target) != nil || decoder.Decode(new(any)) != io.EOF {
		return errors.New("JSON tidak sesuai kontrak")
	}
	return nil
}

func Validate(command *pb.ActivationCommand) (Projection, error) {
	var projection Projection
	if command.Protocol != "td.activation.v1" || !uuid.MatchString(command.CommandId) || !uuid.MatchString(command.FormId) ||
		!uuid.MatchString(command.EntityId) || command.UnitId != "" && !uuid.MatchString(command.UnitId) ||
		!uuid.MatchString(command.CorrelationId) || command.Sequence <= 0 ||
		!slices.Contains([]string{"PUBLISHED", "CLOSED", "ARCHIVED"}, command.Status) {
		return projection, errors.New("identitas command tidak valid")
	}
	if command.Version == 0 && command.Status == "ARCHIVED" && command.VersionHash == "" &&
		len(command.ProjectionJson) == 0 && len(command.SettingsJson) == 0 {
		return projection, nil
	}
	if command.Version < 1 || !hash.MatchString(command.VersionHash) ||
		Decode(command.ProjectionJson, &projection) != nil || len(projection.Fields) < 1 || len(projection.Fields) > 100 ||
		!slices.Contains([]string{"", "FORM", "SURVEY", "QUIZ"}, projection.Mode) || !projection.Theme.Valid() ||
		!shared.ValidPDPNotice(projection.PDPNotice) {
		return projection, errors.New("snapshot tidak valid")
	}
	var settings struct {
		EmbedOrigins []string `json:"embed_origins,omitempty"`
		AccessMode   string   `json:"access_mode"`
		Index        bool     `json:"indexable"`
		Timezone     string   `json:"timezone"`
		Starts       any      `json:"starts_at,omitempty"`
		Ends         any      `json:"ends_at,omitempty"`
		Quota        *int     `json:"quota,omitempty"`
		SSOProvider  string   `json:"sso_provider,omitempty"`
		CollectEmail bool     `json:"collect_email,omitempty"`
		CollectName  bool     `json:"collect_name,omitempty"`
		AllowEdit    bool     `json:"allow_response_edit,omitempty"`
	}
	// Snapshot sumber telah divalidasi pemilik. Decode di sini mencegah
	// properti privat masuk ke gerbang consumer melalui bentuk baru.
	if Decode(command.SettingsJson, &settings) != nil || !shared.ValidEmbedOrigins(settings.EmbedOrigins) {
		return projection, errors.New("pengaturan versi tidak valid")
	}
	var schema struct {
		Version    int                        `json:"x-schema-version"`
		Profile    string                     `json:"x-domain-validation"`
		Layout     json.RawMessage            `json:"x-layout"`
		Properties map[string]json.RawMessage `json:"properties"`
	}
	if json.Unmarshal(projection.Compiled, &schema) != nil {
		return projection, errors.New("skema kompilasi tidak valid")
	}
	hasLayout := len(projection.Layout) > 0 && string(projection.Layout) != "null"
	valid := schema.Profile == "teman-dinamis/1" && (schema.Version == 0 || schema.Version == 1) ||
		schema.Profile == "teman-dinamis/2" && schema.Version == 2 ||
		schema.Profile == "teman-dinamis/3" && schema.Version == 3 ||
		schema.Profile == "teman-dinamis/4" && schema.Version == 4
	if !valid || (schema.Profile == "teman-dinamis/3") != (hasLayout && schema.Profile != "teman-dinamis/4") {
		return projection, errors.New("profil belum didukung")
	}
	if (schema.Profile == "teman-dinamis/3" || (schema.Profile == "teman-dinamis/4" && hasLayout)) && !equalJSON(schema.Layout, projection.Layout) {
		return projection, errors.New("layout proyeksi tidak sesuai skema")
	}
	seen := map[string]bool{}
	for _, field := range projection.Fields {
		if !uuid.MatchString(field.ID) || seen[field.ID] || schema.Properties[field.ID] == nil ||
			!slices.Contains([]string{"text_short", "text_long", "select_combo", "radio_group", "checkbox_group", "number_currency",
				"datetime_picker", "rating_scale", "linear_scale", "matrix_grid", "matrix_checkbox", "file_attachment", "signature",
				"toggle", "counter", "tags", "slider", "address", "unique_numbering", "code_scanner", "gps_location", "audio", "rich_text"}, field.Type) {
			return projection, errors.New("tipe atau identitas pertanyaan tidak didukung")
		}
		seen[field.ID] = true
	}
	if len(seen) != len(schema.Properties) {
		return projection, errors.New("daftar pertanyaan dan skema berbeda")
	}
	compiler := jsonschema.NewCompiler()
	compiler.UseLoader(denyLoader{})
	compiler.DefaultDraft(jsonschema.Draft2020)
	compiler.AssertFormat()
	var document any
	if Decode(projection.Compiled, &document) != nil || compiler.AddResource("https://schemas.teman-dinamis.example/activation", document) != nil {
		return projection, errors.New("skema tidak dapat dibaca")
	}
	if _, err := compiler.Compile("https://schemas.teman-dinamis.example/activation"); err != nil {
		return projection, errors.New("skema tidak dapat dikompilasi")
	}
	return projection, nil
}

type denyLoader struct{}

func (denyLoader) Load(_ string) (any, error) {
	return nil, errors.New("referensi skema eksternal ditolak")
}

func equalJSON(left, right []byte) bool {
	var a, b any
	if Decode(left, &a) != nil || Decode(right, &b) != nil {
		return false
	}
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return bytes.Equal(x, y)
}

func PayloadHash(command *pb.ActivationCommand) string {
	raw, _ := proto.MarshalOptions{Deterministic: true}.Marshal(command)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}
