package main

import (
	"crypto/sha256"
	"os"
	"path/filepath"
	"testing"

	"teman-dinamis/contracts/transport"
)

func TestSetupPreservesServiceIdentities(t *testing.T) {
	directory := filepath.Join(t.TempDir(), "identities")
	if err := setup(directory); err != nil {
		t.Fatal(err)
	}
	paths := []string{"ca.key", "ca.crt", transport.Form + ".key", transport.Form + ".crt",
		transport.Submission + ".key", transport.Submission + ".crt", transport.Notification + ".key", transport.Notification + ".crt"}
	hashes := map[string][32]byte{}
	for _, path := range paths {
		raw, err := os.ReadFile(filepath.Join(directory, path))
		if err != nil {
			t.Fatal(err)
		}
		hashes[path] = sha256.Sum256(raw)
	}
	if err := setup(directory); err != nil {
		t.Fatal(err)
	}
	for _, path := range paths {
		raw, err := os.ReadFile(filepath.Join(directory, path))
		if err != nil || sha256.Sum256(raw) != hashes[path] {
			t.Fatal("setup changed an existing identity")
		}
	}
	if _, err := transport.TLS(directory, transport.Form, transport.Submission, true); err != nil {
		t.Fatal(err)
	}
	// Simulate an upgrade from a host with only the original identities.
	for _, path := range paths[len(paths)-2:] {
		if err := os.Remove(filepath.Join(directory, path)); err != nil {
			t.Fatal(err)
		}
	}
	if err := setup(directory); err != nil {
		t.Fatal(err)
	}
	for _, path := range paths[:len(paths)-2] {
		raw, err := os.ReadFile(filepath.Join(directory, path))
		if err != nil || sha256.Sum256(raw) != hashes[path] {
			t.Fatal("upgrade changed an existing identity")
		}
	}
	if err := os.Remove(filepath.Join(directory, transport.Form+".crt")); err != nil {
		t.Fatal(err)
	}
	if err := setup(directory); err == nil {
		t.Fatal("partial identity set must require recovery")
	}
}
