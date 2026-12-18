package iam

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func TestValidatePatternPayload(t *testing.T) {
	valid := patternPayload{
		Code:        "wilayah",
		Name:        "Wilayah Pemerintahan",
		Description: "Pola Kecamatan sampai RT",
		Levels: []orgLevelDTO{
			{Code: "kecamatan", Name: "Kecamatan", AttributeSchema: []attrSchemaItem{{Key: "kode_wilayah", Label: "Kode Wilayah", Type: "text", Required: true}}},
			{Code: "kelurahan", Name: "Kelurahan"},
			{Code: "rw", Name: "RW"},
			{Code: "rt", Name: "RT"},
		},
	}
	if err := validatePatternPayload(&valid, true); err != nil {
		t.Fatalf("pola wilayah sah ditolak: %v", err)
	}
	if valid.Levels[3].Depth != 4 {
		t.Fatalf("depth level ke-4 harus 4, dapat %d", valid.Levels[3].Depth)
	}

	dup := valid
	dup.Levels = []orgLevelDTO{
		{Code: "bidang", Name: "Bidang A"},
		{Code: "bidang", Name: "Bidang B"},
	}
	if err := validatePatternPayload(&dup, true); err == nil {
		t.Fatal("kode level duplikat seharusnya ditolak")
	}

	badAttr := valid
	badAttr.Levels = []orgLevelDTO{
		{Code: "dinas", Name: "Dinas", AttributeSchema: []attrSchemaItem{{Key: "BAD KEY!", Label: "Buruk", Type: "text"}}},
	}
	if err := validatePatternPayload(&badAttr, true); err == nil {
		t.Fatal("kunci atribut invalid seharusnya ditolak")
	}
}

func TestValidateStructurePayload(t *testing.T) {
	valid := structurePayload{
		Name:       "Bidang Informatika",
		Code:       "DISKOMINFO-IKP",
		Attributes: map[string]string{"pimpinan": "Kepala Bidang Sintetis", "kosong": "   "},
	}
	if err := validateStructurePayload(&valid); err != nil {
		t.Fatalf("struktur sah ditolak: %v", err)
	}
	if _, exists := valid.Attributes["kosong"]; exists {
		t.Fatal("atribut bernilai kosong seharusnya dibersihkan")
	}

	unpaired := structurePayload{Name: "Unit A", PatternID: "01950000-0000-7000-8000-000000000001"}
	if err := validateStructurePayload(&unpaired); err == nil {
		t.Fatal("pattern_id tanpa level_id seharusnya ditolak")
	}
}

func TestNormalizeAndValidateRole(t *testing.T) {
	custom := rolePayload{
		Code:        "operator_pdp",
		Name:        "Operator PDP Unit",
		ScopeType:   "UNIT",
		Permissions: []string{"form:create", "pdp:collect:general", "form:create"},
	}
	if err := normalizeAndValidateRole(&custom, true); err != nil {
		t.Fatalf("peran kustom sah ditolak: %v", err)
	}
	if custom.Code != "ROLE_OPERATOR_PDP" {
		t.Fatalf("kode peran seharusnya dinormalisasi ke ROLE_OPERATOR_PDP, dapat %s", custom.Code)
	}
	if len(custom.Permissions) != 2 {
		t.Fatalf("izin duplikat seharusnya digabung, dapat %v", custom.Permissions)
	}

	sysCollision := rolePayload{
		Code:        "ROLE_SUPER_ADMIN",
		Name:        "Duplikat Admin",
		ScopeType:   "ENTITY",
		Permissions: []string{"form:create"},
	}
	if err := normalizeAndValidateRole(&sysCollision, true); err == nil {
		t.Fatal("duplikasi kode peran sistem seharusnya ditolak")
	}

	unitWithEntityPerm := rolePayload{
		Code:        "ROLE_UNIT_ESCALATE",
		Name:        "Eskalasi Unit",
		ScopeType:   "UNIT",
		Permissions: []string{"account:entity:manage"},
	}
	if err := normalizeAndValidateRole(&unitWithEntityPerm, true); err == nil {
		t.Fatal("izin entity-only pada peran UNIT seharusnya ditolak")
	}
}

func TestAllowedPermissionsWithCustom(t *testing.T) {
	perms := allowedPermissionsWithCustom(
		[]string{"ROLE_CUSTOM_PDP"},
		map[string][]string{"ROLE_CUSTOM_PDP": {"form:create", "pdp:collect:general", "izin:tidak:dikenal"}},
	)
	if !slices.Contains(perms, "form:create") || !slices.Contains(perms, "pdp:collect:general") {
		t.Fatalf("izin peran kustom tidak terbaca: %v", perms)
	}
	if slices.Contains(perms, "izin:tidak:dikenal") {
		t.Fatalf("izin tidak dikenal tidak boleh masuk: %v", perms)
	}
}

func TestCSRFGuardOnMutatingMethods(t *testing.T) {
	h, err := NewHandler(nil, Credentials{}, "http://127.0.0.1:18080", strings.Repeat("k", 32))
	if err != nil {
		t.Fatalf("NewHandler gagal: %v", err)
	}
	for _, method := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
		req := httptest.NewRequest(method, "/entities/01950000-0000-7000-8000-000000000001/rbac/patterns", nil)
		req.Header.Set("Origin", "https://evil.example.invalid")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("metode %s dengan origin asing harus 403, dapat %d", method, rec.Code)
		}
	}
}

func TestGenerateTOTPSecretFormat(t *testing.T) {
	secret, err := generateTOTPSecret()
	if err != nil {
		t.Fatalf("generateTOTPSecret gagal: %v", err)
	}
	if len(secret) != 32 {
		t.Fatalf("seed base32 20-byte harus 32 karakter, dapat %d", len(secret))
	}
	uri := totpOTPAuthURI("uji@example.invalid", secret)
	if !strings.HasPrefix(uri, "otpauth://totp/") || !strings.Contains(uri, "secret="+secret) {
		t.Fatalf("format otpauth URI tidak valid: %s", uri)
	}
}

func TestMaskEmployeeIDAndPhone(t *testing.T) {
	if got := maskEmployeeID("199001012020011001"); got != "1990**********1001" {
		t.Fatalf("masking NIP salah: dapat %q", got)
	}
	if got := maskPhone("081234567890"); got != "0812****7890" {
		t.Fatalf("masking telepon salah: dapat %q", got)
	}
	if got := maskEmployeeID("12345"); got != "****" {
		t.Fatalf("masking ID pendek salah: dapat %q", got)
	}
}
