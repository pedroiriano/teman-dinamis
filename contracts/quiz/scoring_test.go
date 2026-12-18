package quiz

import (
	"encoding/json"
	shared "teman-dinamis/contracts/form"
	"testing"
)

func TestSnapshotScoringManualAndVisibility(t *testing.T) {
	fields := []shared.Field{{ID: "text", Type: "text_short"}, {ID: "multi", Type: "checkbox_group"}, {ID: "manual", Type: "text_long"}}
	config := QuizConfig{Release: "MANUAL", Questions: []QuizQuestion{
		{FieldID: "text", Strategy: "AUTO", Points: 3, TextAnswers: []string{"depok"}, TextMatch: "FOLD"},
		{FieldID: "multi", Strategy: "AUTO", Points: 3, Answer: json.RawMessage(`["a","b"]`)},
		{FieldID: "manual", Strategy: "MANUAL", Points: 4},
	}}
	answers := map[string]any{"text": " Depok ", "multi": []any{"b", "a"}, "manual": "Uraian"}
	result, err := Evaluate(config, fields, nil, answers)
	if err != nil {
		t.Fatal(err)
	}
	if result.Score != nil || result.Status != "PENDING_MANUAL" || *result.Marks[0].Points != 3 || *result.Marks[1].Points != 3 {
		t.Fatal("manual pending must not be zero")
	}
	next, err := ApplyOverrides(result, []Override{{FieldID: "manual", Points: 2}})
	if err != nil || next.Score == nil || *next.Score != 8 || next.Maximum != 10 {
		t.Fatal("partial scoring", err)
	}
	if result.Marks[2].Points != nil {
		t.Fatal("source result mutated")
	}
	if _, err = ApplyOverrides(next, []Override{{FieldID: "manual", Points: 5}}); err == nil {
		t.Fatal("out-of-range grade accepted")
	}
	held, _ := json.Marshal(Participant(config, next, false))
	if string(held) != `{"status":"HELD"}` {
		t.Fatal("held result leaked")
	}
	private, _ := json.Marshal(Participant(config, next, true))
	if string(private) != `{"status":"RELEASED"}` {
		t.Fatal("visibility false leaked scores/keys")
	}
	config.Visibility = QuizVisibility{Total: true, CorrectAnswers: true}
	released := Participant(config, next, true)
	if _, ok := released["items"]; !ok {
		t.Fatal("explicit key visibility ignored")
	}
	fields[2].Condition = &shared.Condition{FieldID: "text", Operator: "equals", Value: "Jakarta"}
	delete(answers, "manual")
	skipped, err := Evaluate(config, fields, nil, answers)
	if err != nil || skipped.Status != "GRADED" || skipped.Maximum != 6 || *skipped.Score != 6 {
		t.Fatal("skipped question counted", err)
	}
}

func TestExactDecimalAndCheckboxKeys(t *testing.T) {
	question := QuizQuestion{Answer: json.RawMessage(`0.10`)}
	if !correct(question, json.Number("0.1")) || correct(question, json.Number("0.10000000000000001")) {
		t.Fatal("decimal precision lost")
	}
	question.Answer = json.RawMessage(`["a","b"]`)
	if correct(question, []any{"a", "a"}) || correct(question, []any{"a"}) {
		t.Fatal("partial/duplicate set accepted")
	}
}

func TestExplicitScoreInput(t *testing.T) {
	for _, raw := range []string{`{"field_id":"manual"}`, `{"field_id":"manual","points":null}`, `{"field_id":"manual","points":0,"role":"OWNER"}`} {
		var input Override
		if json.Unmarshal([]byte(raw), &input) == nil {
			t.Fatal("invalid score accepted")
		}
	}
	var input Override
	if err := json.Unmarshal([]byte(`{"field_id":"manual","points":0}`), &input); err != nil || input.Points != 0 {
		t.Fatal("explicit zero rejected")
	}
}


func TestR52AttemptSubsetAndPassThreshold(t *testing.T) {
	threshold := 75.0
	fields := []shared.Field{
		{ID: "q1", Type: "text_short"},
		{ID: "q2", Type: "text_short"},
		{ID: "q3", Type: "text_short"},
	}
	config := QuizConfig{
		SchemaVersion: 1,
		Release:       "WHEN_GRADED",
		Visibility:    QuizVisibility{Total: true, Points: true},
		Exam:          &ExamSettings{TimerSeconds: 600, MaxAttempts: 2, RetryPolicy: "HIGHEST", PassThreshold: &threshold, DrawCount: 2, RandomizeQuestions: true},
		Questions: []QuizQuestion{
			{FieldID: "q1", Strategy: "AUTO", Points: 4, TextAnswers: []string{"depok"}, TextMatch: "FOLD", Tags: []string{"umum"}, Difficulty: "EASY"},
			{FieldID: "q2", Strategy: "AUTO", Points: 4, TextAnswers: []string{"jabar"}, TextMatch: "FOLD", Tags: []string{"geografi"}, Difficulty: "MEDIUM"},
			{FieldID: "q3", Strategy: "AUTO", Points: 4, TextAnswers: []string{"indonesia"}, TextMatch: "FOLD", Difficulty: "HARD"},
		},
	}
	// Hanya q1 dan q2 yang ditarik dalam paket attempt; q3 wajib Skipped (tidak mengurangi nilai).
	res, err := EvaluateAttempt(config, fields, nil, map[string]any{"q1": "Depok", "q2": "Jabar"}, []string{"q1", "q2"})
	if err != nil {
		t.Fatal(err)
	}
	if res.Maximum != 8 || res.Score == nil || *res.Score != 8 || res.Percentage == nil || *res.Percentage != 100 || res.Passed == nil || !*res.Passed {
		t.Fatalf("unexpected subset pass result: %+v", res)
	}
	// Salah 1 dari 2 soal = 50% < 75% -> gagal ambang lulus.
	resFail, err := EvaluateAttempt(config, fields, nil, map[string]any{"q1": "Depok", "q2": "Salah"}, []string{"q1", "q2"})
	if err != nil {
		t.Fatal(err)
	}
	if resFail.Percentage == nil || *resFail.Percentage != 50 || resFail.Passed == nil || *resFail.Passed {
		t.Fatalf("expected fail threshold result, got %+v", resFail)
	}
	part := Participant(config, res, true)
	if part["passed"] == nil || !*(part["passed"].(*bool)) {
		t.Fatalf("expected passed=true in participant projection, got %+v", part)
	}
}

func TestToggleBooleanAutoScore(t *testing.T) {
	cfg := QuizConfig{
		SchemaVersion: 1,
		Release:       "WHEN_GRADED",
		Visibility:    QuizVisibility{Total: true},
		Questions: []QuizQuestion{
			{FieldID: "t1", Strategy: "AUTO", Points: 10, Answer: json.RawMessage(`true`)},
		},
	}
	fields := []shared.Field{{ID: "t1", Type: "toggle", Label: "Produk bagus?"}}
	hit, err := Evaluate(cfg, fields, nil, map[string]any{"t1": true})
	if err != nil || hit.Status != "GRADED" || hit.Score == nil || *hit.Score != 10 {
		t.Fatalf("expected 10 for matching bool true, got %+v err=%v", hit, err)
	}
	miss, err := Evaluate(cfg, fields, nil, map[string]any{"t1": false})
	if err != nil || miss.Status != "GRADED" || miss.Score == nil || *miss.Score != 0 {
		t.Fatalf("expected 0 for non-matching bool false, got %+v err=%v", miss, err)
	}
}
