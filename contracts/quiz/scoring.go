package quiz

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"math"
	"math/big"
	"slices"
	"strings"
	shared "teman-dinamis/contracts/form"
)

type Mark struct {
	FieldID  string   `json:"field_id"`
	Maximum  int      `json:"maximum"`
	Points   *float64 `json:"points"`
	Strategy string   `json:"strategy"`
	Skipped  bool     `json:"skipped,omitempty"`
	Feedback string   `json:"feedback,omitempty"`
}
type Result struct {
	Status     string   `json:"status"`
	Score      *float64 `json:"score"`
	Maximum    int      `json:"maximum"`
	Percentage *float64 `json:"percentage,omitempty"`
	Passed     *bool    `json:"passed,omitempty"`
	Marks      []Mark   `json:"marks"`
}
type Override struct {
	FieldID  string  `json:"field_id"`
	Points   float64 `json:"points"`
	Feedback string  `json:"feedback"`
}

// UnmarshalJSON membedakan nilai nol eksplisit dari points yang hilang/null.
func (change *Override) UnmarshalJSON(raw []byte) error {
	var input struct {
		FieldID  string   `json:"field_id"`
		Points   *float64 `json:"points"`
		Feedback string   `json:"feedback"`
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF || input.Points == nil {
		return errors.New("nilai angka wajib diberikan")
	}
	*change = Override{FieldID: input.FieldID, Points: *input.Points, Feedback: input.Feedback}
	return nil
}

// Evaluate hanya memakai kunci snapshot versi respons, bukan draf terbaru.
// MANUAL yang belum dinilai memakai null; tidak pernah disamarkan sebagai nol.
func Evaluate(config QuizConfig, fields []shared.Field, layout *shared.Layout, answers map[string]any) (Result, error) {
	return EvaluateAttempt(config, fields, layout, answers, nil)
}

// EvaluateAttempt mengevaluasi jawaban terhadap paket soal terbeku (attemptFieldIDs)
// jika kuis memakai undian/paket acak R5.2; soal di luar paket ditandai Skipped.
func EvaluateAttempt(config QuizConfig, fields []shared.Field, layout *shared.Layout, answers map[string]any, attemptFieldIDs []string) (Result, error) {
	active, err := shared.ActiveFields(fields, layout, answers)
	if err != nil {
		return Result{}, err
	}
	var allowed map[string]bool
	if len(attemptFieldIDs) > 0 {
		allowed = make(map[string]bool, len(attemptFieldIDs))
		for _, id := range attemptFieldIDs {
			allowed[id] = true
		}
	}
	result := Result{Marks: []Mark{}}
	for _, question := range config.Questions {
		skipped := !active[question.FieldID] || (allowed != nil && !allowed[question.FieldID])
		mark := Mark{FieldID: question.FieldID, Maximum: question.Points, Strategy: question.Strategy, Skipped: skipped}
		if mark.Skipped {
			mark.Maximum = 0
		} else if question.Strategy == "AUTO" {
			value := 0.0
			if correct(question, answers[question.FieldID]) {
				value = float64(question.Points)
				mark.Feedback = question.Feedback.Correct
			} else {
				mark.Feedback = question.Feedback.Incorrect
			}
			if mark.Feedback == "" {
				mark.Feedback = question.Feedback.General
			}
			mark.Points = &value
		} else {
			mark.Feedback = question.Feedback.General
		}
		result.Marks = append(result.Marks, mark)
	}
	result.recalculate()
	result.ApplyThreshold(config.Exam)
	return result, nil
}

// ApplyThreshold menghitung persentase dan status lulus/belum lulus sesuai ambang R5.2.
func (result *Result) ApplyThreshold(exam *ExamSettings) {
	result.Percentage = nil
	result.Passed = nil
	if result.Status != "GRADED" || result.Score == nil || result.Maximum <= 0 {
		return
	}
	pct := math.Round((*result.Score/float64(result.Maximum))*10000) / 100
	result.Percentage = &pct
	if exam != nil && exam.PassThreshold != nil {
		ok := pct >= *exam.PassThreshold
		result.Passed = &ok
	}
}
func (result *Result) recalculate() {
	total := 0.0
	maximum := 0
	pending := false
	for _, mark := range result.Marks {
		if mark.Skipped {
			continue
		}
		maximum += mark.Maximum
		if mark.Points == nil {
			pending = true
		} else {
			total += *mark.Points
		}
	}
	result.Maximum = maximum
	result.Status = "GRADED"
	result.Score = nil
	if pending {
		result.Status = "PENDING_MANUAL"
	} else {
		total = math.Round(total*100) / 100
		result.Score = &total
	}
}

// ApplyOverrides memvalidasi seluruh perubahan sebelum mengubah nilai, agar
// satu skor tidak sah tidak meninggalkan hasil parsial di memori/transaksi.
func ApplyOverrides(result Result, changes []Override) (Result, error) {
	if len(changes) == 0 || len(changes) > 100 {
		return result, errors.New("pilih nilai yang akan disimpan")
	}
	seen := map[string]bool{}
	for _, change := range changes {
		index := slices.IndexFunc(result.Marks, func(mark Mark) bool { return mark.FieldID == change.FieldID })
		if index < 0 || seen[change.FieldID] || result.Marks[index].Skipped || math.IsNaN(change.Points) || math.IsInf(change.Points, 0) || change.Points < 0 || change.Points > float64(result.Marks[index].Maximum) || len([]rune(change.Feedback)) > 2000 || strings.ContainsRune(change.Feedback, 0) {
			return result, errors.New("nilai, pertanyaan atau umpan balik tidak sah")
		}
		seen[change.FieldID] = true
	}
	result.Marks = append([]Mark(nil), result.Marks...)
	for _, change := range changes {
		for i := range result.Marks {
			if result.Marks[i].FieldID == change.FieldID {
				value := math.Round(change.Points*100) / 100
				result.Marks[i].Points = &value
				result.Marks[i].Feedback = change.Feedback
			}
		}
	}
	result.recalculate()
	return result, nil
}
func correct(question QuizQuestion, value any) bool {
	if value == nil {
		return false
	}
	if len(question.TextAnswers) > 0 {
		text, ok := value.(string)
		if !ok {
			return false
		}
		text = strings.TrimSpace(text)
		for _, answer := range question.TextAnswers {
			answer = strings.TrimSpace(answer)
			if question.TextMatch == "FOLD" && strings.EqualFold(text, answer) || question.TextMatch != "FOLD" && text == answer {
				return true
			}
		}
		return false
	}
	var key any
	decoder := json.NewDecoder(strings.NewReader(string(question.Answer)))
	decoder.UseNumber()
	if decoder.Decode(&key) != nil {
		return false
	}
	switch expected := key.(type) {
	case json.Number:
		number, ok := value.(json.Number)
		if !ok {
			if n, valid := value.(float64); valid {
				raw, _ := json.Marshal(n)
				number = json.Number(raw)
				ok = true
			}
		}
		if !ok {
			return false
		}
		a, okA := new(big.Rat).SetString(string(expected))
		b, okB := new(big.Rat).SetString(string(number))
		return okA && okB && a.Cmp(b) == 0
	case []any:
		actual, ok := value.([]any)
		if !ok || len(actual) != len(expected) {
			return false
		}
		values := map[string]bool{}
		for _, item := range actual {
			text, valid := item.(string)
			if !valid || values[text] {
				return false
			}
			values[text] = true
		}
		for _, item := range expected {
			text, valid := item.(string)
			if !valid || !values[text] {
				return false
			}
		}
		return true
	case string:
		actual, ok := value.(string)
		return ok && actual == expected
	case bool:
		actual, ok := value.(bool)
		return ok && actual == expected
	}
	return false
}

// Participant mengekspor hanya bagian yang diizinkan setelah nilai dilepas.
func Participant(config QuizConfig, result Result, released bool) map[string]any {
	if !released {
		status := "HELD"
		if result.Status == "PENDING_MANUAL" {
			status = "PENDING_MANUAL"
		}
		return map[string]any{"status": status}
	}
	output := map[string]any{"status": "RELEASED"}
	if config.Visibility.Total {
		output["score"] = result.Score
		output["maximum"] = result.Maximum
		if result.Percentage != nil {
			output["percentage"] = result.Percentage
		}
		if result.Passed != nil {
			output["passed"] = result.Passed
		}
		if config.Exam != nil && config.Exam.PassThreshold != nil {
			output["pass_threshold"] = config.Exam.PassThreshold
		}
	}
	items := []map[string]any{}
	for _, mark := range result.Marks {
		if mark.Skipped {
			continue
		}
		item := map[string]any{"field_id": mark.FieldID}
		if config.Visibility.Points {
			item["points"] = mark.Points
			item["maximum"] = mark.Maximum
		}
		if config.Visibility.Incorrect && mark.Points != nil {
			item["incorrect"] = *mark.Points < float64(mark.Maximum)
		}
		if config.Visibility.Feedback {
			item["feedback"] = mark.Feedback
		}
		if config.Visibility.CorrectAnswers {
			for _, question := range config.Questions {
				if question.FieldID == mark.FieldID && question.Strategy == "AUTO" {
					if len(question.TextAnswers) > 0 {
						item["correct_answers"] = question.TextAnswers
					} else if len(question.Answer) > 0 {
						item["correct_answer"] = question.Answer
					}
				}
			}
		}
		items = append(items, item)
	}
	if config.Visibility.Points || config.Visibility.Incorrect || config.Visibility.Feedback || config.Visibility.CorrectAnswers {
		output["items"] = items
	}
	return output
}
