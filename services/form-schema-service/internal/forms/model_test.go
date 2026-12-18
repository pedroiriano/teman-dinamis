package forms

import (
	"strings"
	"testing"
)

func TestDraftInput(t *testing.T) {
	input := draftInput{Title: " Survei ", Field: Field{Type: "text_short", Label: " Nama "}}
	if err := input.validate(nil); err != nil || input.Title != "Survei" || input.Field.Label != "Nama" {
		t.Fatal("valid short-text draft rejected")
	}
	existing := Draft{Field: input.Field, Fields: input.Fields}
	input.Fields = nil // Klien F2.1 hanya mengirim field, bukan fields.
	input.Field.ID = existing.Field.ID
	input.Revision = 1
	input.Field.Required = true
	if err := input.validate(&existing); err != nil {
		t.Fatal("editing label and required must preserve field identity")
	}
	input.Field.ID = "019aa111-1111-7111-8111-222222222222"
	if err := input.validate(&existing); err == nil {
		t.Fatal("replacing a field ID must be rejected")
	}
}

func TestDraftValidationLimits(t *testing.T) {
	for _, input := range []draftInput{
		{Title: " ", Field: Field{Type: "text_short", Label: "Nama"}},
		{Title: strings.Repeat("a", 201), Field: Field{Type: "text_short", Label: "Nama"}},
		{Title: "Survei", Field: Field{Type: "textarea", Label: "Nama"}},
		{Title: "Survei", Field: Field{Type: "text_short", Label: " "}},
		{Title: "Survei", Revision: 1, Field: Field{Type: "text_short", Label: "Nama"}},
	} {
		if err := input.validate(nil); err == nil {
			t.Fatal("invalid draft accepted")
		}
	}
}
