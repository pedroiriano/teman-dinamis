// Package form owns the portable field, layout and answer contract shared by producer and consumer.
package form

import (
	"regexp"
	"strings"
	_ "time/tzdata"
	"unicode/utf8"
)

var idPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func validID(value string) bool { return idPattern.MatchString(value) }
func textLength(value string, limit int, required bool) bool {
	return !strings.ContainsRune(value, 0) && utf8.RuneCountInString(value) <= limit && (!required || strings.TrimSpace(value) != "")
}

type Option struct {
	ID       string   `json:"id"`
	Label    string   `json:"label"`
	Group    string   `json:"group,omitempty"`
	Score    *float64 `json:"score,omitempty"`
	Required *bool    `json:"required,omitempty"`
}

type Condition struct {
	FieldID  string `json:"field_id"`
	Operator string `json:"operator"`
	Value    any    `json:"value,omitempty"`
}

type Config struct {
	Placeholder      string   `json:"placeholder,omitempty"`
	Format           string   `json:"format,omitempty"`
	Pattern          string   `json:"pattern,omitempty"`
	Mask             bool     `json:"mask,omitempty"`
	MinLength        *int     `json:"min_length,omitempty"`
	MaxLength        *int     `json:"max_length,omitempty"`
	MinWords         *int     `json:"min_words,omitempty"`
	MaxWords         *int     `json:"max_words,omitempty"`
	Multiple         bool     `json:"multiple,omitempty"`
	Searchable       *bool    `json:"searchable,omitempty"`
	MinChoices       *int     `json:"min_choices,omitempty"`
	MaxChoices       *int     `json:"max_choices,omitempty"`
	OptionSource     string   `json:"option_source,omitempty"`
	Layout           string   `json:"layout,omitempty"`
	AllowOther       bool     `json:"allow_other,omitempty"`
	SelectAll        bool     `json:"select_all,omitempty"`
	Min              *float64 `json:"min,omitempty"`
	Max              *float64 `json:"max,omitempty"`
	Step             *float64 `json:"step,omitempty"`
	Precision        *int     `json:"precision,omitempty"`
	Currency         string   `json:"currency,omitempty"`
	Mode             string   `json:"mode,omitempty"`
	MinDate          string   `json:"min_date,omitempty"`
	MaxDate          string   `json:"max_date,omitempty"`
	ExcludedDates    []string `json:"excluded_dates,omitempty"`
	ExcludedWeekdays []int    `json:"excluded_weekdays,omitempty"`
	Timezone         string   `json:"timezone,omitempty"`
	MinDuration      *int     `json:"min_duration_seconds,omitempty"`
	MaxDuration      *int     `json:"max_duration_seconds,omitempty"`
	ScaleStart       *int     `json:"scale_start,omitempty"`
	ScaleEnd         *int     `json:"scale_end,omitempty"`
	ScaleMax         int      `json:"scale_max,omitempty"`
	LeftLabel        string   `json:"left_label,omitempty"`
	RightLabel       string   `json:"right_label,omitempty"`
	Appearance       string   `json:"appearance,omitempty"`
	MIMETypes        []string `json:"mime_types,omitempty"`
	MaxFiles         int      `json:"max_files,omitempty"`
	MaxBytes         int64    `json:"max_bytes,omitempty"`
	UniqueColumn     bool     `json:"unique_column,omitempty"`
	SignatureMethods []string `json:"signature_methods,omitempty"`
	UniqueValue      bool     `json:"unique_value,omitempty"`
	Prefix           string   `json:"prefix,omitempty"`
	Padding          int      `json:"padding,omitempty"`
}

type Field struct {
	ID          string     `json:"id"`
	Type        string     `json:"type"`
	Label       string     `json:"label"`
	Description string     `json:"description,omitempty"`
	Required    bool       `json:"required"`
	Config      Config     `json:"config,omitempty"`
	Options     []Option   `json:"options,omitempty"`
	Rows        []Option   `json:"rows,omitempty"`
	Columns     []Option   `json:"columns,omitempty"`
	Condition   *Condition `json:"condition,omitempty"`
}
