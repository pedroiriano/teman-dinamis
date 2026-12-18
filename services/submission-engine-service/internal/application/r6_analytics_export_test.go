package application

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"strings"
	"testing"
	"time"

	shared "teman-dinamis/contracts/form"
	"teman-dinamis/contracts/quiz"
)

func floatPtr(v float64) *float64 { return &v }
func boolPtr(v bool) *bool        { return &v }

func TestR61QuizAnalyticsEmptyAndComputed(t *testing.T) {
	thresh := 70.0
	cfg := quiz.QuizConfig{
		SchemaVersion: 1,
		Exam:          &quiz.ExamSettings{PassThreshold: &thresh},
		Questions: []quiz.QuizQuestion{
			{FieldID: "q1", Strategy: "AUTO", Points: 5},
			{FieldID: "q2", Strategy: "MANUAL", Points: 5},
		},
	}
	fields := []shared.Field{
		{ID: "q1", Label: "Soal Mudah", Type: "radio_group"},
		{ID: "q2", Label: "Soal Esai", Type: "text_long"},
	}

	// Sampel kosong: tidak boleh memalsukan statistik menjadi 0!
	emptyStats, emptyItems := ComputeQuizAnalytics(cfg, fields, nil, 2)
	if emptyStats.HasSufficientSample || emptyStats.Mean != nil || emptyStats.Median != nil || emptyStats.PassRate != nil {
		t.Fatalf("empty sample must not produce fabricated metrics: %+v", emptyStats)
	}
	if len(emptyItems) != 2 || emptyItems[0].DifficultyIndex != nil || emptyItems[0].DifficultyBand != "BELUM_CUKUP_SAMPEL" {
		t.Fatalf("empty item analysis must mark BELUM_CUKUP_SAMPEL: %+v", emptyItems)
	}

	// 4 sampel selesai dengan rentang skor berbeda -> cek mean, median, pass_rate, p-value, D-index
	samples := []gradedSample{
		{totalScore: 10, maximum: 10, percentage: 100, passed: boolPtr(true), marks: map[string]quiz.Mark{
			"q1": {FieldID: "q1", Maximum: 5, Points: floatPtr(5), Strategy: "AUTO"},
			"q2": {FieldID: "q2", Maximum: 5, Points: floatPtr(5), Strategy: "MANUAL"},
		}},
		{totalScore: 8, maximum: 10, percentage: 80, passed: boolPtr(true), marks: map[string]quiz.Mark{
			"q1": {FieldID: "q1", Maximum: 5, Points: floatPtr(5), Strategy: "AUTO"},
			"q2": {FieldID: "q2", Maximum: 5, Points: floatPtr(3), Strategy: "MANUAL"},
		}},
		{totalScore: 5, maximum: 10, percentage: 50, passed: boolPtr(false), marks: map[string]quiz.Mark{
			"q1": {FieldID: "q1", Maximum: 5, Points: floatPtr(5), Strategy: "AUTO"},
			"q2": {FieldID: "q2", Maximum: 5, Points: floatPtr(0), Strategy: "MANUAL"},
		}},
		{totalScore: 2, maximum: 10, percentage: 20, passed: boolPtr(false), marks: map[string]quiz.Mark{
			"q1": {FieldID: "q1", Maximum: 5, Points: floatPtr(2), Strategy: "AUTO"},
			"q2": {FieldID: "q2", Maximum: 5, Points: floatPtr(0), Strategy: "MANUAL"},
		}},
	}
	stats, items := ComputeQuizAnalytics(cfg, fields, samples, 0)
	if !stats.HasSufficientSample || stats.SampleSize != 4 {
		t.Fatalf("expected 4 samples: %+v", stats)
	}
	if *stats.Mean != 6.25 || *stats.Median != 6.5 || *stats.Min != 2 || *stats.Max != 10 {
		t.Fatalf("unexpected stats: mean=%v median=%v min=%v max=%v", *stats.Mean, *stats.Median, *stats.Min, *stats.Max)
	}
	if *stats.PassRate != 50 || stats.PassedCount != 2 || stats.FailedCount != 2 {
		t.Fatalf("unexpected pass rate: %+v", stats)
	}
	// q1: (5+5+5+2)/(4*5) = 17/20 = 0.85 -> MUDAH; D = 1.0 - 0.4 = 0.6 -> SANGAT_BAIK
	if items[0].DifficultyBand != "MUDAH" || *items[0].DifficultyIndex != 0.85 {
		t.Fatalf("unexpected q1 difficulty: %+v", items[0])
	}
	if items[0].DiscriminationIndex == nil || *items[0].DiscriminationIndex != 0.6 || items[0].DiscriminationBand != "SANGAT_BAIK" {
		t.Fatalf("unexpected q1 discrimination: %+v", items[0])
	}
	// q2: (5+3+0+0)/(4*5) = 8/20 = 0.4 -> SEDANG; D = 1.0 - 0.0 = 1.0 -> SANGAT_BAIK
	if items[1].DifficultyBand != "SEDANG" || *items[1].DifficultyIndex != 0.4 {
		t.Fatalf("unexpected q2 difficulty: %+v", items[1])
	}
}

func makeSamplePNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 40, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 40; x++ {
			if y == 8 {
				img.Set(x, y, color.RGBA{R: 35, G: 25, B: 75, A: 255})
			} else {
				img.Set(x, y, color.RGBA{R: 255, G: 255, B: 255, A: 0})
			}
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestR62ExportFormatsXLSXJSONAndAttendancePDF(t *testing.T) {
	sigPNG := makeSamplePNG(t)
	snap := ExportSnapshot{
		FormID:     "01950000-0000-7000-8000-000000000001",
		Title:      "Daftar Hadir Rapat Koordinasi",
		Mode:       "FORM",
		Version:    2,
		SnapshotAt: time.Date(2026, 11, 19, 7, 30, 0, 0, time.UTC),
		Unmasked:   false,
		Fields: []shared.Field{
			{ID: "01950000-0000-7000-8000-000000000010", Label: "Nama Peserta", Type: "text_short"},
			{ID: "01950000-0000-7000-8000-000000000020", Label: "Tanda Tangan", Type: "signature"},
		},
		Rows: []ExportSnapshotRow{
			{
				ID:         "01950000-0000-7000-8000-000000000099",
				Version:    2,
				ReceivedAt: time.Date(2026, 11, 19, 7, 20, 0, 0, time.UTC),
				Answers: map[string]any{
					"01950000-0000-7000-8000-000000000010": "=CMD|' /C calc'!A0",
					"01950000-0000-7000-8000-000000000020": map[string]any{"asset_id": "01950000-0000-7000-8000-000000000088"},
				},
				SignaturePNGs: map[string][]byte{
					"01950000-0000-7000-8000-000000000020": sigPNG,
				},
			},
		},
	}

	// 1. XLSX valid OpenXML + formula neutralization
	xlsxBytes, err := BuildXLSXExport(snap)
	if err != nil {
		t.Fatalf("BuildXLSXExport failed: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(xlsxBytes), int64(len(xlsxBytes)))
	if err != nil {
		t.Fatalf("XLSX is not a valid zip archive: %v", err)
	}
	var sheetXML string
	for _, f := range zr.File {
		if f.Name == "xl/worksheets/sheet1.xml" {
			rc, _ := f.Open()
			raw, _ := io.ReadAll(rc)
			rc.Close()
			sheetXML = string(raw)
		}
	}
	if !strings.Contains(sheetXML, "&#39;=CMD|") && !strings.Contains(sheetXML, "'=CMD|") {
		t.Fatalf("XLSX formula neutralization failed: %s", sheetXML)
	}

	// 2. JSON structured export
	jsonBytes, err := BuildJSONExport(snap)
	if err != nil {
		t.Fatalf("BuildJSONExport failed: %v", err)
	}
	var parsed map[string]any
	if err := json.Unmarshal(jsonBytes, &parsed); err != nil {
		t.Fatalf("invalid JSON export: %v", err)
	}
	if parsed["schema"] != "teman-dinamis.export.v1" || int(parsed["row_count"].(float64)) != 1 {
		t.Fatalf("unexpected JSON metadata: %+v", parsed)
	}

	// 3. Attendance PDF with embedded PNG signature XObject
	pdfBytes, err := BuildPDFExport(snap, true)
	if err != nil {
		t.Fatalf("BuildPDFExport failed: %v", err)
	}
	pdfStr := string(pdfBytes)
	if !strings.HasPrefix(pdfStr, "%PDF-1.4\n") || !strings.Contains(pdfStr, "%%EOF") {
		t.Fatal("invalid PDF header/EOF")
	}
	if !strings.Contains(pdfStr, "/Subtype /Image") || !strings.Contains(pdfStr, "/Im1") {
		t.Fatal("expected embedded PNG signature XObject in Attendance PDF")
	}
}
