package form

import "testing"

func TestR72SandboxedAdvancedCalculations(t *testing.T) {
	p := 2
	f1 := Field{ID: "01950000-0000-7000-8000-000000000001", Label: "Nilai A", Type: "number_currency", Config: Config{Precision: &p}}
	f2 := Field{ID: "01950000-0000-7000-8000-000000000002", Label: "Nilai B", Type: "number_currency", Config: Config{Precision: &p}}
	f3 := Field{ID: "01950000-0000-7000-8000-000000000003", Label: "Nilai C", Type: "number_currency", Config: Config{Precision: &p}}
	fields := []Field{f1, f2, f3}

	idAvg := "01950000-0000-7000-8000-000000000011"
	idPct := "01950000-0000-7000-8000-000000000012"
	idDiff := "01950000-0000-7000-8000-000000000013"
	layout := &Layout{
		Sections: []Section{{
			ID:    "01950000-0000-7000-8000-000000000099",
			Title: "Bagian Kalkulasi",
			Items: []LayoutItem{
				{ID: f1.ID, Kind: "field"},
				{ID: f2.ID, Kind: "field"},
				{ID: f3.ID, Kind: "field"},
				{ID: idAvg, Kind: "calculation", Title: "Rata-rata", Math: &Math{Operator: "AVG", Operands: []string{f1.ID, f2.ID, f3.ID}}},
				{ID: idPct, Kind: "calculation", Title: "Persentase", Math: &Math{Left: f1.ID, Operator: "PERCENT", Right: f2.ID}},
				{ID: idDiff, Kind: "calculation", Title: "Selisih", Math: &Math{Left: f1.ID, Operator: "DIFF_ABS", Right: f3.ID}},
			},
		}},
	}
	if err := ValidateLayout(layout, fields); err != nil {
		t.Fatalf("expected valid R7.2 layout, got: %v", err)
	}
	res, err := EvaluateLayout(layout, fields, map[string]any{f1.ID: 60.0, f2.ID: 80.0, f3.ID: 100.0})
	if err != nil {
		t.Fatalf("EvaluateLayout failed: %v", err)
	}
	if res[idAvg] != 80 || res[idPct] != 75 || res[idDiff] != 40 {
		t.Fatalf("unexpected calculation results: %+v", res)
	}

	// Tolak operator arbitrer / eval
	bad := &Layout{
		Sections: []Section{{
			ID:    "01950000-0000-7000-8000-000000000099",
			Title: "Bagian Berbahaya",
			Items: []LayoutItem{
				{ID: f1.ID, Kind: "field"},
				{ID: f2.ID, Kind: "field"},
				{ID: f3.ID, Kind: "field"},
				{ID: idAvg, Kind: "calculation", Title: "Eval", Math: &Math{Left: f1.ID, Operator: "EVAL", Right: f2.ID}},
			},
		}},
	}
	if ValidateLayout(bad, fields) == nil {
		t.Fatal("expected EVAL operator rejected")
	}
}
