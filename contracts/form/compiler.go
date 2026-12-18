package form

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	jsonschema "github.com/santhosh-tekuri/jsonschema/v6"
)

type schemaObject = map[string]any

const legacyProfile = "teman-dinamis/1"
const expandedProfile = "teman-dinamis/2"
const layoutProfile = "teman-dinamis/3"
const extensionProfile = "teman-dinamis/4"
const maxDurationSeconds = 3599999

func isExtensionField(fieldType string) bool {
	return slices.Contains([]string{
		"toggle", "counter", "tags", "slider", "address",
		"unique_numbering", "code_scanner", "gps_location", "audio", "rich_text",
	}, fieldType)
}

func validationProfile(fields []Field) string {
	profile := legacyProfile
	for _, field := range fields {
		if isExtensionField(field.Type) || field.Config.UniqueValue {
			return extensionProfile
		}
		switch field.Type {
		case "linear_scale", "matrix_checkbox", "signature":
			profile = expandedProfile
		case "datetime_picker":
			if field.Config.Mode == "duration" {
				profile = expandedProfile
			}
		case "matrix_grid":
			if field.Config.UniqueColumn {
				profile = expandedProfile
			}
		case "rating_scale":
			if !slices.Contains([]int{5, 10}, field.Config.ScaleMax) ||
				!slices.Contains([]string{"numeric", "stars"}, field.Config.Appearance) {
				profile = expandedProfile
			}
		}
	}
	return profile
}

// Compile menghasilkan Draft 2020-12 dari field yang telah dinormalisasi dan
// divalidasi. Galat kompilasi wajib membatalkan transaksi penyimpanan.
func Compile(fields []Field) (json.RawMessage, error) {
	return CompileLayout(fields, nil)
}

func CompileLayout(fields []Field, layout *Layout) (json.RawMessage, error) {
	properties := schemaObject{}
	required := []string{}
	rules := []any{}
	for _, field := range fields {
		item := fieldSchema(field)
		item["title"] = field.Label
		item["x-field-type"] = field.Type
		item["x-config"] = field.Config
		properties[field.ID] = item
		// Branching menentukan bidang aktif berdasarkan jalur yang dilalui.
		// Enforce kehadiran di profil domain, setelah bentuk jawaban diperiksa.
		if layout != nil {
			continue
		}
		if field.Condition == nil {
			// unique_numbering diisi atomik oleh server saat penerimaan.
			if field.Required && field.Type != "unique_numbering" {
				required = append(required, field.ID)
			}
			continue
		}
		then := schemaObject{}
		if field.Required && field.Type != "unique_numbering" {
			then["required"] = []string{field.ID}
		}
		rules = append(rules, schemaObject{
			"if":   conditionSchema(*field.Condition, fields),
			"then": then,
			"else": schemaObject{"not": schemaObject{"required": []string{field.ID}}},
		})
	}
	profile := validationProfile(fields)
	root := schemaObject{"$schema": "https://json-schema.org/draft/2020-12/schema",
		"type": "object", "properties": properties, "additionalProperties": false,
		"x-domain-validation": profile}
	// Pertahankan keluaran lama persis untuk draf tanpa fitur R3.2 / P2.3.
	if profile == expandedProfile {
		root["x-schema-version"] = 2
	}
	if layout != nil {
		root["x-schema-version"] = 3
		root["x-domain-validation"] = layoutProfile
		root["x-layout"] = layout
	}
	if profile == extensionProfile {
		root["x-schema-version"] = 4
		root["x-domain-validation"] = extensionProfile
	}
	if len(required) > 0 {
		root["required"] = required
	}
	if len(rules) > 0 {
		root["allOf"] = rules
	}
	result, err := json.Marshal(root)
	if err != nil {
		return nil, err
	}
	if _, err := LoadSchema(result); err != nil {
		return nil, err
	}
	return result, nil
}

func conditionSchema(condition Condition, fields []Field) schemaObject {
	check := schemaObject{}
	switch condition.Operator {
	case "equals":
		check["const"] = condition.Value
	case "not_equals":
		check["not"] = schemaObject{"const": condition.Value}
	case "contains":
		check["contains"] = schemaObject{"const": condition.Value}
	case "not_empty":
		source := fields[slices.IndexFunc(fields, func(f Field) bool { return f.ID == condition.FieldID })]
		switch source.Type {
		case "text_short", "text_long", "rich_text", "code_scanner", "unique_numbering":
			// Sama dengan Unicode White_Space pada TrimSpace dan renderer.
			check["pattern"] = "[^\u0009-\u000d \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]"
		case "datetime_picker":
			if source.Config.Mode == "datetime" {
				check["minProperties"] = 3
			} else if source.Config.Mode != "duration" {
				check["minLength"] = 1
			}
		case "checkbox_group", "file_attachment", "tags", "audio":
			check["minItems"] = 1
		case "select_combo":
			if source.Config.Multiple {
				check["minItems"] = 1
			} else {
				check["minLength"] = 1
			}
		case "matrix_grid", "matrix_checkbox", "signature", "address", "gps_location":
			check["minProperties"] = 1
		}
	}
	return schemaObject{"required": []string{condition.FieldID}, "properties": schemaObject{condition.FieldID: check}}
}

func optionIDs(options []Option) []string {
	ids := make([]string, len(options))
	for i, o := range options {
		ids[i] = o.ID
	}
	return ids
}

var presetPatterns = map[string]string{
	"nik16": "^[0-9]{16}$", "nip18": "^[0-9]{18}$", "phone_id": `^(\+62|62|0)8[1-9][0-9]{6,11}$`,
	"numeric": "^[0-9]+$", "alphanumeric": "^[A-Za-z0-9]+$", "url": `^https?://`,
}

func fieldSchema(field Field) schemaObject {
	c := field.Config
	switch field.Type {
	case "text_short", "text_long", "rich_text":
		item := schemaObject{"type": "string"}
		min := 0
		if field.Required {
			min = 1
		}
		if c.MinLength != nil {
			min = max(min, *c.MinLength)
		}
		item["minLength"] = min
		if c.MaxLength != nil {
			item["maxLength"] = *c.MaxLength
		}
		if pattern, ok := presetPatterns[c.Format]; ok {
			item["pattern"] = pattern
		}
		if c.Format == "email" {
			item["format"] = "email"
		}
		if c.Format == "url" {
			item["format"] = "uri"
		}
		if c.Format == "custom" {
			item["pattern"] = c.Pattern
		}
		return item
	case "select_combo", "radio_group", "checkbox_group":
		item := schemaObject{"type": "string", "enum": optionIDs(field.Options)}
		if field.Type == "checkbox_group" || c.Multiple {
			array := schemaObject{"type": "array", "items": item, "uniqueItems": true}
			min := 0
			if field.Required {
				min = 1
			}
			if c.MinChoices != nil {
				min = max(min, *c.MinChoices)
			}
			array["minItems"] = min
			if c.MaxChoices != nil {
				array["maxItems"] = *c.MaxChoices
			}
			return array
		}
		if c.AllowOther {
			return schemaObject{"oneOf": []any{item, schemaObject{"type": "object", "properties": schemaObject{
				"other": schemaObject{"type": "string", "minLength": 1, "maxLength": 2000}},
				"required": []string{"other"}, "additionalProperties": false}}}
		}
		return item
	case "number_currency":
		item := schemaObject{"type": "number", "multipleOf": math.Pow10(-*c.Precision)}
		if c.Min != nil {
			item["minimum"] = *c.Min
		}
		if c.Max != nil {
			item["maximum"] = *c.Max
		}
		item["allOf"] = []any{schemaObject{"multipleOf": *c.Step}}
		return item
	case "datetime_picker":
		switch c.Mode {
		case "duration":
			return schemaObject{"type": "integer", "minimum": intOr(c.MinDuration, 0), "maximum": intOr(c.MaxDuration, maxDurationSeconds)}
		case "time":
			return schemaObject{"type": "string", "pattern": `^([01][0-9]|2[0-3]):[0-5][0-9]$`}
		case "datetime":
			return schemaObject{"type": "object", "properties": schemaObject{
				"date":     schemaObject{"type": "string", "format": "date"},
				"time":     schemaObject{"type": "string", "pattern": `^([01][0-9]|2[0-3]):[0-5][0-9]$`},
				"timezone": schemaObject{"const": c.Timezone}},
				"required": []string{"date", "time", "timezone"}, "additionalProperties": false}
		default:
			return schemaObject{"type": "string", "format": "date"}
		}
	case "rating_scale":
		return schemaObject{"type": "integer", "minimum": 1, "maximum": c.ScaleMax}
	case "linear_scale":
		return schemaObject{"type": "integer", "minimum": *c.ScaleStart, "maximum": *c.ScaleEnd}
	case "signature":
		return schemaObject{"type": "object", "properties": schemaObject{
			"asset_id": schemaObject{"type": "string", "format": "uuid"}},
			"required": []string{"asset_id"}, "additionalProperties": false}
	case "file_attachment", "audio":
		return schemaObject{"type": "array", "maxItems": c.MaxFiles, "minItems": func() int {
			if field.Required {
				return 1
			}
			return 0
		}(),
			"items": schemaObject{"type": "object", "properties": schemaObject{
				"id":   schemaObject{"type": "string", "format": "uuid"},
				"name": schemaObject{"type": "string", "minLength": 1, "maxLength": 255},
				"mime": schemaObject{"type": "string", "enum": c.MIMETypes},
				"size": schemaObject{"type": "integer", "minimum": 1, "maximum": c.MaxBytes}},
				"required": []string{"id", "name", "mime", "size"}, "additionalProperties": false},
			"uniqueItems": true}
	case "toggle":
		return schemaObject{"type": "boolean"}
	case "counter":
		item := schemaObject{"type": "integer"}
		if c.Min != nil {
			item["minimum"] = int(*c.Min)
		}
		if c.Max != nil {
			item["maximum"] = int(*c.Max)
		}
		return item
	case "slider":
		item := schemaObject{"type": "number"}
		if c.Min != nil {
			item["minimum"] = *c.Min
		}
		if c.Max != nil {
			item["maximum"] = *c.Max
		}
		return item
	case "tags":
		minItems := 0
		if field.Required {
			minItems = 1
		}
		return schemaObject{
			"type":        "array",
			"items":       schemaObject{"type": "string", "minLength": 1, "maxLength": 60},
			"uniqueItems": true,
			"minItems":    minItems,
			"maxItems":    intOr(c.MaxChoices, 20),
		}
	case "address":
		props := schemaObject{
			"street":      schemaObject{"type": "string", "maxLength": 300},
			"rt_rw":       schemaObject{"type": "string", "maxLength": 20},
			"kelurahan":   schemaObject{"type": "string", "maxLength": 100},
			"kecamatan":   schemaObject{"type": "string", "maxLength": 100},
			"kota":        schemaObject{"type": "string", "maxLength": 100},
			"postal_code": schemaObject{"type": "string", "pattern": "^([0-9]{5})?$"},
		}
		item := schemaObject{"type": "object", "properties": props, "additionalProperties": false}
		if field.Required {
			props["street"] = schemaObject{"type": "string", "minLength": 3, "maxLength": 300}
			props["kota"] = schemaObject{"type": "string", "minLength": 2, "maxLength": 100}
			item["required"] = []string{"street", "kota"}
		}
		return item
	case "unique_numbering":
		return schemaObject{"type": "string", "maxLength": 64}
	case "code_scanner":
		minLen := 0
		if field.Required {
			minLen = 1
		}
		return schemaObject{"type": "string", "minLength": minLen, "maxLength": intOr(c.MaxLength, 500)}
	case "gps_location":
		return schemaObject{
			"type": "object",
			"properties": schemaObject{
				"lat":      schemaObject{"type": "number", "minimum": -90, "maximum": 90},
				"lng":      schemaObject{"type": "number", "minimum": -180, "maximum": 180},
				"accuracy": schemaObject{"type": "number", "minimum": 0, "maximum": 100000},
			},
			"required":             []string{"lat", "lng"},
			"additionalProperties": false,
		}
	case "matrix_grid", "matrix_checkbox":
		props := schemaObject{}
		requiredRows := []string{}
		choices := optionIDs(field.Columns)
		for _, row := range field.Rows {
			column := schemaObject{"type": "string", "enum": choices}
			if field.Type == "matrix_checkbox" {
				props[row.ID] = schemaObject{"type": "array", "items": column, "uniqueItems": true,
					"minItems": *c.MinChoices, "maxItems": intOr(c.MaxChoices, len(choices))}
			} else {
				props[row.ID] = column
			}
			if row.Required == nil || *row.Required {
				requiredRows = append(requiredRows, row.ID)
			}
		}
		item := schemaObject{"type": "object", "properties": props, "additionalProperties": false}
		if len(requiredRows) > 0 {
			item["required"] = requiredRows
		}
		if field.Required {
			item["minProperties"] = 1
		}
		return item
	default:
		panic("field type must be validated before compilation")
	}
}

func intOr(value *int, fallback int) int {
	if value == nil {
		return fallback
	}
	return *value
}

// schemaCache menyimpan hasil kompilasi JSON Schema Draft 2020-12 yang bersifat immutable
// dan aman dibaca paralel lintas goroutine agar jalur submit tidak mengompilasi ulang skema.
var (
	schemaCacheMu sync.RWMutex
	schemaCache   = map[[32]byte]*jsonschema.Schema{}
)

const maxSchemaCacheEntries = 256

func LoadSchema(raw json.RawMessage) (*jsonschema.Schema, error) {
	key := sha256.Sum256(raw)
	schemaCacheMu.RLock()
	cached := schemaCache[key]
	schemaCacheMu.RUnlock()
	if cached != nil {
		return cached, nil
	}
	compiler := jsonschema.NewCompiler()
	compiler.DefaultDraft(jsonschema.Draft2020)
	compiler.AssertFormat()
	compiler.UseLoader(denyLoader{})
	var document any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&document); err != nil {
		return nil, err
	}
	const location = "https://schemas.teman-dinamis.example/draft"
	if err := compiler.AddResource(location, document); err != nil {
		return nil, err
	}
	compiled, err := compiler.Compile(location)
	if err != nil {
		return nil, err
	}
	schemaCacheMu.Lock()
	if len(schemaCache) >= maxSchemaCacheEntries {
		clear(schemaCache)
	}
	schemaCache[key] = compiled
	schemaCacheMu.Unlock()
	return compiled, nil
}

// ValidateAnswers menjalankan Draft 2020-12 dan profil domain yang dinyatakan
// snapshot. Verifikasi objek lampiran/tanda tangan milik layanan aset R4.2.
func ValidateAnswers(fields []Field, compiled json.RawMessage, answers map[string]any) error {
	var contract struct {
		Profile string  `json:"x-domain-validation"`
		Version int     `json:"x-schema-version"`
		Layout  *Layout `json:"x-layout"`
	}
	if err := json.Unmarshal(compiled, &contract); err != nil {
		return err
	}
	if contract.Profile == "" {
		contract.Profile = legacyProfile
	}
	expected := validationProfile(fields)
	if contract.Layout != nil && expected != extensionProfile {
		expected = layoutProfile
	}
	if contract.Profile != expected ||
		(contract.Profile == extensionProfile && contract.Version != 4) ||
		(contract.Profile == layoutProfile && contract.Version != 3) ||
		(contract.Profile == expandedProfile && contract.Version != 2) ||
		(contract.Profile == legacyProfile && contract.Version != 0 && contract.Version != 1) {
		return errors.New("versi skema atau profil domain tidak sesuai")
	}
	validator, err := LoadSchema(compiled)
	if err != nil {
		return err
	}
	if err := validator.Validate(answers); err != nil {
		return err
	}
	if contract.Layout != nil {
		if err := ValidateLayout(contract.Layout, fields); err != nil {
			return err
		}
		if _, err := EvaluateLayout(contract.Layout, fields, answers); err != nil {
			return err
		}
	}
	for _, field := range fields {
		value, exists := answers[field.ID]
		if !exists {
			continue
		}
		if err := validateFieldAnswer(field, value); err != nil {
			return FieldAnswerError{ID: field.ID, Err: err}
		}
	}
	return nil
}

func validateCalendar(config Config, value any) error {
	var canonical, date string
	switch config.Mode {
	case "datetime":
		object, ok := value.(map[string]any)
		if !ok {
			return errors.New("tanggal-waktu harus terstruktur")
		}
		date, _ = object["date"].(string)
		clock, _ := object["time"].(string)
		canonical = date + "T" + clock
		location, _ := time.LoadLocation(config.Timezone)
		local, err := time.ParseInLocation("2006-01-02T15:04", canonical, location)
		if err != nil || local.Format("2006-01-02T15:04") != canonical {
			return errors.New("waktu lokal tidak valid")
		}
	default:
		canonical, _ = value.(string)
		if config.Mode == "date" {
			date = canonical
		}
	}
	if config.MinDate != "" && canonical < config.MinDate || config.MaxDate != "" && canonical > config.MaxDate {
		return errors.New("tanggal atau waktu di luar rentang")
	}
	if date != "" {
		if slices.Contains(config.ExcludedDates, date) {
			return errors.New("tanggal diblokir")
		}
		t, err := time.Parse("2006-01-02", date)
		if err != nil || slices.Contains(config.ExcludedWeekdays, int(t.Weekday())) {
			return fmt.Errorf("hari tidak diizinkan")
		}
	}
	return nil
}

// denyLoader mencegah SSRF melalui referensi skema eksternal.
type denyLoader struct{}

func (denyLoader) Load(url string) (any, error) {
	return nil, errors.New("referensi eksternal tidak diizinkan")
}

// FieldAnswerError mempertahankan ID stabil tanpa menyertakan nilai jawaban.
type FieldAnswerError struct {
	ID  string
	Err error
}

func (err FieldAnswerError) Error() string { return err.Err.Error() }
func (err FieldAnswerError) Unwrap() error { return err.Err }
func validateFieldAnswer(field Field, value any) error {
	if field.Required {
		if text, ok := value.(string); ok && strings.TrimSpace(text) == "" {
			return errors.New("isian wajib kosong")
		}
	}
	switch field.Type {
	case "radio_group":
		if other, ok := value.(map[string]any); ok && strings.TrimSpace(other["other"].(string)) == "" {
			return errors.New("teks lainnya wajib diisi")
		}
	case "text_long", "rich_text":
		text, _ := value.(string)
		words := len(strings.Fields(text))
		if field.Config.MinWords != nil && words < *field.Config.MinWords || field.Config.MaxWords != nil && words > *field.Config.MaxWords {
			return errors.New("jumlah kata di luar batas")
		}
		if field.Type == "rich_text" {
			if err := ValidateRichText(text); err != nil {
				return err
			}
		}
	case "text_short":
		if field.Config.Format == "url" {
			u, err := url.Parse(value.(string))
			if err != nil || u.Hostname() == "" || !slices.Contains([]string{"http", "https"}, u.Scheme) {
				return errors.New("URL HTTP(S) tidak valid")
			}
		}
	case "datetime_picker":
		if field.Config.Mode != "duration" {
			if err := validateCalendar(field.Config, value); err != nil {
				return err
			}
		}
	case "matrix_grid":
		if field.Config.UniqueColumn {
			// Draft 2020-12 memvalidasi enum tiap baris. Keunikan
			// antarnilai properti adalah aturan profil domain v2.
			columns, ok := value.(map[string]any)
			if !ok {
				return errors.New("jawaban kisi harus terstruktur")
			}
			seen := map[string]bool{}
			for _, column := range columns {
				id, ok := column.(string)
				if !ok || seen[id] {
					return errors.New("satu kolom hanya dapat dipilih satu kali")
				}
				seen[id] = true
			}
		}
	case "file_attachment", "audio":
		encoded, _ := json.Marshal(value)
		var files []struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(encoded, &files)
		seen := map[string]bool{}
		for _, file := range files {
			if seen[file.ID] {
				return errors.New("referensi berkas ganda")
			}
			seen[file.ID] = true
		}
	case "tags":
		rawList, ok := value.([]any)
		if !ok {
			return errors.New("daftar tag tidak valid")
		}
		for _, item := range rawList {
			if s, ok := item.(string); !ok || strings.TrimSpace(s) == "" {
				return errors.New("tag tidak boleh kosong")
			}
		}
	case "address":
		obj, ok := value.(map[string]any)
		if !ok {
			return errors.New("alamat harus terstruktur")
		}
		if field.Required {
			street, _ := obj["street"].(string)
			kota, _ := obj["kota"].(string)
			if strings.TrimSpace(street) == "" || strings.TrimSpace(kota) == "" {
				return errors.New("jalan dan kota/kabupaten wajib diisi")
			}
		}
	}
	return nil
}
