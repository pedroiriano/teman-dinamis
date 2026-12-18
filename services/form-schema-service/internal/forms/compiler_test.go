package forms

import (
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"
)

func TestPortableFixtures(t *testing.T) {
	testPortableFixtures(t, "../schema/testdata/f22.json")
}

func TestR32PortableFixtures(t *testing.T) {
	testPortableFixtures(t, "../schema/testdata/r32.json")
}

func testPortableFixtures(t *testing.T, path string) {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Suites []struct {
			Name     string
			Fields   []Field
			Compiled json.RawMessage `json:"compiled_schema"`
			Cases    []struct {
				Name        string
				Valid       bool
				Answers     map[string]any
				SchemaValid *bool `json:"schema_valid,omitempty"`
			}
		}
	}
	if err = json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	var document map[string]any
	_ = json.Unmarshal(raw, &document)
	update := os.Getenv("TD_UPDATE_SCHEMA_FIXTURES") == "1"
	for _, suite := range fixture.Suites {
		t.Run(suite.Name, func(t *testing.T) {
			input := draftInput{Title: "Sintetis", Fields: suite.Fields}
			if err := input.normalize(nil); err != nil {
				t.Fatal(err)
			}
			compiled, err := Compile(input.Fields)
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(string(compiled), "2020-12") {
				t.Fatal("wrong schema dialect")
			}
			if update {
				for _, entry := range document["suites"].([]any) {
					item := entry.(map[string]any)
					if item["name"] == suite.Name {
						var exported any
						_ = json.Unmarshal(compiled, &exported)
						item["compiled_schema"] = exported
					}
				}
			} else {
				var expected, actual any
				if err := json.Unmarshal(suite.Compiled, &expected); err != nil {
					t.Fatal("run fixture export explicitly", err)
				}
				_ = json.Unmarshal(compiled, &actual)
				if !reflect.DeepEqual(expected, actual) {
					t.Fatal("exported schema differs from compiler")
				}
			}
			for _, sample := range suite.Cases {
				t.Run(sample.Name, func(t *testing.T) {
					if sample.SchemaValid != nil {
						validator, err := loadSchema(compiled)
						if err != nil {
							t.Fatal(err)
						}
						if valid := validator.Validate(sample.Answers) == nil; valid != *sample.SchemaValid {
							t.Fatalf("JSON Schema valid=%v, diharapkan %v", valid, *sample.SchemaValid)
						}
					}
					err := ValidateAnswers(input.Fields, compiled, sample.Answers)
					if (err == nil) != sample.Valid {
						t.Fatalf("valid=%v, got %v", sample.Valid, err)
					}
				})
			}
		})
	}
	if update && !t.Failed() {
		encoded, _ := json.MarshalIndent(document, "", "  ")
		if err := os.WriteFile(path, append(encoded, '\n'), 0644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestValidationVariants(t *testing.T) {
	for _, sample := range []struct{ format, valid, invalid string }{
		{"email", "sintetis@example.invalid", "bukan-email"}, {"nip18", "000000000000000001", "123"},
		{"phone_id", "+628123456789", "000"}, {"url", "https://example.invalid/form", "javascript:alert(1)"},
		{"alphanumeric", "Ab12", "ab-12"}, {"numeric", "00001", "12a"}, {"custom", "ABC-12", "abc"},
	} {
		t.Run(sample.format, func(t *testing.T) {
			field := Field{ID: newID(), Type: "text_short", Label: "Sintetis", Required: true, Config: Config{Format: sample.format}}
			if sample.format == "custom" {
				field.Config.Pattern = "^[A-Z]{3}-[0-9]{2}$"
			}
			if err := validateField(&field); err != nil {
				t.Fatal(err)
			}
			compiled, err := Compile([]Field{field})
			if err != nil {
				t.Fatal(err)
			}
			if err := ValidateAnswers([]Field{field}, compiled, map[string]any{field.ID: sample.valid}); err != nil {
				t.Fatal(err)
			}
			if err := ValidateAnswers([]Field{field}, compiled, map[string]any{field.ID: sample.invalid}); err == nil {
				t.Fatal("invalid accepted")
			}
		})
	}
	for _, mode := range []string{"date", "time"} {
		t.Run(mode, func(t *testing.T) {
			value, invalid := "2026-11-16", "2026-02-30"
			if mode == "time" {
				value, invalid = "09:30", "24:00"
			}
			field := Field{ID: newID(), Type: "datetime_picker", Label: "Sintetis", Config: Config{Mode: mode}}
			if err := validateField(&field); err != nil {
				t.Fatal(err)
			}
			compiled, _ := Compile([]Field{field})
			if err := ValidateAnswers([]Field{field}, compiled, map[string]any{field.ID: value}); err != nil {
				t.Fatal(err)
			}
			if err := ValidateAnswers([]Field{field}, compiled, map[string]any{field.ID: invalid}); err == nil {
				t.Fatal("invalid calendar accepted")
			}
		})
	}
	field := Field{Type: "text_short", Label: "Sintetis", Config: Config{Format: "custom", Pattern: "(a+)+$"}}
	if err := validateField(&field); err == nil {
		t.Fatal("unsafe browser regex accepted")
	}
}

func TestMatrixOptionalRowAndConditions(t *testing.T) {
	row, col, fieldID := newID(), newID(), newID()
	field := Field{ID: fieldID, Type: "matrix_grid", Label: "Matriks", Rows: []Option{{ID: row, Label: "Opsional", Required: ptr(false)}},
		Columns: []Option{{ID: col, Label: "A"}}}
	if err := validateField(&field); err != nil {
		t.Fatal(err)
	}
	compiled, _ := Compile([]Field{field})
	if err := ValidateAnswers([]Field{field}, compiled, map[string]any{fieldID: map[string]any{}}); err != nil {
		t.Fatal(err)
	}
	source, dependent := newID(), newID()
	input := draftInput{Title: "Sintetis", Fields: []Field{
		{ID: source, Type: "checkbox_group", Label: "Sumber", Options: []Option{{ID: col, Label: "A"}}},
		{ID: dependent, Type: "text_short", Label: "Wajib", Required: true, Condition: &Condition{FieldID: source, Operator: "contains", Value: col}},
	}}
	if err := input.normalize(nil); err != nil {
		t.Fatal(err)
	}
	compiled, _ = Compile(input.Fields)
	if err := ValidateAnswers(input.Fields, compiled, map[string]any{source: []any{}}); err != nil {
		t.Fatal(err)
	}
	if err := ValidateAnswers(input.Fields, compiled, map[string]any{source: []any{col}}); err == nil {
		t.Fatal("conditional required ignored")
	}
	input = draftInput{Title: "Sintetis", Fields: []Field{
		{ID: source, Type: "rating_scale", Label: "Sumber"},
		{ID: dependent, Type: "text_short", Label: "Wajib", Condition: &Condition{FieldID: source, Operator: "equals", Value: float64(20)}},
	}}
	if err := input.normalize(nil); err == nil {
		t.Fatal("impossible condition accepted")
	}
}

func TestUnicodeBlankCondition(t *testing.T) {
	a, b := newID(), newID()
	input := draftInput{Title: "Sintetis", Fields: []Field{
		{ID: a, Type: "text_short", Label: "Pemicu"},
		{ID: b, Type: "text_short", Label: "Wajib", Required: true, Condition: &Condition{FieldID: a, Operator: "not_empty"}},
	}}
	if err := input.normalize(nil); err != nil {
		t.Fatal(err)
	}
	compiled, _ := Compile(input.Fields)
	for _, blank := range []string{" ", "\u00a0", "\u0085", "\u3000"} {
		if err := ValidateAnswers(input.Fields, compiled, map[string]any{a: blank}); err != nil {
			t.Fatal("blank activated required", err)
		}
	}
	if err := ValidateAnswers(input.Fields, compiled, map[string]any{a: "terisi"}); err == nil {
		t.Fatal("required inactive")
	}
}

func TestSchemaRejectsInvalidConfiguration(t *testing.T) {
	id1, id2 := newID(), newID()
	cases := []struct {
		name   string
		fields []Field
	}{
		{"unknown", []Field{{ID: id1, Type: "unknown", Label: "Sintetis"}}},
		{"duplicate ID", []Field{{ID: id1, Type: "text_short", Label: "A"}, {ID: id1, Type: "text_long", Label: "B"}}},
		{"missing ref", []Field{{ID: id1, Type: "text_short", Label: "A", Condition: &Condition{FieldID: id2, Operator: "not_empty"}}}},
		{"cycle", []Field{{ID: id1, Type: "text_short", Label: "A", Condition: &Condition{FieldID: id2, Operator: "not_empty"}},
			{ID: id2, Type: "text_short", Label: "B", Condition: &Condition{FieldID: id1, Operator: "not_empty"}}}},
		{"required impossible", []Field{{ID: id1, Type: "text_short", Label: "A", Required: true, Config: Config{MaxLength: ptr(0)}}}},
		{"invalid bounds", []Field{{ID: id1, Type: "text_long", Label: "A", Config: Config{MinWords: ptr(5), MaxWords: ptr(2)}}}},
		{"invalid regex", []Field{{ID: id1, Type: "text_short", Label: "A", Config: Config{Format: "custom", Pattern: "(?=unsafe)"}}}},
		{"unsafe mime", []Field{{ID: id1, Type: "file_attachment", Label: "A", Config: Config{MIMETypes: []string{"text/html"}}}}},
		{"invalid options", []Field{{ID: id1, Type: "radio_group", Label: "A", Options: []Option{{ID: id2, Label: "A"}, {ID: id2, Label: "B"}}}}},
	}
	for _, sample := range cases {
		t.Run(sample.name, func(t *testing.T) {
			input := draftInput{Title: "Sintetis", Fields: sample.fields}
			if err := input.normalize(nil); err == nil {
				t.Fatal("invalid schema accepted")
			}
		})
	}
}

func ptr[T any](value T) *T { return &value }

func TestLegacyUpdatePreservesOtherFields(t *testing.T) {
	fields := []Field{{ID: newID(), Type: "text_short", Label: "Lama", Config: Config{MaxLength: ptr(20)}},
		{ID: newID(), Type: "text_long", Label: "Baru"}}
	fields[0].Condition = &Condition{FieldID: fields[1].ID, Operator: "not_empty"}
	old := Draft{Field: fields[0], Fields: fields, Metadata: Metadata{OwnerPIC: "Tim sintetis"}}
	input := draftInput{Title: "Ubah", Revision: 1, Field: Field{ID: fields[0].ID, Type: "text_short", Label: "Label baru", Required: true}}
	if err := input.normalize(&old); err != nil {
		t.Fatal(err)
	}
	if len(input.Fields) != 2 || input.Fields[1].ID != fields[1].ID || *input.Fields[0].Config.MaxLength != 20 ||
		input.Metadata.OwnerPIC != "Tim sintetis" || input.Fields[0].Condition == nil {
		t.Fatal("legacy caller lost new data")
	}
}

func TestCloneRemapsCondition(t *testing.T) {
	a, b, option := newID(), newID(), newID()
	source := Draft{Title: "Asli", Fields: []Field{
		{ID: a, Type: "radio_group", Label: "Pemicu", Options: []Option{{ID: option, Label: "A"}}},
		{ID: b, Type: "text_short", Label: "Kondisional", Condition: &Condition{FieldID: a, Operator: "equals", Value: option}},
	}}
	copy := cloneDraft(source)
	if err := copy.normalize(nil); err != nil {
		t.Fatal(err)
	}
	if copy.Fields[0].ID == a || copy.Fields[1].Condition.FieldID != copy.Fields[0].ID ||
		copy.Fields[1].Condition.Value != copy.Fields[0].Options[0].ID {
		t.Fatal("clone mapping broken")
	}
}
