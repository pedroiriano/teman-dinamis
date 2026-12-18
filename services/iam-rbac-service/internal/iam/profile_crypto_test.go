package iam

import (
	"strings"
	"testing"
)

func TestProfileCipherRoundTripAndAADIsolation(t *testing.T) {
	hexKey := strings.Repeat("ab", 32)
	pc, err := NewProfileCipherFromHex(hexKey)
	if err != nil {
		t.Fatalf("init profile cipher: %v", err)
	}
	accA := "11111111-1111-4111-8111-111111111111"
	accB := "22222222-2222-4222-8222-222222222222"
	nip := "199001012020011001"

	enc, err := pc.Seal(accA, "employee_id", nip)
	if err != nil {
		t.Fatalf("seal failed: %v", err)
	}
	if strings.Contains(enc, nip) || !strings.HasPrefix(enc, "v1:") {
		t.Fatalf("ciphertext must not contain plaintext: %q", enc)
	}
	plain, err := pc.Open(accA, "employee_id", enc)
	if err != nil || plain != nip {
		t.Fatalf("open mismatch: plain=%q err=%v", plain, err)
	}
	// Pemindahan ciphertext antar-akun wajib gagal AAD.
	if _, err := pc.Open(accB, "employee_id", enc); err == nil {
		t.Fatal("expected AAD mismatch when decrypting under another account_id")
	}
	// Pemindahan ciphertext antar-kolom wajib gagal AAD.
	if _, err := pc.Open(accA, "phone", enc); err == nil {
		t.Fatal("expected AAD mismatch when decrypting under another column")
	}
	// Blind index deterministik namun berbeda antar-kolom.
	h1 := pc.BlindHash("employee_id", nip)
	h2 := pc.BlindHash("employee_id", " "+nip+" ")
	h3 := pc.BlindHash("phone", nip)
	if h1 == "" || h1 != h2 || h1 == h3 {
		t.Fatalf("unexpected blind index hashes: h1=%q h2=%q h3=%q", h1, h2, h3)
	}
}


func TestProfileCipherKeyRotation(t *testing.T) {
	c1, err := NewProfileCipherFromHex("00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff")
	if err != nil {
		t.Fatal(err)
	}
	c2, err := NewProfileCipherFromHex("ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100")
	if err != nil {
		t.Fatal(err)
	}
	accID := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	enc1, err := c1.Seal(accID, "employee_id", "199001012015031001")
	if err != nil {
		t.Fatal(err)
	}
	enc2, hash2, err := RewrapProfileField(c1, c2, accID, "employee_id", enc1)
	if err != nil {
		t.Fatalf("RewrapProfileField failed: %v", err)
	}
	if _, err := c1.Open(accID, "employee_id", enc2); err == nil {
		t.Fatal("old key must not decrypt rotated profile ciphertext")
	}
	plain, err := c2.Open(accID, "employee_id", enc2)
	if err != nil || plain != "199001012015031001" {
		t.Fatalf("rotated decrypt mismatch: %q %v", plain, err)
	}
	if hash2 != c2.BlindHash("employee_id", "199001012015031001") {
		t.Fatal("rotated blind hash mismatch")
	}
}
