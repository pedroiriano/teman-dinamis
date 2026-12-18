package form

import (
	"encoding/json"
	"errors"
	"math"
	"regexp"
	"slices"
	"strings"
)

type Layout struct {
	Sections []Section        `json:"sections"`
	Images   map[string]Media `json:"images,omitempty"`
	Shuffle  []string         `json:"shuffle_options,omitempty"`
}

type Section struct {
	ID      string       `json:"id"`
	Title   string       `json:"title"`
	Items   []LayoutItem `json:"items"`
	Shuffle bool         `json:"shuffle_questions,omitempty"`
	Next    string       `json:"next,omitempty"`
	Routes  []Route      `json:"routes,omitempty"`
	Checks  []Math       `json:"checks,omitempty"`
}

type LayoutItem struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Title string `json:"title,omitempty"`
	Text  string `json:"text,omitempty"`
	Media *Media `json:"media,omitempty"`
	Math  *Math  `json:"math,omitempty"`
}

type Media struct {
	URL     string `json:"url,omitempty"`
	AssetID string `json:"asset_id,omitempty"`
	Alt     string `json:"alt"`
}

type Route struct {
	Field  string `json:"field_id"`
	Option string `json:"option_id"`
	Target string `json:"target"`
}

type Math struct {
	Left     string   `json:"left,omitempty"`
	Operator string   `json:"operator"`
	Right    string   `json:"right,omitempty"`
	Operands []string `json:"operands,omitempty"`
}

var imageURL = regexp.MustCompile(`^https://upload\.wikimedia\.org/wikipedia/(commons|[a-z-]{2,16})/(thumb/)?[a-zA-Z0-9_./%(),-]+\.(png|jpe?g|webp|gif)$`)
var videoURL = regexp.MustCompile(`^https://upload\.wikimedia\.org/wikipedia/(commons|[a-z-]{2,16})/(transcoded/)?[a-zA-Z0-9_./%(),-]+\.(webm|ogv|mp4)$`)

func (media Media) valid(video bool) bool {
	if media.AssetID != "" {
		return !video && media.URL == "" && validID(media.AssetID) && media.AssetID == strings.ToLower(media.AssetID) && textLength(media.Alt, 300, true)
	}
	// Hanya jalur publik statis. Server tidak meminta URL dari pengguna.
	lower := strings.ToLower(media.URL)
	if len(lower) > 600 || strings.Contains(lower, "..") || strings.Contains(lower, "%2e") || strings.Contains(lower, "%2f") ||
		strings.Contains(lower, "%5c") || strings.Contains(lower, "%25") || !textLength(media.Alt, 300, true) {
		return false
	}
	if video {
		return videoURL.MatchString(media.URL)
	}
	return imageURL.MatchString(media.URL)
}

func ChoiceField(field Field) bool {
	return slices.Contains([]string{"radio_group", "checkbox_group", "select_combo"}, field.Type)
}

func NumericField(field Field) bool {
	return slices.Contains([]string{"number_currency", "rating_scale", "linear_scale"}, field.Type) ||
		field.Type == "datetime_picker" && field.Config.Mode == "duration"
}

func ValidateLayout(layout *Layout, fields []Field) error {
	if layout == nil {
		return nil
	}
	if len(layout.Sections) < 1 || len(layout.Sections) > 20 {
		return errors.New("Gunakan 1–20 bagian.")
	}
	byID, placed, sections := map[string]Field{}, map[string]int{}, map[string]int{}
	used, imageTargets := map[string]bool{}, map[string]bool{}
	for _, field := range fields {
		byID[field.ID] = field
		used[field.ID], imageTargets[field.ID] = true, true
		for _, list := range [][]Option{field.Options, field.Rows, field.Columns} {
			for _, option := range list {
				used[option.ID] = true
			}
		}
		for _, option := range field.Options {
			imageTargets[option.ID] = true
		}
	}
	register := func(id string) bool {
		if !validID(id) || id != strings.ToLower(id) || used[id] {
			return false
		}
		used[id] = true
		return true
	}
	count := 0
	for index, section := range layout.Sections {
		if !register(section.ID) || !textLength(section.Title, 200, true) || section.Items == nil {
			return errors.New("ID atau judul bagian tidak valid.")
		}
		sections[section.ID] = index
		count += len(section.Items)
		if count > 200 {
			return errors.New("Tata letak dibatasi hingga 200 item.")
		}
		for _, item := range section.Items {
			if item.Kind == "field" {
				if _, exists := placed[item.ID]; exists || byID[item.ID].ID == "" || item.Title != "" || item.Text != "" || item.Media != nil || item.Math != nil {
					return errors.New("Referensi pertanyaan pada tata letak tidak valid atau ganda.")
				}
				placed[item.ID] = index
				continue
			}
			if !register(item.ID) || !textLength(item.Title, 200, true) || !textLength(item.Text, 2000, false) {
				return errors.New("ID, judul atau deskripsi blok tidak valid.")
			}
			switch item.Kind {
			case "text":
				if item.Media == nil && item.Math == nil {
					continue
				}
			case "image", "video":
				if item.Media != nil && item.Media.valid(item.Kind == "video") && item.Math == nil {
					continue
				}
			case "calculation":
				if item.Media == nil && item.Math != nil {
					continue
				}
			}
			return errors.New("Isi blok tidak sesuai jenis. Media memerlukan URL Wikimedia dan teks alternatif.")
		}
	}
	if len(placed) != len(fields) {
		return errors.New("Setiap pertanyaan harus muncul tepat sekali pada tata letak.")
	}
	for _, field := range fields {
		if field.Condition != nil && placed[field.Condition.FieldID] > placed[field.ID] {
			return errors.New("Kondisi tidak boleh bergantung pada pertanyaan di bagian setelahnya.")
		}
	}
	for id, media := range layout.Images {
		if !imageTargets[id] || !media.valid(false) {
			return errors.New("Gambar pertanyaan atau opsi tidak valid.")
		}
	}
	shuffled := map[string]bool{}
	for _, id := range layout.Shuffle {
		if shuffled[id] || !ChoiceField(byID[id]) {
			return errors.New("Pengacakan opsi memerlukan satu referensi pertanyaan pilihan yang sah.")
		}
		shuffled[id] = true
	}
	for index, section := range layout.Sections {
		forward := func(target string) bool {
			next, exists := sections[target]
			return target == "END" || exists && next > index
		}
		if section.Next != "" && !forward(section.Next) {
			return errors.New("Tujuan bawaan harus bagian setelahnya atau Selesai.")
		}
		seen := map[string]bool{}
		for _, route := range section.Routes {
			field := byID[route.Field]
			if placed[route.Field] != index || !(field.Type == "radio_group" || field.Type == "select_combo" && !field.Config.Multiple) ||
				!slices.ContainsFunc(field.Options, func(option Option) bool { return option.ID == route.Option }) ||
				seen[route.Option] || !forward(route.Target) {
				return errors.New("Percabangan memerlukan opsi tunggal dari bagian ini dan tujuan yang maju.")
			}
			seen[route.Option] = true
		}
		for _, item := range section.Items {
			if item.Math == nil {
				continue
			}
			m := item.Math
			if len(m.Operands) > 0 {
				if m.Left != "" || m.Right != "" || len(m.Operands) < 2 || len(m.Operands) > 20 ||
					!slices.Contains([]string{"SUM", "AVG", "MIN", "MAX"}, m.Operator) {
					return errors.New("Perhitungan multi-isian memerlukan 2–20 pertanyaan angka dan operasi SUM/AVG/MIN/MAX.")
				}
				for _, opID := range m.Operands {
					if !NumericField(byID[opID]) || placed[opID] > index {
						return errors.New("Semua operand perhitungan harus pertanyaan angka yang tersedia pada bagian ini atau sebelumnya.")
					}
				}
				continue
			}
			if !NumericField(byID[m.Left]) || !NumericField(byID[m.Right]) || placed[m.Left] > index || placed[m.Right] > index ||
				!slices.Contains([]string{"ADD", "SUBTRACT", "MULTIPLY", "DIVIDE", "MIN", "MAX", "AVG", "PERCENT", "DIFF_ABS"}, m.Operator) {
				return errors.New("Perhitungan memerlukan dua pertanyaan angka yang tersedia dan operasi yang sah.")
			}
		}
		if len(section.Checks) > 20 {
			return errors.New("Gunakan maksimal 20 validasi antarpertanyaan per bagian.")
		}
		checks := map[string]bool{}
		for _, check := range section.Checks {
			ck := check.Left + "|" + check.Operator + "|" + check.Right
			if checks[ck] || len(check.Operands) > 0 || check.Left == check.Right || !NumericField(byID[check.Left]) || !NumericField(byID[check.Right]) ||
				placed[check.Left] != index || placed[check.Right] > index || !slices.Contains([]string{"LTE", "GTE", "EQ"}, check.Operator) {
				return errors.New("Validasi antarpertanyaan memerlukan dua isian angka berbeda dan operasi yang sah.")
			}
			checks[ck] = true
		}
	}
	return nil
}

// EvaluateLayout walks only sections reached by validated option IDs. Answers
// from skipped sections cannot unlock conditions or influence calculations.
func EvaluateLayout(layout *Layout, fields []Field, answers map[string]any) (map[string]float64, error) {
	return walkLayout(layout, fields, answers, map[string]bool{})
}

func walkLayout(layout *Layout, fields []Field, answers map[string]any, active map[string]bool) (map[string]float64, error) {
	byID, indexes := map[string]Field{}, map[string]int{}
	for _, field := range fields {
		byID[field.ID] = field
	}
	for index, section := range layout.Sections {
		indexes[section.ID] = index
	}
	accepted := map[string]any{}
	results := map[string]float64{}
	for index := 0; index < len(layout.Sections); {
		section := layout.Sections[index]
		reachable := map[string]bool{}
		for _, item := range section.Items {
			if item.Kind == "field" {
				reachable[item.ID] = true
			}
		}
		var visible func(Field, int) bool
		visible = func(field Field, depth int) bool {
			if depth > len(fields) {
				return false
			}
			c := field.Condition
			if c == nil {
				return true
			}
			value, exists := accepted[c.FieldID]
			if reachable[c.FieldID] {
				value, exists = answers[c.FieldID]
				exists = exists && visible(byID[c.FieldID], depth+1)
			}
			return exists && matchesCondition(*c, value)
		}
		for id := range reachable {
			field := byID[id]
			if !visible(field, 0) {
				continue
			}
			active[id] = true
			if value, exists := answers[id]; exists {
				accepted[id] = value
			} else if field.Required {
				return nil, errors.New("pertanyaan wajib pada bagian aktif belum dijawab")
			}
		}
		for _, check := range section.Checks {
			if !passesComparison(check, accepted) {
				return nil, errors.New("nilai tidak memenuhi validasi antarpertanyaan")
			}
		}
		for _, item := range section.Items {
			if item.Math != nil {
				if value, ok := calculate(*item.Math, accepted); ok {
					results[item.ID] = value
				}
			}
		}
		target := section.Next
		for _, route := range section.Routes {
			if value, ok := accepted[route.Field].(string); ok && value == route.Option {
				target = route.Target
				break
			}
		}
		switch target {
		case "END":
			index = len(layout.Sections)
		case "":
			index++
		default:
			index = indexes[target]
		}
	}
	if len(accepted) != len(answers) {
		return nil, errors.New("jawaban pada bagian atau pertanyaan tersembunyi")
	}
	return results, nil
}

func passesComparison(rule Math, answers map[string]any) bool {
	left, hasLeft := layoutNumber(answers[rule.Left])
	right, hasRight := layoutNumber(answers[rule.Right])
	if !hasLeft || !hasRight {
		return true
	}
	switch rule.Operator {
	case "LTE":
		return left <= right
	case "GTE":
		return left >= right
	case "EQ":
		return left == right
	}
	return false
}

func matchesCondition(c Condition, value any) bool {
	if value == nil || value == "" {
		return false
	}
	switch c.Operator {
	case "not_empty":
		switch value := value.(type) {
		case string:
			return strings.TrimSpace(value) != ""
		case []any:
			return len(value) > 0
		case map[string]any:
			return len(value) > 0
		default:
			return true
		}
	case "contains":
		if array, ok := value.([]any); ok {
			return slices.Contains(array, c.Value)
		}
	case "equals", "not_equals":
		text, isText := value.(string)
		equal := isText && text == c.Value
		if number, ok := layoutNumber(value); ok {
			other, comparable := layoutNumber(c.Value)
			equal = comparable && number == other
		}
		return equal == (c.Operator == "equals")
	}
	return false
}

func layoutNumber(value any) (float64, bool) {
	switch value := value.(type) {
	case json.Number:
		number, err := value.Float64()
		return number, err == nil
	case float64:
		return value, true
	case int:
		return float64(value), true
	}
	return 0, false
}

func calculate(rule Math, answers map[string]any) (float64, bool) {
	const limit = 1e9
	if len(rule.Operands) >= 2 {
		vals := make([]float64, 0, len(rule.Operands))
		for _, id := range rule.Operands {
			v, ok := layoutNumber(answers[id])
			if !ok || math.Abs(v) > limit {
				return 0, false
			}
			vals = append(vals, v)
		}
		var result float64
		switch rule.Operator {
		case "SUM":
			for _, v := range vals {
				result += v
			}
		case "AVG":
			for _, v := range vals {
				result += v
			}
			result /= float64(len(vals))
		case "MIN":
			result = vals[0]
			for _, v := range vals[1:] {
				if v < result {
					result = v
				}
			}
		case "MAX":
			result = vals[0]
			for _, v := range vals[1:] {
				if v > result {
					result = v
				}
			}
		default:
			return 0, false
		}
		return math.Round(result*1e6) / 1e6, !math.IsNaN(result) && !math.IsInf(result, 0) && math.Abs(result) <= limit
	}
	left, hasLeft := layoutNumber(answers[rule.Left])
	right, hasRight := layoutNumber(answers[rule.Right])
	if !hasLeft || !hasRight || math.Abs(left) > limit || math.Abs(right) > limit {
		return 0, false
	}
	var result float64
	switch rule.Operator {
	case "ADD":
		result = left + right
	case "SUBTRACT":
		result = left - right
	case "MULTIPLY":
		result = left * right
	case "DIVIDE":
		if right == 0 {
			return 0, false
		}
		result = left / right
	case "MIN":
		result = math.Min(left, right)
	case "MAX":
		result = math.Max(left, right)
	case "AVG":
		result = (left + right) / 2
	case "PERCENT":
		if right == 0 {
			return 0, false
		}
		result = (left / right) * 100
	case "DIFF_ABS":
		result = math.Abs(left - right)
	default:
		return 0, false
	}
	return math.Round(result*1e6) / 1e6, !math.IsNaN(result) && !math.IsInf(result, 0) && math.Abs(result) <= limit
}

// ActiveFields mengembalikan field yang benar-benar dicapai, termasuk opsional
// kosong. Pertanyaan yang dilewati tidak masuk pembagi nilai peserta.
func ActiveFields(fields []Field, layout *Layout, answers map[string]any) (map[string]bool, error) {
	active := map[string]bool{}
	if layout != nil {
		_, err := walkLayout(layout, fields, answers, active)
		return active, err
	}
	byID := map[string]Field{}
	for _, field := range fields {
		byID[field.ID] = field
	}
	var visible func(Field, int) bool
	visible = func(field Field, depth int) bool {
		if depth > len(fields) {
			return false
		}
		if field.Condition == nil {
			return true
		}
		source, ok := byID[field.Condition.FieldID]
		value, exists := answers[field.Condition.FieldID]
		return ok && exists && visible(source, depth+1) && matchesCondition(*field.Condition, value)
	}
	for _, field := range fields {
		active[field.ID] = visible(field, 0)
	}
	return active, nil
}
