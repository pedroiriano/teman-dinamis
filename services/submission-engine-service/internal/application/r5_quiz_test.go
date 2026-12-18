package application

import (
	"testing"

	shared "teman-dinamis/contracts/form"
	"teman-dinamis/contracts/quiz"
)

func TestR52BuildFrozenExamPackageAndSubsetValidation(t *testing.T) {
	optA := "11111111-1111-4111-8111-111111111111"
	optB := "22222222-2222-4222-8222-222222222222"
	f1 := shared.Field{ID: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", Type: "radio_group", Label: "Soal 1", Required: true,
		Options: []shared.Option{{ID: optA, Label: "A"}, {ID: optB, Label: "B"}}, Config: shared.Config{Layout: "vertical"}}
	f2 := shared.Field{ID: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", Type: "text_short", Label: "Soal 2", Required: true, Config: shared.Config{Format: "none"}}
	f3 := shared.Field{ID: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", Type: "text_short", Label: "Soal 3", Required: true, Config: shared.Config{Format: "none"}}
	fields := []shared.Field{f1, f2, f3}

	exam := &quiz.PublicExamSettings{
		TimerSeconds:       300,
		MaxAttempts:        2,
		RandomizeQuestions: true,
		RandomizeOptions:   true,
		DrawCount:          2,
	}
	if !examRequiresAttempt(exam) {
		t.Fatal("expected examRequiresAttempt = true")
	}
	order, optOrders := buildFrozenExamPackage(fields, exam)
	if len(order) != 2 {
		t.Fatalf("expected 2 drawn questions, got %d", len(order))
	}
	if order[0] == order[1] {
		t.Fatal("duplicate question in drawn package")
	}
	// Jika f1 masuk paket, opsi f1 harus tersimpan pada optOrders.
	for _, id := range order {
		if id == f1.ID && len(optOrders[f1.ID]) != 2 {
			t.Fatalf("expected 2 shuffled options for f1, got %v", optOrders[f1.ID])
		}
	}

	// Validasi subset: jawaban hanya untuk paket terbeku (f2, f3) harus lulus meskipun f1 wajib diisi.
	compiled, err := shared.Compile(fields)
	if err != nil {
		t.Fatal(err)
	}
	proj := publicSnapshot{Title: "Ujian", Fields: fields, Compiled: compiled, Mode: "QUIZ", Exam: exam}
	if err := validateAttemptAnswers(proj, []string{f2.ID, f3.ID}, map[string]any{f2.ID: "Satu", f3.ID: "Dua"}); err != nil {
		t.Fatalf("expected drawn subset answers valid, got %v", err)
	}
	// Jawaban untuk f1 yang tidak masuk paket harus ditolak.
	if err := validateAttemptAnswers(proj, []string{f2.ID, f3.ID}, map[string]any{f1.ID: optA, f2.ID: "Satu", f3.ID: "Dua"}); err == nil {
		t.Fatal("expected out-of-package answer rejected")
	}
}
