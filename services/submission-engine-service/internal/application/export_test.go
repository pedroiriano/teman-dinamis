package application

import "testing"

func TestCSVFormulaAndIdentifiers(t *testing.T) {
	for _, text := range []string{"=SUM(A1)", " +cmd", "@x", "-2+3", "\tformula"} {
		if safeCSV(text) == text {
			t.Fatal("unsafe formula", text)
		}
	}
	if safeCSV("0012345678901234") != "0012345678901234" {
		t.Fatal("leading zeros lost")
	}
}
