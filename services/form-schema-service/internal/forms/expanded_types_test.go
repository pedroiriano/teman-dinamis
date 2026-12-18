package forms

import (
	"encoding/json"
	"testing"
)

func TestInvalidR32Config(t *testing.T) {
	p := func(value int) *int { return &value }
	for _, sample := range []struct {
		name  string
		field Field
	}{
		{"linear awal dua", Field{Type: "linear_scale", Config: Config{ScaleStart: p(2)}}},
		{"linear akhir nol", Field{Type: "linear_scale", Config: Config{ScaleEnd: p(0)}}},
		{"rating akhir dua", Field{Type: "rating_scale", Config: Config{ScaleMax: 2}}},
		{"durasi kalender", Field{Type: "datetime_picker", Config: Config{Mode: "duration", Timezone: "Asia/Jakarta"}}},
		{"durasi terbalik", Field{Type: "datetime_picker", Config: Config{Mode: "duration", MinDuration: p(10), MaxDuration: p(0)}}},
		{"tanggal dengan batas durasi", Field{Type: "datetime_picker", Config: Config{Mode: "date", MinDuration: p(0)}}},
		{"signature kosong", Field{Type: "signature", Config: Config{SignatureMethods: []string{}}}},
		{"signature metode asing", Field{Type: "signature", Config: Config{SignatureMethods: []string{"svg"}}}},
		{"signature metode ganda", Field{Type: "signature", Config: Config{SignatureMethods: []string{"draw", "draw"}}}},
		{"matrix batas pilihan nol", Field{Type: "matrix_checkbox", Config: Config{MinChoices: p(0)},
			Rows: []Option{{Label: "A"}}, Columns: []Option{{Label: "X"}}}},
		{"matrix batas lebih banyak dari kolom", Field{Type: "matrix_checkbox", Config: Config{MaxChoices: p(2)},
			Rows: []Option{{Label: "A"}}, Columns: []Option{{Label: "X"}}}},
		{"matrix kolom unik tidak cukup", Field{Type: "matrix_grid", Config: Config{UniqueColumn: true},
			Rows: []Option{{Label: "A"}, {Label: "B"}}, Columns: []Option{{Label: "X"}}}},
	} {
		t.Run(sample.name, func(t *testing.T) {
			if err := validateField(&sample.field); err == nil {
				t.Fatal("konfigurasi tidak sah diterima")
			}
		})
	}
}

func TestR32ProfileMismatch(t *testing.T) {
	field := Field{ID: newID(), Type: "signature", Label: "Sintetis", Required: true}
	if err := validateField(&field); err != nil {
		t.Fatal(err)
	}
	fields := []Field{field}
	compiled, err := Compile(fields)
	if err != nil {
		t.Fatal(err)
	}
	answers := map[string]any{field.ID: map[string]any{"asset_id": newID()}}
	if err := ValidateAnswers(fields, compiled, answers); err != nil {
		t.Fatal(err)
	}
	for _, pair := range []struct {
		profile string
		version int
	}{{legacyProfile, 1}, {expandedProfile, 1}, {"teman-dinamis/99", 2}} {
		var schema map[string]any
		if err := json.Unmarshal(compiled, &schema); err != nil {
			t.Fatal(err)
		}
		schema["x-domain-validation"], schema["x-schema-version"] = pair.profile, pair.version
		mismatched, err := json.Marshal(schema)
		if err != nil {
			t.Fatal(err)
		}
		if err := ValidateAnswers(fields, mismatched, answers); err == nil {
			t.Fatal("profil atau versi tak sesuai diterima")
		}
	}
}
