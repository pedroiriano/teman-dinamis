package forms

import (
	"bytes"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	sharedquiz "teman-dinamis/contracts/quiz"
)

const quizMode = "QUIZ"

// Tipe privat bersama menjaga snapshot penilaian produsen dan consumer tetap kompatibel.
type QuizConfig = sharedquiz.QuizConfig
type QuizVisibility = sharedquiz.QuizVisibility
type QuizQuestion = sharedquiz.QuizQuestion
type QuizCriterion = sharedquiz.QuizCriterion
type QuizFeedback = sharedquiz.QuizFeedback

func defaultQuizConfig() QuizConfig {
	return QuizConfig{SchemaVersion: 1, Release: "MANUAL", Visibility: QuizVisibility{Total: true}, Questions: []QuizQuestion{}}
}

func formMode(metadata Metadata) string {
	if metadata.Mode != "" {
		return metadata.Mode
	}
	if metadata.Purpose == "SURVEY" {
		return "SURVEY"
	}
	// QUIZ lama adalah kategori template, belum mode penilaian.
	return "FORM"
}

func validMode(mode string) bool {
	return mode == "FORM" || mode == "SURVEY" || mode == quizMode
}

func validateQuiz(config *QuizConfig, fields []Field) error {
	if config.Questions == nil {
		config.Questions = []QuizQuestion{}
	}
	if config.SchemaVersion != 1 || (config.Release != "MANUAL" && config.Release != "WHEN_GRADED") {
		return errors.New("Versi konfigurasi atau kebijakan pelepasan nilai tidak valid.")
	}
	if len(config.Questions) > len(fields) {
		return errors.New("Konfigurasi melebihi jumlah pertanyaan.")
	}
	if config.Exam != nil {
		ex := config.Exam
		if ex.TimerSeconds < 0 || (ex.TimerSeconds > 0 && (ex.TimerSeconds < 30 || ex.TimerSeconds > 28800)) {
			return errors.New("Timer ujian harus 0 (tanpa batas) atau antara 30 detik hingga 8 jam.")
		}
		if ex.MaxAttempts < 0 || ex.MaxAttempts > 20 {
			return errors.New("Batas percobaan ujian harus antara 0 (tanpa batas) hingga 20.")
		}
		if ex.RetryPolicy != "" && !slices.Contains([]string{"NONE", "HIGHEST", "LATEST", "AVERAGE"}, ex.RetryPolicy) {
			return errors.New("Kebijakan pengulangan nilai ujian tidak valid.")
		}
		if ex.PassThreshold != nil && (*ex.PassThreshold < 0 || *ex.PassThreshold > 100) {
			return errors.New("Ambang kelulusan harus berada pada rentang 0–100%.")
		}
		if ex.DrawCount < 0 || ex.DrawCount > len(fields) {
			return errors.New("Jumlah soal yang ditarik melebihi jumlah pertanyaan pada formulir.")
		}
	}
	index := map[string]Field{}
	for _, field := range fields {
		index[field.ID] = field
	}
	seen := map[string]bool{}
	for _, question := range config.Questions {
		field, exists := index[question.FieldID]
		if !exists || seen[question.FieldID] || question.Points < 1 || question.Points > 1000 {
			return errors.New("Aturan kuis memerlukan pertanyaan yang unik dan poin 1–1.000.")
		}
		if question.Difficulty != "" && !slices.Contains([]string{"EASY", "MEDIUM", "HARD"}, question.Difficulty) {
			return errors.New("Tingkat kesulitan soal harus EASY, MEDIUM, atau HARD.")
		}
		if len(question.Tags) > 8 {
			return errors.New("Maksimal 8 tag per soal kuis.")
		}
		for _, tag := range question.Tags {
			if !textLength(strings.TrimSpace(tag), 40, true) {
				return errors.New("Tag soal tidak boleh kosong dan maksimal 40 karakter.")
			}
		}
		seen[question.FieldID] = true
		for _, feedback := range []string{question.Feedback.General, question.Feedback.Correct, question.Feedback.Incorrect} {
			if !textLength(feedback, 2000, false) {
				return errors.New("Umpan balik dibatasi hingga 2.000 karakter per jenis.")
			}
		}
		switch question.Strategy {
		case "AUTO":
			if len(question.Rubric) > 0 || !validAutomaticKey(field, question) {
				return errors.New("Kunci otomatis tidak sesuai dengan tipe, opsi, atau batas pertanyaan.")
			}
		case "MANUAL":
			if len(question.Answer) > 0 || len(question.TextAnswers) > 0 || question.TextMatch != "" ||
				question.Feedback.Correct != "" || question.Feedback.Incorrect != "" || !validRubric(question) {
				return errors.New("Rubrik manual harus sesuai poin pertanyaan dan hanya memakai umpan balik umum.")
			}
		default:
			return errors.New("Strategi penilaian tidak valid.")
		}
	}
	return nil
}

func validRubric(question QuizQuestion) bool {
	if len(question.Rubric) > 12 {
		return false
	}
	total := 0
	labels := map[string]bool{}
	for _, item := range question.Rubric {
		label := strings.ToLower(strings.TrimSpace(item.Label))
		if !textLength(item.Label, 120, true) || !textLength(item.Description, 1000, false) ||
			item.Points < 1 || item.Points > question.Points || labels[label] {
			return false
		}
		labels[label] = true
		total += item.Points
	}
	return len(question.Rubric) == 0 || total == question.Points
}

func validAutomaticKey(field Field, question QuizQuestion) bool {
	if field.Type == "text_short" {
		if len(question.Answer) > 0 || len(question.TextAnswers) < 1 || len(question.TextAnswers) > 10 ||
			!slices.Contains([]string{"EXACT", "FOLD"}, question.TextMatch) {
			return false
		}
		seen := []string{}
		for _, answer := range question.TextAnswers {
			answer = strings.TrimSpace(answer)
			if !textLength(answer, 1000, true) || !answerMatchesField(field, answer) {
				return false
			}
			for _, prior := range seen {
				if prior == answer || question.TextMatch == "FOLD" && strings.EqualFold(prior, answer) {
					return false
				}
			}
			seen = append(seen, answer)
		}
		return true
	}
	if !choiceField(field) && !numericField(field) && field.Type != "toggle" || len(question.TextAnswers) != 0 || question.TextMatch != "" {
		return false
	}
	var answer any
	decoder := json.NewDecoder(bytes.NewReader(question.Answer))
	decoder.UseNumber()
	if err := decoder.Decode(&answer); err != nil {
		return false
	}
	// Kunci pilihan mengacu pada opsi kanonis. Jawaban bebas "lainnya"
	// dan himpunan opsi kosong tidak membentuk kunci otomatis.
	switch value := answer.(type) {
	case bool:
		if field.Type != "toggle" {
			return false
		}
	case string:
		if !choiceField(field) {
			return false
		}
	case []any:
		if len(value) == 0 {
			return false
		}
	case json.Number:
		if !numericField(field) {
			return false
		}
	default:
		return false
	}
	return answerMatchesField(field, answer)
}

func answerMatchesField(field Field, answer any) bool {
	// Validasi memakai compiler tipe yang sama dengan formulir. Sertakan
	// aturan domain tanpa bergantung pada pertanyaan lain atau cabang.
	field.Condition = nil
	compiled, err := Compile([]Field{field})
	return err == nil && ValidateAnswers([]Field{field}, compiled, map[string]any{field.ID: answer}) == nil
}
