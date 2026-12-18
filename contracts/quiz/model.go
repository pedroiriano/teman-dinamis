package quiz

import "encoding/json"

// ExamSettings mengatur fitur ujian R5.2 (paket acak, timer server, batas percobaan,
// ambang lulus, dan kebijakan retry) secara aditif tanpa mematahkan QuizConfig v1.
type ExamSettings struct {
	TimerSeconds       int      `json:"timer_seconds,omitempty"`
	MaxAttempts        int      `json:"max_attempts,omitempty"`
	RetryPolicy        string   `json:"retry_policy,omitempty"`
	PassThreshold      *float64 `json:"pass_threshold,omitempty"`
	RandomizeQuestions bool     `json:"randomize_questions,omitempty"`
	RandomizeOptions   bool     `json:"randomize_options,omitempty"`
	DrawCount          int      `json:"draw_count,omitempty"`
}

// PublicExamSettings adalah proyeksi publik non-rahasia bagi peserta (tanpa kunci/rubrik).
type PublicExamSettings struct {
	TimerSeconds       int      `json:"timer_seconds,omitempty"`
	MaxAttempts        int      `json:"max_attempts,omitempty"`
	RetryPolicy        string   `json:"retry_policy,omitempty"`
	PassThreshold      *float64 `json:"pass_threshold,omitempty"`
	RandomizeQuestions bool     `json:"randomize_questions,omitempty"`
	RandomizeOptions   bool     `json:"randomize_options,omitempty"`
	DrawCount          int      `json:"draw_count,omitempty"`
}

type QuizConfig struct {
	SchemaVersion int            `json:"schema_version"`
	Release       string         `json:"release_policy"`
	Visibility    QuizVisibility `json:"visibility"`
	Questions     []QuizQuestion `json:"questions"`
	Exam          *ExamSettings  `json:"exam,omitempty"`
}

type QuizVisibility struct {
	Total          bool `json:"total_score"`
	Points         bool `json:"item_points"`
	Incorrect      bool `json:"incorrect_items"`
	CorrectAnswers bool `json:"correct_answers"`
	Feedback       bool `json:"feedback"`
}

type QuizQuestion struct {
	FieldID     string          `json:"field_id"`
	Strategy    string          `json:"strategy"`
	Points      int             `json:"points"`
	Answer      json.RawMessage `json:"answer,omitempty"`
	TextAnswers []string        `json:"text_answers,omitempty"`
	TextMatch   string          `json:"text_match,omitempty"`
	Rubric      []QuizCriterion `json:"rubric,omitempty"`
	Feedback    QuizFeedback    `json:"feedback"`
	Tags        []string        `json:"tags,omitempty"`
	Difficulty  string          `json:"difficulty,omitempty"`
}

type QuizCriterion struct {
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
	Points      int    `json:"points"`
}

type QuizFeedback struct {
	General   string `json:"general,omitempty"`
	Correct   string `json:"correct,omitempty"`
	Incorrect string `json:"incorrect,omitempty"`
}
