package form

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// OutOfScopeBlockTypes adalah 4 blok Clappia yang secara eksplisit ditolak
// pada ADR-0006 §2.4 dan Fase P3.1 karena risiko privasi UU PDP, keterbatasan
// browser, kepatuhan finansial, atau isolasi database.
var OutOfScopeBlockTypes = []string{
	"nfc_reader",
	"live_tracking",
	"payment_gateway",
	"database_query",
	"get_data_from_database",
}

// ValidateNotOutOfScope menolak secara eksplisit 4 blok yang berada di luar cakupan Teman Dinamis v3/ADR-0006.
func ValidateNotOutOfScope(fieldType string) error {
	norm := strings.ToLower(strings.TrimSpace(fieldType))
	if slices.Contains(OutOfScopeBlockTypes, norm) {
		return fmt.Errorf("BLOCK_OUT_OF_SCOPE: tipe %q tidak didukung sesuai ADR-0006 §2.4.", fieldType)
	}
	return nil
}

// Pola keamanan subset Markdown aman (RE2-safe): menolak seluruh tag HTML mentah,
// skema skrip (javascript:/vbscript:/data:), dan event handler inline (on*=).
var (
	rawHTMLTagRe   = regexp.MustCompile(`<\s*/?\s*[a-zA-Z!][a-zA-Z0-9:-]*[^>]*>`)
	htmlCommentRe  = regexp.MustCompile(`<!--`)
	scriptSchemeRe = regexp.MustCompile(`(?i)\b(javascript|vbscript|data)\s*:`)
	inlineEventRe  = regexp.MustCompile(`(?i)\bon[a-z]{2,20}\s*=`)
	mdLinkRe       = regexp.MustCompile(`!?\[[^\]]*\]\(([^)]+)\)`)
)

// ValidateRichText memvalidasi bahwa nilai rich_text hanya memakai subset Markdown aman
// tanpa HTML/JavaScript bebas dan hanya mengizinkan tautan HTTPS yang valid.
func ValidateRichText(value string) error {
	if strings.ContainsRune(value, 0) {
		return errors.New("teks terformat mengandung karakter null")
	}
	if rawHTMLTagRe.MatchString(value) || htmlCommentRe.MatchString(value) {
		return errors.New("HTML mentah tidak diizinkan pada teks terformat; gunakan sintaks Markdown aman")
	}
	if scriptSchemeRe.MatchString(value) || inlineEventRe.MatchString(value) {
		return errors.New("skrip atau atribut event berbahaya tidak diizinkan pada teks terformat")
	}
	for _, match := range mdLinkRe.FindAllStringSubmatch(value, -1) {
		if len(match) < 2 {
			continue
		}
		rawTarget := strings.TrimSpace(match[1])
		// Potong judul opsional Markdown: [label](https://contoh.id "judul")
		if idx := strings.IndexAny(rawTarget, " \t"); idx > 0 {
			rawTarget = rawTarget[:idx]
		}
		rawTarget = strings.Trim(rawTarget, "<>")
		u, err := url.Parse(rawTarget)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
			return errors.New("tautan pada teks terformat wajib memakai URL HTTPS yang valid")
		}
	}
	return nil
}
