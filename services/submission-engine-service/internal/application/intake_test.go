package application

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	shared "teman-dinamis/contracts/form"
)

func TestTicketBindingAndAuthentication(t *testing.T) {
	key := []byte(strings.Repeat("a", 64))
	ticket := intakeTicket{Form: randomID(), Entity: randomID(), Unit: randomID(), Version: 2, Hash: strings.Repeat("f", 64), ID: randomID(), Expires: time.Now().UTC().Truncate(time.Second)}
	sealed, err := sealTicket(key, ticket)
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := openTicket(key, sealed)
	if err != nil || decoded != ticket {
		t.Fatal("ticket roundtrip failed")
	}
	for _, raw := range []string{"", sealed[:20], sealed[:len(sealed)-8] + "AAAAAAAA"} {
		if _, err = openTicket(key, raw); err == nil {
			t.Fatal("tampered ticket accepted")
		}
	}
	if _, err = openTicket([]byte(strings.Repeat("b", 64)), sealed); err == nil {
		t.Fatal("foreign key accepted")
	}
}

func TestConsumerSharedAnswerFixtures(t *testing.T) {
	directory := os.Getenv("SCHEMA_FIXTURE_DIR")
	if directory == "" {
		directory = "../../../form-schema-service/internal/schema/testdata"
	}
	for _, name := range []string{"f22.json", "r32.json"} {
		raw, err := os.ReadFile(filepath.Join(directory, name))
		if err != nil {
			t.Fatal(err)
		}
		var fixtures struct {
			Suites []struct {
				Name     string
				Fields   []shared.Field
				Compiled json.RawMessage `json:"compiled_schema"`
				Cases    []struct {
					Name    string
					Valid   bool
					Answers map[string]any
				}
			}
		}
		if err = json.Unmarshal(raw, &fixtures); err != nil {
			t.Fatal(err)
		}
		for _, suite := range fixtures.Suites {
			for _, sample := range suite.Cases {
				t.Run(name+"/"+suite.Name+"/"+sample.Name, func(t *testing.T) {
					err := shared.ValidateAnswers(suite.Fields, suite.Compiled, sample.Answers)
					if (err == nil) != sample.Valid {
						t.Fatalf("consumer parity: valid=%v error=%v", sample.Valid, err)
					}
				})
			}
		}
	}
}

func TestIntakeRejectsPreviewAssets(t *testing.T) {
	for _, kind := range []string{"signature", "file_attachment"} {
		field := shared.Field{ID: randomID(), Type: kind}
		if err := validateIntake(publicSnapshot{Fields: []shared.Field{field}}, map[string]any{field.ID: map[string]any{"preview": true}}); err == nil {
			t.Fatal("preview asset accepted")
		}
	}
}

func TestDeadlineAndQuotaBoundaries(t *testing.T) {
	now := time.Now().UTC()
	future := now.Add(time.Second)
	quota := int64(1)
	gate := intakeGate{Status: "PUBLISHED", Settings: intakeSettings{Mode: "PUBLIC", Quota: &quota}}
	if gate.available(now) != nil {
		t.Fatal("open gate rejected")
	}
	gate.Count = 1
	if gate.available(now) == nil {
		t.Fatal("quota exceeded")
	}
	gate.Count = 0
	gate.Settings.Ends = &now
	if gate.available(now) == nil {
		t.Fatal("deadline equality accepted")
	}
	gate.Settings.Ends = nil
	gate.Settings.Starts = &future
	if gate.available(now) == nil {
		t.Fatal("future schedule accepted")
	}
	gate.Settings.Starts = nil
	for _, mode := range []string{"TOKEN", "SSO"} {
		gate.Settings.Mode = mode
		if gate.available(now) == nil {
			t.Fatal("nonpublic gate accepted")
		}
	}
}

// Kemampuan hasil tidak dapat dipakai kembali sebagai tiket pengiriman.
func TestCapabilityPurposeIsolation(t *testing.T) {
	key := []byte(strings.Repeat("k", 64))
	token, err := sealCapability(key, "td.results.v1", resultCapability{Form: "fixture"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := openTicket(key, token); err == nil {
		t.Fatal("result capability accepted as intake ticket")
	}
	var result resultCapability
	if err := openCapability(key, "td.results.v1", token, &result); err != nil || result.Form != "fixture" {
		t.Fatal("result capability roundtrip")
	}
}
