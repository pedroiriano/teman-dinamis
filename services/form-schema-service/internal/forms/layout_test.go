package forms

import (
	"encoding/json"
	"testing"
)

func layoutFixture() draftInput {
	radio := Field{ID: newID(), Type: "radio_group", Label: "Pilihan", Required: true, Options: []Option{
		{ID: newID(), Label: "Lewati"}, {ID: newID(), Label: "Lanjut"},
	}}
	left := Field{ID: newID(), Type: "number_currency", Label: "Kiri", Required: true}
	right := Field{ID: newID(), Type: "number_currency", Label: "Kanan", Required: true}
	mandatory := Field{ID: newID(), Type: "text_short", Label: "Wajib pada cabang", Required: true}
	dependent := Field{ID: newID(), Type: "text_short", Label: "Kondisional", Required: true,
		Condition: &Condition{FieldID: mandatory.ID, Operator: "not_empty"}}
	last := Section{ID: newID(), Title: "Akhir", Items: []LayoutItem{{ID: dependent.ID, Kind: "field"}}}
	return draftInput{Title: "Form sintetis", Fields: []Field{radio, left, right, mandatory, dependent},
		Metadata: &Metadata{Layout: &Layout{
			Sections: []Section{
				{ID: newID(), Title: "Awal", Items: []LayoutItem{{ID: radio.ID, Kind: "field"}, {ID: left.ID, Kind: "field"},
					{ID: right.ID, Kind: "field"}, {ID: newID(), Kind: "calculation", Title: "Hasil",
						Math: &Math{Left: left.ID, Operator: "DIVIDE", Right: right.ID}}},
					Routes: []Route{{Field: radio.ID, Option: radio.Options[0].ID, Target: last.ID}},
					Checks: []Math{{Left: left.ID, Operator: "GTE", Right: right.ID}}},
				{ID: newID(), Title: "Cabang", Items: []LayoutItem{{ID: mandatory.ID, Kind: "field"}}}, last,
			},
			Images:  map[string]Media{radio.Options[0].ID: {URL: "https://upload.wikimedia.org/wikipedia/commons/a/a0/sample.png", Alt: "Gambar sintetis"}},
			Shuffle: []string{radio.ID},
		}},
	}
}

func TestLayoutProfileAndCalculations(t *testing.T) {
	input := layoutFixture()
	if err := input.normalize(nil); err != nil {
		t.Fatal(err)
	}
	layout := input.Metadata.Layout
	compiled, err := compileLayout(input.Fields, layout)
	if err != nil {
		t.Fatal(err)
	}
	var version map[string]any
	if err := json.Unmarshal(compiled, &version); err != nil || version["x-domain-validation"] != layoutProfile || version["x-schema-version"] != float64(3) {
		t.Fatal("incorrect compiled profile", err)
	}
	fields := input.Fields
	answers := map[string]any{
		fields[0].ID: fields[0].Options[0].ID, fields[1].ID: json.Number("10"), fields[2].ID: json.Number("4"),
	}
	if err = ValidateAnswers(fields, compiled, answers); err != nil {
		t.Fatalf("required on an inactive section must not block completion: %v", err)
	}
	results, err := evaluateLayout(layout, fields, answers)
	calc := layout.Sections[0].Items[3]
	if err != nil || results[calc.ID] != 2.5 {
		t.Fatalf("invalid calculation: %v %v", results, err)
	}
	answers[fields[2].ID] = json.Number("11")
	if ValidateAnswers(fields, compiled, answers) == nil {
		t.Fatal("failed comparison must block completion")
	}
	answers[fields[2].ID] = json.Number("0")
	results, err = evaluateLayout(layout, fields, answers)
	if _, exists := results[calc.ID]; err != nil || exists {
		t.Fatal("division by zero must produce no result")
	}
	answers[fields[3].ID] = "Forjada"
	if err = ValidateAnswers(fields, compiled, answers); err == nil {
		t.Fatal("answers on a skipped section must be rejected")
	}
	delete(answers, fields[3].ID)
	answers[fields[0].ID] = fields[0].Options[1].ID
	if err = ValidateAnswers(fields, compiled, answers); err == nil {
		t.Fatal("active required question must block completion")
	}
	answers[fields[3].ID] = "Sintetis"
	answers[fields[4].ID] = "Terima"
	if err = ValidateAnswers(fields, compiled, answers); err != nil {
		t.Fatal(err)
	}
	version["x-domain-validation"] = legacyProfile
	wrong, _ := json.Marshal(version)
	if ValidateAnswers(fields, wrong, answers) == nil {
		t.Fatal("layout profile downgrade was accepted")
	}
}

func TestLayoutRejectsUnsafeReferencesAndMedia(t *testing.T) {
	for name, modify := range map[string]func(*draftInput){
		"back edge":      func(input *draftInput) { input.Metadata.Layout.Sections[1].Next = input.Metadata.Layout.Sections[0].ID },
		"unknown option": func(input *draftInput) { input.Metadata.Layout.Sections[0].Routes[0].Option = newID() },
		"duplicate field placement": func(input *draftInput) {
			input.Metadata.Layout.Sections[1].Items = append(input.Metadata.Layout.Sections[1].Items, input.Metadata.Layout.Sections[0].Items[0])
		},
		"future condition": func(input *draftInput) {
			input.Fields[3].Condition = &Condition{FieldID: input.Fields[4].ID, Operator: "not_empty"}
			input.Fields[4].Condition = nil
		},
		"unbounded expression": func(input *draftInput) { input.Metadata.Layout.Sections[0].Items[3].Math.Operator = "EVAL" },
		"unsafe media": func(input *draftInput) {
			for id := range input.Metadata.Layout.Images {
				input.Metadata.Layout.Images[id] = Media{URL: "https://upload.wikimedia.org/wikipedia/commons/%2e%2e/unsafe.png", Alt: "Sintetis"}
			}
		},
	} {
		t.Run(name, func(t *testing.T) {
			input := layoutFixture()
			modify(&input)
			if input.normalize(nil) == nil {
				t.Fatal("expected invalid draft")
			}
		})
	}
}
