package domain

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	pb "teman-dinamis/contracts/gen/activation/v1"
)

func fixtureCommand(t *testing.T, fields []Field, compiled json.RawMessage) *pb.ActivationCommand {
	t.Helper()
	projection, err := json.Marshal(Projection{Title: "Sintetis", Fields: fields, Compiled: compiled, Mode: "FORM"})
	if err != nil {
		t.Fatal(err)
	}
	return &pb.ActivationCommand{Protocol: "td.activation.v1", CommandId: "10000000-0000-4000-8000-000000000001",
		FormId: "10000000-0000-4000-8000-000000000002", EntityId: "10000000-0000-4000-8000-000000000003",
		CorrelationId: "10000000-0000-4000-8000-000000000004", Sequence: 1, Version: 1,
		VersionHash: "0000000000000000000000000000000000000000000000000000000000000000",
		Status:      "PUBLISHED", ProjectionJson: projection, SettingsJson: []byte(`{"access_mode":"PUBLIC","indexable":false,"timezone":"Asia/Jakarta"}`)}
}

func TestPortableActivationProfiles(t *testing.T) {
	directory := os.Getenv("SCHEMA_FIXTURE_DIR")
	if directory == "" {
		directory = "../../../form-schema-service/internal/schema/testdata"
	}
	for _, name := range []string{"f22.json", "r32.json"} {
		raw, err := os.ReadFile(filepath.Join(directory, name))
		if err != nil {
			t.Fatal(err)
		}
		var fixture struct {
			Suites []struct {
				Name     string          `json:"name"`
				Fields   []Field         `json:"fields"`
				Compiled json.RawMessage `json:"compiled_schema"`
			} `json:"suites"`
		}
		if err = json.Unmarshal(raw, &fixture); err != nil {
			t.Fatal(err)
		}
		for _, suite := range fixture.Suites {
			t.Run(name+"/"+suite.Name, func(t *testing.T) {
				if _, err := Validate(fixtureCommand(t, suite.Fields, suite.Compiled)); err != nil {
					t.Fatal(err)
				}
			})
		}
	}
}

func TestActivationRejectsUnsupportedAndExternalSchemas(t *testing.T) {
	field := Field{ID: "10000000-0000-4000-8000-000000000010", Type: "text_short", Label: "Sintetis"}
	for _, schema := range []string{
		`{"type":"object","x-domain-validation":"unknown","properties":{}}`,
		`{"type":"object","x-domain-validation":"teman-dinamis/1","properties":{"10000000-0000-4000-8000-000000000010":{"$ref":"http://127.0.0.1/private"}}}`,
	} {
		if _, err := Validate(fixtureCommand(t, []Field{field}, json.RawMessage(schema))); err == nil {
			t.Fatal("unsafe schema accepted")
		}
	}
}
