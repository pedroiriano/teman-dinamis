package iam

import (
	"slices"
	"testing"
	"time"
)

func TestTOTP(t *testing.T) {
	key := []byte("12345678901234567890")
	now := time.Unix(59, 0)
	step, ok := totpStep(key, "287082", now)
	if !ok || step != 1 {
		t.Fatal("RFC 6238 SHA-1 vector should be accepted")
	}
	if _, ok := totpStep(key, "287082", now.Add(60*time.Second)); ok {
		t.Fatal("expired code should be rejected")
	}
}

func TestRolePermissions(t *testing.T) {
	if !slices.Contains(allowedPermissions([]string{owner}), "form:publish:approve") {
		t.Fatal("owner approval not granted")
	}
	verifierPermissions := allowedPermissions([]string{verifier})
	if slices.Contains(verifierPermissions, "form:publish:approve") ||
		!slices.Contains(verifierPermissions, "submission:data:verify") {
		t.Fatal("incorrect verifier permissions")
	}
	if len(allowedPermissions([]string{respondent, "UNKNOWN"})) != 0 {
		t.Fatal("managed actions must default to deny")
	}
	if slices.Contains(allowedPermissions([]string{creator}), "form:schema:update") {
		t.Fatal("creator edit requires ownership or an object grant")
	}
}

func TestFormCreationCapability(t *testing.T) {
	for _, role := range roles {
		if got := slices.Contains(allowedPermissions([]string{role}), formCreate); got != (role != respondent) {
			t.Fatalf("unexpected form:create decision for %s: %t", role, got)
		}
	}
	if !knownAction(formCreate) || knownAction("form:publish:own") {
		t.Fatal("IAM must recognize workspace creation, leaving publication to the object owner")
	}
}
