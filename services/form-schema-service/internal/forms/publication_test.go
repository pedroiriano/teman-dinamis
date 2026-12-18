package forms

import (
	"strings"
	"testing"
	"time"
)

func TestPublicationSettings(t *testing.T) {
	valid := PublicationSettings{AccessMode: "PUBLIC", Timezone: "Asia/Jakarta"}
	if err := valid.validate(); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*PublicationSettings){
		func(s *PublicationSettings) { s.AccessMode = "OTHER" },
		func(s *PublicationSettings) { s.AccessMode = "TOKEN"; s.Indexable = true },
		func(s *PublicationSettings) { s.Timezone = "Invalid/Zone" },
		func(s *PublicationSettings) { s.Quota = ptr(int64(0)) },
		func(s *PublicationSettings) { s.Quota = ptr(int64(1000000001)) },
		func(s *PublicationSettings) { n := time.Now(); s.StartsAt = &n; s.EndsAt = &n },
	} {
		candidate := valid
		change(&candidate)
		if err := candidate.validate(); err == nil {
			t.Fatal("invalid settings accepted")
		}
	}
}

func TestPublicationTransitions(t *testing.T) {
	now := time.Now()
	workflow := Workflow{
		ReviewRequired: true, ReviewState: "IN_REVIEW",
		DesiredStatus: "DRAFT", EffectiveStatus: "DRAFT",
	}
	if err := checkTransition("publish", workflow, now); err != nil {
		t.Fatal("historical review cannot prevent publication", err)
	}
	workflow.Pending = true
	workflow.DesiredStatus = "PUBLISHED"
	if err := checkTransition("publish", workflow, now); err == nil {
		t.Fatal("pending owner command cannot be replaced by publish")
	}
	if err := checkTransition("close", workflow, now); err != nil {
		t.Fatal("close must supersede pending publication", err)
	}
	workflow.OwnerConfirmationRequired = true
	workflow.DesiredStatus = "ARCHIVED"
	if err := checkTransition("publish", workflow, now); err != nil {
		t.Fatal("owner may replace held legacy archive", err)
	}
	workflow.EffectiveStatus = "CLOSED"
	if err := checkTransition("reopen", workflow, now); err == nil {
		t.Fatal("reopen requires a previously effective version")
	}
	workflow.EffectiveVersion = ptr(1)
	if err := checkTransition("reopen", workflow, now); err != nil {
		t.Fatal("owner may reopen the acknowledged version", err)
	}
	workflow.EffectiveStatus = "ARCHIVED"
	if err := checkTransition("publish", workflow, now); err == nil {
		t.Fatal("effective archive is terminal")
	}
}

func TestACKIdentityAndSignature(t *testing.T) {
	key := []byte(strings.Repeat("k", 32))
	command := Command{Protocol: "td.activation.v1", ID: newID(), FormID: newID(), EntityID: newID(), UnitID: newID(),
		Sequence: 5, Version: 2, VersionHash: strings.Repeat("a", 64), Status: "CLOSED"}
	ack := Acknowledgement{Protocol: command.Protocol, CommandID: command.ID, FormID: command.FormID, EntityID: command.EntityID,
		UnitID: command.UnitID, Sequence: command.Sequence, Version: command.Version, VersionHash: command.VersionHash, Status: command.Status, Result: "APPLIED"}
	ack.Signature = ackSignature(ack, key)
	if err := validateAck(command, ack, key); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*Acknowledgement){
		func(a *Acknowledgement) { a.CommandID = newID() }, func(a *Acknowledgement) { a.FormID = newID() },
		func(a *Acknowledgement) { a.EntityID = newID() }, func(a *Acknowledgement) { a.UnitID = newID() },
		func(a *Acknowledgement) { a.Sequence-- }, func(a *Acknowledgement) { a.Version-- },
		func(a *Acknowledgement) { a.VersionHash = "bad" }, func(a *Acknowledgement) { a.Status = "PUBLISHED" },
		func(a *Acknowledgement) { a.Protocol = "other" }, func(a *Acknowledgement) { a.Result = "REJECTED" },
	} {
		candidate := ack
		change(&candidate)
		candidate.Signature = ackSignature(candidate, key)
		if err := validateAck(command, candidate, key); err == nil {
			t.Fatal("mismatched ACK accepted")
		}
	}
	ack.Signature = strings.Repeat("0", 64)
	if err := validateAck(command, ack, key); err == nil {
		t.Fatal("forged ACK accepted")
	}
}

func TestVersionComparisonUsesStableIDs(t *testing.T) {
	id, option := newID(), newID()
	a := VersionSnapshot{Title: "A", Metadata: Metadata{Description: "Lama"}, Fields: []Field{
		{ID: id, Type: "radio_group", Label: "Lama", Options: []Option{{ID: option, Label: "A"}}},
	}}
	b := a
	b.Title = "B"
	b.Metadata.Description = "Baru"
	b.Fields = []Field{{ID: id, Type: "radio_group", Label: "Baru", Options: []Option{{ID: option, Label: "B"}}}}
	paths := map[string]bool{}
	for _, d := range compareVersions(a, b) {
		paths[d.Path] = true
	}
	for _, expected := range []string{"title", "metadata.description", "fields[" + id + "].label", "fields[" + id + "].options[" + option + "].label"} {
		if !paths[expected] {
			t.Fatal("missing diff", expected)
		}
	}
	if len(compareVersions(a, a)) != 0 {
		t.Fatal("false diff")
	}
}
