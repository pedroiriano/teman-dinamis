package forms

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"regexp/syntax"
	"slices"
	"strings"
	"time"
	_ "time/tzdata"
	"unicode/utf8"

	shared "teman-dinamis/contracts/form"
	"teman-dinamis/forms/internal/schema"
)

var idPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func validID(value string) bool { return idPattern.MatchString(value) }

func newID() string {
	var value [16]byte
	rand.Read(value[:])
	value[6] = (value[6] & 0x0f) | 0x40
	value[8] = (value[8] & 0x3f) | 0x80
	raw := hex.EncodeToString(value[:])
	return raw[:8] + "-" + raw[8:12] + "-" + raw[12:16] + "-" + raw[16:20] + "-" + raw[20:]
}

// Alias mempertahankan kontrak draf lama; kedua layanan memakai tipe dan validator yang sama.
type Option = shared.Option
type Condition = shared.Condition
type Config = shared.Config
type Field = shared.Field

type Metadata struct {
	Description    string                 `json:"description"`
	DocumentCode   string                 `json:"document_code"`
	OwnerPIC       string                 `json:"owner_pic"`
	Purpose        string                 `json:"purpose,omitempty"`
	Theme          *Theme                 `json:"theme,omitempty"`
	Layout         *Layout                `json:"layout,omitempty"`
	Mode           string                 `json:"mode,omitempty"`
	PDPDeclaration *shared.PDPDeclaration `json:"pdp_declaration,omitempty"`
	PDPOverrides   []shared.PDPOverride   `json:"pdp_overrides,omitempty"`
}

type Theme = shared.Theme

func validPurpose(value string) bool {
	return slices.Contains([]string{"FORM", "SURVEY", "REGISTRATION", "ATTENDANCE", "EVALUATION", "QUIZ", "DATA_COLLECTION", "COMPLAINT"}, value)
}

type Draft struct {
	ID         string          `json:"id"`
	EntityID   string          `json:"entity_id"`
	UnitID     string          `json:"unit_id"`
	CreatedBy  string          `json:"created_by"`
	AccessRole string          `json:"access_role,omitempty"`
	Title      string          `json:"title"`
	Field      Field           `json:"field"`
	Fields     []Field         `json:"fields"`
	Metadata      Metadata              `json:"metadata"`
	PDPAssessment *shared.PDPAssessment `json:"pdp_assessment,omitempty"`
	Compiled      json.RawMessage       `json:"compiled_schema"`
	Revision   int             `json:"revision"`
	UpdatedAt  time.Time       `json:"updated_at"`
}

type draftInput struct {
	Title    string    `json:"title"`
	Field    Field     `json:"field"`
	Fields   []Field   `json:"fields,omitempty"`
	Metadata *Metadata `json:"metadata,omitempty"`
	Revision int       `json:"revision"`
}

func textLength(value string, limit int, required bool) bool {
	return !strings.ContainsRune(value, 0) && utf8.RuneCountInString(value) <= limit &&
		(!required || strings.TrimSpace(value) != "")
}

// normalize mengadaptasi permintaan field tunggal tanpa menimpa field lain atau
// metadata yang telah ditambahkan klien F2.2.
func (input *draftInput) normalize(existing *Draft) error {
	input.Title = strings.TrimSpace(input.Title)
	if !textLength(input.Title, 200, true) {
		return errors.New("Judul wajib diisi hingga 200 karakter.")
	}
	if existing == nil && input.Revision != 0 {
		return errors.New("Revisi draf baru ditetapkan server.")
	}
	if existing != nil && input.Revision < 1 {
		return errors.New("Revisi asal wajib disertakan.")
	}
	if input.Fields != nil && input.Field.Type != "" {
		return errors.New("Kirim field atau fields, pilih salah satu.")
	}
	if input.Fields == nil {
		if existing == nil {
			if input.Field.ID != "" {
				return errors.New("ID draf baru untuk pemanggil F2.1 ditetapkan server.")
			}
			input.Fields = []Field{input.Field}
		} else {
			if len(existing.Fields) == 0 {
				existing.Fields = []Field{existing.Field}
			}
			input.Fields = slices.Clone(existing.Fields)
			index := slices.IndexFunc(input.Fields, func(field Field) bool { return field.ID == input.Field.ID })
			if index < 0 {
				return errors.New("ID pertanyaan tidak sesuai draf.")
			}
			// Pemanggil F2.1 tidak mengenal konfigurasi; jangan hapus batas baru.
			if raw, _ := json.Marshal(input.Field.Config); string(raw) == "{}" {
				input.Field.Config = input.Fields[index].Config
			}
			// Kondisi merupakan fitur F2.2; klien field tunggal tidak boleh
			// menghapusnya tanpa sengaja ketika hanya menyunting label.
			input.Field.Condition = input.Fields[index].Condition
			if input.Field.Description == "" {
				input.Field.Description = input.Fields[index].Description
			}
			input.Fields[index] = input.Field
		}
	}
	if input.Metadata == nil {
		input.Metadata = &Metadata{}
		if existing != nil {
			*input.Metadata = existing.Metadata
		}
	}
	// Klien lama yang tidak mengenal purpose tetap dapat menyunting draf
	// hasil template tanpa menghapus kategorinya.
	if existing != nil && input.Metadata.Purpose == "" {
		input.Metadata.Purpose = existing.Metadata.Purpose
	}
	if existing != nil && input.Metadata.Theme == nil {
		input.Metadata.Theme = existing.Metadata.Theme
	}
	if existing != nil && input.Metadata.Mode == "" {
		input.Metadata.Mode = existing.Metadata.Mode
	}
	if input.Metadata.Mode != "" && !validMode(input.Metadata.Mode) {
		return errors.New("Mode formulir tidak valid.")
	}
	if existing != nil && input.Metadata.Layout == nil {
		// Klien lama boleh mengirim metadata tanpa layout. Validasi di
		// bawah menolak penghapusan referensi yang masih dipakai.
		input.Metadata.Layout = existing.Metadata.Layout
	}
	if !input.Metadata.Theme.Valid() {
		return errors.New("Tema harus memakai palet, tipografi, dan header yang tersedia.")
	}
	if input.Metadata.Purpose != "" && !validPurpose(input.Metadata.Purpose) {
		return errors.New("Kategori formulir tidak valid.")
	}
	if !textLength(input.Metadata.Description, 4000, false) || !textLength(input.Metadata.DocumentCode, 100, false) ||
		!textLength(input.Metadata.OwnerPIC, 150, false) {
		return errors.New("Metadata formulir terlalu panjang atau tidak valid.")
	}
	if len(input.Fields) < 1 || len(input.Fields) > 100 {
		return errors.New("Draf harus berisi 1–100 pertanyaan.")
	}
	ids := make(map[string]Field)
	for i := range input.Fields {
		field := &input.Fields[i]
		field.Label = strings.TrimSpace(field.Label)
		if field.ID == "" {
			field.ID = newID()
		}
		if !validID(field.ID) || !textLength(field.Label, 300, true) {
			return errors.New("ID atau label pertanyaan tidak valid.")
		}
		if !textLength(field.Description, 1000, false) {
			return errors.New("Deskripsi pertanyaan terlalu panjang atau tidak valid.")
		}
		field.ID = strings.ToLower(field.ID)
		if _, exists := ids[field.ID]; exists {
			return errors.New("ID pertanyaan ganda.")
		}
		if err := validateField(field); err != nil {
			return fmt.Errorf("%s: %w", field.Label, err)
		}
		ids[field.ID] = *field
	}
	if existing != nil {
		for _, old := range existing.Fields {
			if updated, found := ids[old.ID]; found && !sameFieldKind(old, updated) {
				return errors.New("Perubahan tipe atau mode durasi memerlukan pertanyaan dengan ID baru.")
			}
		}
	}
	nodes := map[string]bool{}
	for id := range ids {
		nodes[id] = true
	}
	for _, field := range input.Fields {
		for _, items := range [][]Option{field.Options, field.Rows, field.Columns} {
			for _, item := range items {
				if nodes[item.ID] {
					return errors.New("ID field, opsi, baris dan kolom harus unik dalam formulir.")
				}
				nodes[item.ID] = true
			}
		}
	}
	for _, field := range input.Fields {
		if field.Condition == nil {
			continue
		}
		c := field.Condition
		source, found := ids[c.FieldID]
		if !found || source.ID == field.ID {
			return errors.New("Referensi aturan kondisional tidak valid.")
		}
		switch c.Operator {
		case "not_empty":
			if c.Value != nil {
				return errors.New("Aturan terisi tidak memerlukan nilai.")
			}
		case "equals", "not_equals":
			if source.Type == "file_attachment" || source.Type == "audio" || source.Type == "matrix_grid" || source.Type == "matrix_checkbox" || source.Type == "signature" ||
				source.Type == "address" || source.Type == "gps_location" || source.Type == "tags" ||
				source.Type == "checkbox_group" || (source.Type == "select_combo" && source.Config.Multiple) ||
				(source.Type == "datetime_picker" && source.Config.Mode == "datetime") {
				return errors.New("Tipe sumber tidak mendukung perbandingan tunggal.")
			}
			if err := validateConditionValue(source, c.Value); err != nil {
				return err
			}
		case "contains":
			if source.Type != "checkbox_group" && !(source.Type == "select_combo" && source.Config.Multiple) {
				return errors.New("Aturan memuat memerlukan pilihan jamak.")
			}
			value, ok := c.Value.(string)
			if !ok || !slices.ContainsFunc(source.Options, func(o Option) bool { return o.ID == value }) {
				return errors.New("Nilai kondisional harus berupa ID opsi sumber.")
			}
		default:
			return errors.New("Operator kondisional tidak dikenal.")
		}
	}
	state := map[string]int{}
	var visit func(string) error
	visit = func(id string) error {
		if state[id] == 1 {
			return errors.New("Aturan kondisional membentuk siklus.")
		}
		if state[id] == 2 {
			return nil
		}
		state[id] = 1
		if condition := ids[id].Condition; condition != nil {
			if err := visit(condition.FieldID); err != nil {
				return err
			}
		}
		state[id] = 2
		return nil
	}
	for id := range ids {
		if err := visit(id); err != nil {
			return err
		}
	}
	if err := validateLayout(input.Metadata.Layout, input.Fields); err != nil {
		return err
	}
	if err := shared.ValidatePDPMetadata(input.Fields, input.Metadata.PDPDeclaration, input.Metadata.PDPOverrides); err != nil {
		return err
	}
	if input.Metadata.Layout != nil {
		// Kontrak lama tetap memproyeksikan pertanyaan pertama yang sama
		// dengan urutan penyusun ketika blok tata letak diselingi.
		ordered := make([]Field, 0, len(input.Fields))
		for _, section := range input.Metadata.Layout.Sections {
			for _, item := range section.Items {
				if item.Kind == "field" {
					ordered = append(ordered, ids[item.ID])
				}
			}
		}
		input.Fields = ordered
	}
	input.Field = input.Fields[0]
	return nil
}

func (input *draftInput) validate(existing *Draft) error { return input.normalize(existing) }

func sameFieldKind(a, b Field) bool {
	// Mode durasi menyimpan detik, sehingga ID tanggal/waktu lama
	// tidak boleh digunakan kembali untuk jawaban bermakna lain.
	return a.Type == b.Type && (a.Type != "datetime_picker" ||
		(a.Config.Mode == "duration") == (b.Config.Mode == "duration"))
}

func validateConditionValue(source Field, value any) error {
	switch source.Type {
	case "number_currency", "rating_scale", "linear_scale":
		n, ok := value.(float64)
		if !ok || (source.Type == "rating_scale" && (n < 1 || n > float64(source.Config.ScaleMax) || n != float64(int(n)))) {
			return errors.New("Nilai kondisional numerik tidak valid.")
		}
	case "radio_group", "select_combo":
		v, ok := value.(string)
		if !ok || !slices.ContainsFunc(source.Options, func(o Option) bool { return o.ID == v }) {
			return errors.New("Opsi kondisional tidak tersedia.")
		}
	case "datetime_picker":
		if source.Config.Mode == "duration" {
			if _, ok := value.(float64); !ok {
				return errors.New("Nilai kondisional durasi harus berupa detik bulat.")
			}
			break
		}
		fallthrough
	default:
		v, ok := value.(string)
		if !ok || !textLength(v, 2000, true) {
			return errors.New("Nilai kondisional harus berupa teks.")
		}
	}
	// Nilai pemicu harus dapat lolos batas sumber, bukan sekadar bertipe sama.
	source.Condition = nil
	source.Required = true
	compiled, err := Compile([]Field{source})
	if err != nil {
		return errors.New("Skema sumber kondisional tidak valid.")
	}
	if err := ValidateAnswers([]Field{source}, compiled, map[string]any{source.ID: value}); err != nil {
		return errors.New("Nilai kondisional melanggar aturan pertanyaan sumber.")
	}
	return nil
}

func validateOptions(items []Option, required bool) ([]Option, error) {
	if (required && len(items) < 1) || len(items) > 100 {
		return nil, errors.New("Gunakan 1–100 opsi atau baris/kolom.")
	}
	seen := map[string]bool{}
	for i := range items {
		if items[i].ID == "" {
			items[i].ID = newID()
		}
		items[i].ID = strings.ToLower(items[i].ID)
		items[i].Label = strings.TrimSpace(items[i].Label)
		if !validID(items[i].ID) || seen[items[i].ID] || !textLength(items[i].Label, 200, true) ||
			!textLength(items[i].Group, 100, false) {
			return nil, errors.New("ID atau label opsi ganda/tidak valid.")
		}
		seen[items[i].ID] = true
	}
	return items, nil
}

func intRange(min, max *int, limit int) bool {
	return (min == nil || *min >= 0 && *min <= limit) && (max == nil || *max >= 0 && *max <= limit) &&
		(min == nil || max == nil || *min <= *max)
}

const maxDurationSeconds = 999*3600 + 59*60 + 59

func validateField(field *Field) error {
	if err := shared.ValidateNotOutOfScope(field.Type); err != nil {
		return err
	}
	definitions := schema.Definitions()
	index := slices.IndexFunc(definitions, func(def schema.Definition) bool { return def.Type == field.Type })
	if index < 0 {
		return errors.New("Tipe pertanyaan tidak dikenal.")
	}
	def := definitions[index]
	if field.Type == "signature" && field.Config.SignatureMethods != nil && len(field.Config.SignatureMethods) == 0 {
		return errors.New("Pilih sedikitnya satu metode tanda tangan.")
	}
	raw, _ := json.Marshal(field.Config)
	var properties map[string]json.RawMessage
	_ = json.Unmarshal(raw, &properties)
	for key := range properties {
		if !slices.Contains(def.Controls, key) {
			return fmt.Errorf("Konfigurasi %s tidak sesuai tipe.", key)
		}
	}
	defaults := map[string]json.RawMessage{}
	_ = json.Unmarshal(def.Defaults, &defaults)
	if field.Type == "datetime_picker" && field.Config.Mode == "duration" {
		delete(defaults, "timezone")
	}
	for key, value := range defaults {
		if _, found := properties[key]; !found {
			properties[key] = value
		}
	}
	raw, _ = json.Marshal(properties)
	_ = json.Unmarshal(raw, &field.Config)
	var err error
	if def.Options {
		field.Options, err = validateOptions(field.Options, true)
		if err != nil {
			return err
		}
	} else if len(field.Options) > 0 {
		return errors.New("Tipe ini tidak memakai opsi.")
	}
	if def.Matrix {
		field.Rows, err = validateOptions(field.Rows, true)
		if err != nil {
			return err
		}
		field.Columns, err = validateOptions(field.Columns, true)
		if err != nil {
			return err
		}
	} else if len(field.Rows) > 0 || len(field.Columns) > 0 {
		return errors.New("Baris dan kolom hanya untuk matriks.")
	}
	c := field.Config
	choiceLimit := len(field.Options)
	if field.Type == "matrix_checkbox" {
		choiceLimit = len(field.Columns)
	}
	if field.Type == "tags" {
		choiceLimit = 20
	}
	if !intRange(c.MinLength, c.MaxLength, 100000) || !intRange(c.MinWords, c.MaxWords, 20000) ||
		!intRange(c.MinChoices, c.MaxChoices, choiceLimit) {
		return errors.New("Batas minimum/maksimum tidak konsisten.")
	}
	if !textLength(c.Placeholder, 300, false) || !textLength(c.LeftLabel, 100, false) || !textLength(c.RightLabel, 100, false) {
		return errors.New("Teks konfigurasi terlalu panjang.")
	}
	if field.Required && ((c.MaxLength != nil && *c.MaxLength == 0) ||
		(c.MaxChoices != nil && *c.MaxChoices == 0)) {
		return errors.New("Batas maksimum bertentangan dengan wajib isi.")
	}
	switch field.Type {
	case "text_short":
		if !slices.Contains([]string{"none", "email", "nik16", "nip18", "phone_id", "url", "alphanumeric", "numeric", "custom"}, c.Format) {
			return errors.New("Format teks tidak dikenal.")
		}
		if len(c.Pattern) > 300 || (c.Pattern != "" && c.Format != "custom") || (c.Format == "custom" && c.Pattern == "") {
			return errors.New("Pola khusus harus diisi pada format custom.")
		}
		if c.Pattern != "" {
			if strings.Contains(c.Pattern, "(?") || strings.Contains(c.Pattern, `\p`) || strings.Contains(c.Pattern, `\Q`) ||
				strings.Contains(c.Pattern, `\A`) || strings.Contains(c.Pattern, `\z`) {
				return errors.New("Gunakan pola lintas platform tanpa lookaround atau flag inline.")
			}
			if _, err := regexp.Compile(c.Pattern); err != nil {
				return errors.New("Pola teks tidak valid.")
			}
			parsed, err := syntax.Parse(c.Pattern, syntax.Perl)
			if err != nil || !safePattern(parsed, false) {
				return errors.New("Hindari pengulangan bertingkat atau alternatif di dalam pengulangan.")
			}
		}
	case "select_combo":
		if !c.Multiple && (c.MinChoices != nil || c.MaxChoices != nil) {
			return errors.New("Batas jumlah pilihan memerlukan mode jamak.")
		}
		if c.OptionSource != "" && !regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`).MatchString(c.OptionSource) {
			return errors.New("ID sumber opsi tidak valid.")
		}
	case "radio_group":
		if !slices.Contains([]string{"vertical", "horizontal", "grid"}, c.Layout) {
			return errors.New("Tata letak tidak valid.")
		}
	case "number_currency":
		if c.Precision == nil || *c.Precision < 0 || *c.Precision > 6 || c.Step == nil || *c.Step <= 0 ||
			(c.Min != nil && c.Max != nil && *c.Min > *c.Max) || !slices.Contains([]string{"", "IDR"}, c.Currency) {
			return errors.New("Batas angka, kelipatan atau presisi tidak valid.")
		}
	case "datetime_picker":
		if c.Mode == "duration" {
			if c.Timezone != "" || c.MinDate != "" || c.MaxDate != "" ||
				len(c.ExcludedDates) > 0 || len(c.ExcludedWeekdays) > 0 ||
				!intRange(c.MinDuration, c.MaxDuration, maxDurationSeconds) {
				return errors.New("Durasi memerlukan rentang detik yang sah tanpa konfigurasi kalender.")
			}
			break
		}
		if !slices.Contains([]string{"date", "time", "datetime"}, c.Mode) || c.MinDuration != nil || c.MaxDuration != nil {
			return errors.New("Mode tanggal/waktu tidak valid.")
		}
		if _, err := time.LoadLocation(c.Timezone); err != nil {
			return errors.New("Zona waktu tidak dikenal.")
		}
		layout := "2006-01-02"
		if c.Mode == "time" {
			layout = "15:04"
		}
		if c.Mode == "datetime" {
			layout = "2006-01-02T15:04"
		}
		for _, value := range []string{c.MinDate, c.MaxDate} {
			if value != "" {
				if _, err := time.Parse(layout, value); err != nil {
					return errors.New("Batas tanggal/waktu tidak valid.")
				}
			}
		}
		if c.MinDate != "" && c.MaxDate != "" && c.MinDate > c.MaxDate {
			return errors.New("Urutan batas tanggal/waktu terbalik.")
		}
		for _, value := range c.ExcludedDates {
			if _, err := time.Parse("2006-01-02", value); err != nil {
				return errors.New("Tanggal yang diblokir tidak valid.")
			}
		}
		for _, day := range c.ExcludedWeekdays {
			if day < 0 || day > 6 {
				return errors.New("Hari terblokir harus 0–6.")
			}
		}
		if c.Mode == "time" && (len(c.ExcludedDates) > 0 || len(c.ExcludedWeekdays) > 0) {
			return errors.New("Blokir hari memerlukan mode tanggal.")
		}
	case "rating_scale":
		if c.ScaleMax < 3 || c.ScaleMax > 10 || !slices.Contains([]string{"numeric", "stars", "hearts", "thumbs"}, c.Appearance) {
			return errors.New("Rating memakai rentang 1 hingga 3–10 dan tampilan yang tersedia.")
		}
	case "linear_scale":
		if c.ScaleStart == nil || c.ScaleEnd == nil || (*c.ScaleStart != 0 && *c.ScaleStart != 1) ||
			*c.ScaleEnd < 2 || *c.ScaleEnd > 10 {
			return errors.New("Skala linear dimulai pada 0 atau 1 dan berakhir 2–10.")
		}
	case "matrix_checkbox":
		if c.MinChoices == nil || *c.MinChoices < 1 {
			return errors.New("Baris kisi kotak centang yang dijawab memerlukan sedikitnya satu pilihan.")
		}
	case "matrix_grid":
		if c.UniqueColumn {
			requiredRows := 0
			for _, row := range field.Rows {
				if row.Required == nil || *row.Required {
					requiredRows++
				}
			}
			if requiredRows > len(field.Columns) {
				return errors.New("Jumlah baris wajib melebihi kolom yang dapat dipilih sekali.")
			}
		}
	case "signature":
		if len(c.SignatureMethods) == 0 || len(c.SignatureMethods) > 2 ||
			slices.ContainsFunc(c.SignatureMethods, func(method string) bool { return method != "draw" && method != "png" }) ||
			(len(c.SignatureMethods) == 2 && c.SignatureMethods[0] == c.SignatureMethods[1]) {
			return errors.New("Metode tanda tangan harus berupa gambar langsung dan/atau PNG.")
		}
	case "file_attachment":
		if c.MaxFiles < 1 || c.MaxFiles > 20 || c.MaxBytes < 1 || c.MaxBytes > 100*1024*1024 || len(c.MIMETypes) < 1 {
			return errors.New("Batas lampiran tidak valid.")
		}
		for _, mime := range c.MIMETypes {
			if !slices.Contains([]string{"application/pdf", "image/png", "image/jpeg", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}, mime) {
				return errors.New("Jenis lampiran tidak diizinkan.")
			}
		}
	case "audio":
		if c.MaxFiles < 1 || c.MaxFiles > 5 || c.MaxBytes < 1 || c.MaxBytes > 25*1024*1024 || len(c.MIMETypes) < 1 {
			return errors.New("Batas rekaman audio tidak valid.")
		}
		for _, mime := range c.MIMETypes {
			if !slices.Contains([]string{"audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav"}, mime) {
				return errors.New("Jenis berkas audio tidak diizinkan.")
			}
		}
	case "counter", "slider":
		if c.Min == nil || c.Max == nil || *c.Min >= *c.Max || c.Step == nil || *c.Step <= 0 {
			return errors.New("Batas minimum, maksimum, dan kelipatan tidak valid.")
		}
	case "tags":
		if c.MaxChoices != nil && (*c.MaxChoices < 1 || *c.MaxChoices > 20) {
			return errors.New("Batas maksimal tag harus antara 1 hingga 20.")
		}
	case "unique_numbering":
		prefix := strings.TrimSpace(c.Prefix)
		if !regexp.MustCompile(`^[A-Za-z0-9_-]{1,16}$`).MatchString(prefix) {
			return errors.New("Awalan nomor urut wajib 1–16 karakter huruf, angka, tanda hubung atau garis bawah.")
		}
		upper := strings.ToUpper(prefix)
		if strings.Contains(upper, "NIK") || strings.Contains(upper, "NIP") || strings.Contains(upper, "KTP") {
			return errors.New("Awalan nomor urut tidak boleh menyematkan kode PII (NIK/NIP/KTP).")
		}
		if c.Padding < 3 || c.Padding > 8 {
			return errors.New("Jumlah digit nomor urut harus 3–8 digit.")
		}
		field.Config.Prefix = prefix
	case "code_scanner":
		if c.MaxLength != nil && (*c.MaxLength < 1 || *c.MaxLength > 2000) {
			return errors.New("Panjang maksimum kode pindai harus 1–2000 karakter.")
		}
	}
	return nil
}

// Pola juga dijalankan peramban. Batasi bentuk yang dapat memicu backtracking
// eksponensial, meskipun engine Go sendiri menggunakan RE2.
func safePattern(node *syntax.Regexp, repeated bool) bool {
	repeat := node.Op == syntax.OpStar || node.Op == syntax.OpPlus || node.Op == syntax.OpQuest || node.Op == syntax.OpRepeat
	if repeated && (repeat || node.Op == syntax.OpAlternate) {
		return false
	}
	for _, child := range node.Sub {
		if !safePattern(child, repeated || repeat) {
			return false
		}
	}
	return true
}
