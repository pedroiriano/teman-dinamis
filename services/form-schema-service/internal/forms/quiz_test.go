package forms

import (
	"encoding/json"
	"os"
	sharedquiz "teman-dinamis/contracts/quiz"
	"testing"
)

func TestQuizPortableFixtures(t *testing.T) {
	var fixture struct {
		Fields []Field `json:"fields"`
		Cases  []struct {
			Name   string     `json:"name"`
			Config QuizConfig `json:"config"`
			Valid  bool       `json:"valid"`
		} `json:"cases"`
	}
	raw, err := os.ReadFile("../schema/testdata/quiz-r34.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	input := draftInput{Title: "Kuis fixture", Fields: fixture.Fields}
	if err := input.normalize(nil); err != nil {
		t.Fatal(err)
	}
	for _, test := range fixture.Cases {
		t.Run(test.Name, func(t *testing.T) {
			err := validateQuiz(&test.Config, input.Fields)
			if (err == nil) != test.Valid {
				t.Fatalf("valid=%v error=%v", test.Valid, err)
			}
		})
	}
}

func TestQuizProjectionExcludesPrivateScores(t *testing.T) {
	score := 23.0
	field := Field{ID: newID(), Type: "radio_group", Label: "Pilihan", Options: []Option{
		{ID: newID(), Label: "A", Score: &score},
	}}
	input := draftInput{Title: "Kuis", Fields: []Field{field}, Metadata: &Metadata{Mode: quizMode}}
	if err := input.normalize(nil); err != nil {
		t.Fatal(err)
	}
	projection, err := participantProjection(VersionSnapshot{Title: input.Title, Fields: input.Fields, Metadata: *input.Metadata})
	if err != nil {
		t.Fatal(err)
	}
	if projection.Mode != quizMode || projection.Fields[0].Options[0].Score != nil || input.Fields[0].Options[0].Score == nil {
		t.Fatal("projection leaked scores or mutated immutable source")
	}
	raw, _ := json.Marshal(projection)
	var shape map[string]any
	_ = json.Unmarshal(raw, &shape)
	if len(shape) != 5 || shape["metadata"] != nil || shape["config"] != nil {
		t.Fatal("unexpected projection shape")
	}
}


func TestR52ExamValidationAndQuestionBankCloning(t *testing.T) {
	opt1, opt2 := newID(), newID()
	fID := newID()
	field := Field{
		ID: fID, Type: "radio_group", Label: "Ibu kota Provinsi Jawa Barat?", Required: true,
		Options: []Option{{ID: opt1, Label: "Bandung"}, {ID: opt2, Label: "Depok"}},
		Config:  Config{Layout: "vertical"},
	}
	threshold := 70.0
	cfg := QuizConfig{
		SchemaVersion: 1,
		Release:       "WHEN_GRADED",
		Visibility:    QuizVisibility{Total: true},
		Exam:          &sharedquiz.ExamSettings{TimerSeconds: 600, MaxAttempts: 2, RetryPolicy: "HIGHEST", PassThreshold: &threshold, RandomizeQuestions: true, RandomizeOptions: true, DrawCount: 1},
		Questions: []QuizQuestion{{
			FieldID: fID, Strategy: "AUTO", Points: 5, Answer: json.RawMessage(`"` + opt1 + `"`),
			Tags: []string{"geografi", "dasar"}, Difficulty: "EASY",
		}},
	}
	if err := validateQuiz(&cfg, []Field{field}); err != nil {
		t.Fatalf("expected valid R5.2 exam config, got %v", err)
	}
	badThreshold := 120.0
	badCfg := cfg
	badCfg.Exam = &sharedquiz.ExamSettings{PassThreshold: &badThreshold}
	if err := validateQuiz(&badCfg, []Field{field}); err == nil {
		t.Fatal("expected pass_threshold > 100 rejected")
	}
	badTimer := cfg
	badTimer.Exam = &sharedquiz.ExamSettings{TimerSeconds: 10}
	if err := validateQuiz(&badTimer, []Field{field}); err == nil {
		t.Fatal("expected timer < 30s rejected")
	}

	// Uji cloneFieldWithFreshIDs: ID baru & kunci jawaban ikut dipetakan ulang.
	cloned, clonedRule := cloneFieldWithFreshIDs(field, &cfg.Questions[0])
	if cloned.ID == field.ID || cloned.Options[0].ID == opt1 || clonedRule.FieldID != cloned.ID {
		t.Fatal("expected fresh IDs when instantiating question bank item")
	}
	var mappedAnswer string
	if err := json.Unmarshal(clonedRule.Answer, &mappedAnswer); err != nil || mappedAnswer != cloned.Options[0].ID {
		t.Fatalf("expected answer key remapped to %s, got %s (%v)", cloned.Options[0].ID, mappedAnswer, err)
	}
}
