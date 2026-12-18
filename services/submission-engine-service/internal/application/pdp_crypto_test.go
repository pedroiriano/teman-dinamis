package application

import (
	"crypto/rand"
	"strings"
	"testing"

	shared "teman-dinamis/contracts/form"
)

func TestFieldEnvelopeEncryptionAndAADIsolation(t *testing.T) {
	dek := make([]byte, 32)
	_, _ = rand.Read(dek)
	entity := "11111111-1111-4111-8111-111111111111"
	unit := "22222222-2222-4222-8222-222222222222"
	form := "33333333-3333-4333-8333-333333333333"
	subA := "44444444-4444-4444-8444-444444444444"
	subB := "55555555-5555-4555-8555-555555555555"
	fieldA := "66666666-6666-4666-8666-666666666666"
	fieldB := "77777777-7777-4777-8777-777777777777"
	nik := "3276010101900001"

	aadA := FieldAAD(entity, unit, form, 1, subA, fieldA, shared.PDPClassGeneral)
	sealed, err := SealFieldValue(dek, "dek-test", aadA, shared.PDPClassGeneral, "PDP_NIK", nik)
	if err != nil {
		t.Fatalf("seal field failed: %v", err)
	}
	if sealed["masked_preview"] != "3276********0001" {
		t.Fatalf("unexpected masked preview: %v", sealed["masked_preview"])
	}
	if strings.Contains(sealed["ct"].(string), nik) {
		t.Fatal("ciphertext must not contain plaintext")
	}

	plain, err := OpenFieldValue(dek, aadA, sealed)
	if err != nil || plain != nik {
		t.Fatalf("open field mismatch: plain=%v err=%v", plain, err)
	}
	// Pindah ke submission lain wajib gagal.
	aadOtherSub := FieldAAD(entity, unit, form, 1, subB, fieldA, shared.PDPClassGeneral)
	if _, err := OpenFieldValue(dek, aadOtherSub, sealed); err == nil {
		t.Fatal("expected AAD mismatch across submissions")
	}
	// Pindah ke field lain wajib gagal.
	aadOtherField := FieldAAD(entity, unit, form, 1, subA, fieldB, shared.PDPClassGeneral)
	if _, err := OpenFieldValue(dek, aadOtherField, sealed); err == nil {
		t.Fatal("expected AAD mismatch across fields")
	}
}

func TestRuntimeDLPAndMasking(t *testing.T) {
	if pat, hit := DetectRuntimeDLP("Catatan peserta NIK 3276010101900001 Depok"); !hit || pat != "PDP_NIK" {
		t.Fatalf("expected runtime DLP to detect NIK, got hit=%v pat=%s", hit, pat)
	}
	if pat, hit := DetectRuntimeDLP("Pegawai NIP 199001012020011001 aktif"); !hit || pat != "PDP_NIP" {
		t.Fatalf("expected runtime DLP to detect NIP, got hit=%v pat=%s", hit, pat)
	}
	if _, hit := DetectRuntimeDLP("Pelayanan di kecamatan sangat cepat dan ramah"); hit {
		t.Fatal("normal feedback text must not trigger runtime DLP")
	}
	if got := MaskPDPValue("PDP_EMAIL", shared.PDPClassGeneral, "siti@example.invalid"); got != "s***@example.invalid" {
		t.Fatalf("unexpected email mask: %s", got)
	}
	if got := MaskPDPValue("PDP_HEALTH", shared.PDPClassSpecific, "Asma ringan"); got != "[TERENKRIPSI · PDP SPESIFIK]" {
		t.Fatalf("unexpected specific mask: %s", got)
	}
	if got := MaskPDPValue("PDP_GEO_EXACT", shared.PDPClassGeneral, map[string]any{"lat": -6.402484, "lng": 106.794241}); !strings.HasPrefix(got, "-6.40, 106.79") {
		t.Fatalf("unexpected gps mask: %s", got)
	}
}


func TestP3DEKEpochRotationAndKEKRewrap(t *testing.T) {
	kek1, err := NewPDPCipherFromHex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")
	if err != nil {
		t.Fatal(err)
	}
	kek2, err := NewPDPCipherFromHex("ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100")
	if err != nil {
		t.Fatal(err)
	}

	entityID := "11111111-1111-4111-8111-111111111111"
	unitID := "22222222-2222-4222-8222-222222222222"
	formID := "33333333-3333-4333-8333-333333333333"
	fieldID := "44444444-4444-4444-8444-444444444444"

	// Epoch 1 DEK & BlindKey dibungkus dengan KEK-1.
	dek1 := make([]byte, 32)
	dek2 := make([]byte, 32)
	blindKey := make([]byte, 32)
	for i := range dek1 {
		dek1[i] = byte(i + 1)
		dek2[i] = byte(255 - i)
		blindKey[i] = byte(i * 3)
	}
	keyID1 := "dek-e1-202611-aaa"
	keyID2 := "dek-e2-202611-bbb"

	wDEK1, err := kek1.wrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID1, dek1)
	if err != nil {
		t.Fatal(err)
	}
	wBlind1, err := kek1.wrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID1, blindKey)
	if err != nil {
		t.Fatal(err)
	}
	wDEK2, err := kek1.wrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID2, dek2)
	if err != nil {
		t.Fatal(err)
	}
	wBlind2, err := kek1.wrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID2, blindKey)
	if err != nil {
		t.Fatal(err)
	}

	// Respons 1 dienkripsi DEK-1, Respons 2 dienkripsi DEK-2 (rotasi epoch DEK).
	aad1 := FieldAAD(entityID, unitID, formID, 1, "sub-1", fieldID, "PII_GENERAL")
	aad2 := FieldAAD(entityID, unitID, formID, 1, "sub-2", fieldID, "PII_GENERAL")
	sealed1, err := SealFieldValue(dek1, keyID1, aad1, "PII_GENERAL", "PDP_NIK", "3276010101900001")
	if err != nil {
		t.Fatal(err)
	}
	sealed2, err := SealFieldValue(dek2, keyID2, aad2, "PII_GENERAL", "PDP_NIK", "3276010101900002")
	if err != nil {
		t.Fatal(err)
	}

	// Rotasi KEK-1 -> KEK-2 membungkus ulang DEK-1 dan DEK-2 tanpa menyentuh baris respons.
	rwDEK1, rwBlind1, err := RewrapFormKeyMaterial(kek1, kek2, entityID, formID, keyID1, wDEK1, wBlind1)
	if err != nil {
		t.Fatalf("rewrap epoch 1 failed: %v", err)
	}
	rwDEK2, rwBlind2, err := RewrapFormKeyMaterial(kek1, kek2, entityID, formID, keyID2, wDEK2, wBlind2)
	if err != nil {
		t.Fatalf("rewrap epoch 2 failed: %v", err)
	}

	// KEK-1 lama tidak boleh bisa membuka material yang sudah di-rewrap ke KEK-2.
	if _, err := kek1.unwrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID1, rwDEK1); err == nil {
		t.Fatal("old KEK must fail to unwrap rewrapped DEK")
	}

	// KEK-2 baru harus mampu membuka kedua epoch DEK & BlindKey dan mendekripsi kedua respons historis.
	uDEK1, err := kek2.unwrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID1, rwDEK1)
	if err != nil {
		t.Fatal(err)
	}
	uDEK2, err := kek2.unwrapKey("form-dek|"+entityID+"|"+formID+"|"+keyID2, rwDEK2)
	if err != nil {
		t.Fatal(err)
	}
	uBlind1, err := kek2.unwrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID1, rwBlind1)
	if err != nil {
		t.Fatal(err)
	}
	uBlind2, err := kek2.unwrapKey("form-blind|"+entityID+"|"+formID+"|"+keyID2, rwBlind2)
	if err != nil {
		t.Fatal(err)
	}

	// Blind index tetap konsisten melintasi rotasi epoch & KEK.
	if BlindIndexHash(uBlind1, formID, fieldID, "3276010101900001") != BlindIndexHash(uBlind2, formID, fieldID, "3276010101900001") {
		t.Fatal("blind index drifted across key rotation")
	}

	plain1, err := OpenFieldValue(uDEK1, aad1, sealed1)
	if err != nil || plain1 != "3276010101900001" {
		t.Fatalf("epoch 1 decrypt after KEK rotation failed: %v %v", plain1, err)
	}
	plain2, err := OpenFieldValue(uDEK2, aad2, sealed2)
	if err != nil || plain2 != "3276010101900002" {
		t.Fatalf("epoch 2 decrypt after KEK rotation failed: %v %v", plain2, err)
	}
}
