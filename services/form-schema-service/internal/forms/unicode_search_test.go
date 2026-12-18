package forms

import "testing"

func TestFoldUnicodeSearchKeyParity(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{name: "ascii upper I", in: "I", want: "i"},
		{name: "ascii lower i", in: "i", want: "i"},
		{name: "turkish dotted capital I U+0130", in: "\u0130", want: "i"},
		{name: "latin i with combining dot above U+0307", in: "i\u0307", want: "i"},
		{name: "mixed istanbul word", in: "\u0130stanbul", want: "istanbul"},
		{name: "accented e preserved", in: "Evaluasi \u00e9tude", want: "evaluasi \u00e9tude"},
		{name: "sharp s preserved", in: "Ma\u00df", want: "ma\u00df"},
	}
	for _, tc := range cases {
		if got := foldUnicodeSearchKey(tc.in); got != tc.want {
			t.Errorf("%s: foldUnicodeSearchKey(%q) = %q, want %q", tc.name, tc.in, got, tc.want)
		}
	}
}
