package form

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"
)

const (
	PDPClassNone     = "NONE"
	PDPClassGeneral  = "PII_GENERAL"
	PDPClassSpecific = "PII_SPECIFIC"
)

var validPDPLegalBases = []string{
	"CONSENT",
	"PUBLIC_SERVICE_TASK",
	"LEGAL_OBLIGATION",
	"VITAL_INTEREST",
}

// PDPDeclaration menyimpan metadata kepatuhan UU PDP yang wajib diisi pemilik
// sebelum menerbitkan formulir yang memuat field berklasifikasi Data Pribadi.
type PDPDeclaration struct {
	Purpose        string `json:"purpose"`
	LegalBasis     string `json:"legal_basis"`
	RetentionDays  int    `json:"retention_days"`
	ControllerUnit string `json:"controller_unit_label,omitempty"`
	PrivacyContact string `json:"privacy_contact"`
}

// PDPOverride menyimpan pengecualian false-positive beralasan tertulis untuk field
// yang hanya terpicu oleh kata kunci teks (bukan format nik16/nip18 atau signature).
type PDPOverride struct {
	FieldID        string `json:"field_id"`
	Classification string `json:"classification"`
	Reason         string `json:"reason"`
}

// PDPFinding merekam hasil deteksi pola PDP untuk satu pertanyaan.
type PDPFinding struct {
	FieldID        string `json:"field_id"`
	FieldLabel     string `json:"field_label"`
	PatternCode    string `json:"pattern_code"`
	CategoryLabel  string `json:"category_label"`
	Classification string `json:"classification"`
	EffectiveClass string `json:"effective_class"`
	Trigger        string `json:"trigger"`
	Overridable    bool   `json:"overridable"`
	Overridden     bool   `json:"overridden,omitempty"`
	OverrideReason string `json:"override_reason,omitempty"`
}

// PDPNotice adalah proyeksi publik non-rahasia yang ditampilkan kepada responden
// pada halaman pengisian untuk memenuhi transparansi dan persetujuan eksplisit UU PDP.
type PDPNotice struct {
	HasPDPFields   bool     `json:"has_pdp_fields"`
	HighestClass   string   `json:"highest_class"`
	Categories     []string `json:"categories"`
	Purpose        string   `json:"purpose"`
	LegalBasis     string   `json:"legal_basis"`
	RetentionDays  int      `json:"retention_days"`
	ControllerUnit string   `json:"controller_unit_label,omitempty"`
	PrivacyContact string   `json:"privacy_contact"`
	NoticeHash     string   `json:"notice_hash"`
}

// PDPAssessment merangkum hasil evaluasi deteksi pola dan kelengkapan kepatuhan draf.
type PDPAssessment struct {
	HasPDPFields         bool         `json:"has_pdp_fields"`
	HighestClass         string       `json:"highest_class"`
	RequiredCapabilities []string     `json:"required_capabilities"`
	Findings             []PDPFinding `json:"findings"`
	DeclarationComplete  bool         `json:"declaration_complete"`
	MissingDeclaration   []string     `json:"missing_declaration,omitempty"`
	Notice               *PDPNotice   `json:"notice,omitempty"`
}

type pdpRule struct {
	code          string
	categoryLabel string
	class         string
	regex         *regexp.Regexp
}

// 15 pola deteksi deterministik UU No. 27 Tahun 2022 (RE2-safe, bebas ReDoS).
var pdpRules = []pdpRule{
	// Data Pribadi Spesifik (dievaluasi lebih dulu agar prioritas tertinggi menang).
	{code: "PDP_HEALTH", categoryLabel: "Data Kesehatan / Medis", class: PDPClassSpecific,
		regex: regexp.MustCompile(`(?i)\b(rekam\s+medis|diagnosis|diagnosa|riwayat\s+penyakit|golongan\s+darah|bpjs\s+kesehatan|disabilitas|kesehatan\s+mental|hasil\s+lab|vaksin|vaksinasi|medis)\b`)},
	{code: "PDP_BIOMETRIC", categoryLabel: "Data Biometrik", class: PDPClassSpecific,
		regex: regexp.MustCompile(`(?i)\b(biometrik|sidik\s+jari|pengenalan\s+wajah|selfie\s+ktp|foto\s+wajah|rekaman\s+suara|iris\s+mata)\b`)},
	{code: "PDP_GENETIC", categoryLabel: "Data Genetika", class: PDPClassSpecific,
		regex: regexp.MustCompile(`(?i)\b(genetika|profil\s+genetik|tes\s+dna|dna)\b`)},
	{code: "PDP_CRIMINAL", categoryLabel: "Catatan Kejahatan / Hukum", class: PDPClassSpecific,
		regex: regexp.MustCompile(`(?i)\b(skck|catatan\s+kejahatan|catatan\s+pidana|riwayat\s+hukum|kriminal)\b`)},
	{code: "PDP_CHILD", categoryLabel: "Data Anak", class: PDPClassSpecific,
		regex: regexp.MustCompile(`(?i)\b(data\s+anak|kartu\s+identitas\s+anak|kia|nisn|siswa\s+sd|balita|anak\s+di\s+bawah\s+umur)\b`)},
	{code: "PDP_FINANCE", categoryLabel: "Data Keuangan Pribadi", class: PDPClassSpecific,
		regex: regexp.MustCompile(`(?i)\b(no\.?\s*rekening|nomor\s+rekening|rekening\s+bank|slip\s+gaji|penghasilan\s+pribadi|gaji\s+pokok|kartu\s+kredit|utang\s+pribadi|aset\s+pribadi|pajak\s+pribadi)\b`)},

	// Data Pribadi Umum.
	{code: "PDP_NIK", categoryLabel: "NIK / KTP", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(nik|no\.?\s*ktp|nomor\s+ktp|nomor\s+induk\s+kependudukan|e-?ktp|ktp)\b`)},
	{code: "PDP_KK", categoryLabel: "Nomor Kartu Keluarga", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(no\.?\s*kk|nomor\s+kk|kartu\s+keluarga|nkk)\b`)},
	{code: "PDP_NIP", categoryLabel: "NIP / Nomor Pegawai", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(nip|nomor\s+induk\s+pegawai|nip\s+asn|nip\s+pppk|nrk)\b`)},
	{code: "PDP_NPWP", categoryLabel: "NPWP", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(npwp|nomor\s+pokok\s+wajib\s+pajak)\b`)},
	{code: "PDP_PHONE", categoryLabel: "Nomor Telepon / HP", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(no\.?\s*hp|nomor\s+hp|no\.?\s*wa|whatsapp|telepon|no\.?\s*telp|ponsel|handphone)\b`)},
	{code: "PDP_EMAIL", categoryLabel: "Alamat Email / Surel", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(email|e-mail|surel|pos-el|alamat\s+email)\b`)},
	{code: "PDP_ADDRESS_DOB", categoryLabel: "Alamat Domisili / Kelahiran", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(alamat\s+rumah|alamat\s+domisili|alamat\s+ktp|tanggal\s+lahir|tempat\s+lahir|ttl|status\s+perkawinan)\b`)},
	{code: "PDP_GEO_EXACT", categoryLabel: "Lokasi Presisi / GPS", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(koordinat\s+rumah|lokasi\s+tempat\s+tinggal|titik\s+gps|koordinat\s+gps)\b`)},
	{code: "PDP_ID_DOC", categoryLabel: "Dokumen Identitas Pribadi", class: PDPClassGeneral,
		regex: regexp.MustCompile(`(?i)\b(foto\s+ktp|scan\s+ktp|unggah\s+kk|scan\s+kk|paspor|surat\s+izin\s+mengemudi|akta\s+kelahiran)\b`)},
}

var (
	regex16Digits = regexp.MustCompile(`\{16\}`)
	regex18Digits = regexp.MustCompile(`\{18\}`)
)

func detectFieldPDP(field Field) (PDPFinding, bool) {
	// 1. Pemicu struktural eksplisit yang tidak dapat di-override ke NONE.
	if field.Type == "signature" {
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: "PDP_SIGNATURE", CategoryLabel: "Tanda Tangan Visual",
			Classification: PDPClassGeneral, EffectiveClass: PDPClassGeneral,
			Trigger: "Tipe pertanyaan tanda tangan visual", Overridable: false,
		}, true
	}
	if field.Type == "address" {
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: "PDP_ADDRESS_DOB", CategoryLabel: "Alamat Domisili Terstruktur",
			Classification: PDPClassGeneral, EffectiveClass: PDPClassGeneral,
			Trigger: "Tipe pertanyaan alamat terstruktur", Overridable: false,
		}, true
	}
	if field.Type == "gps_location" {
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: "PDP_GEO_EXACT", CategoryLabel: "Lokasi Presisi / GPS",
			Classification: PDPClassGeneral, EffectiveClass: PDPClassGeneral,
			Trigger: "Tipe pertanyaan lokasi GPS", Overridable: false,
		}, true
	}
	if field.Type == "audio" {
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: "PDP_BIOMETRIC", CategoryLabel: "Rekaman Suara / Audio",
			Classification: PDPClassSpecific, EffectiveClass: PDPClassSpecific,
			Trigger: "Tipe pertanyaan rekaman audio", Overridable: false,
		}, true
	}
	if field.Config.Format == "nik16" {
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: "PDP_NIK", CategoryLabel: "NIK / KTP",
			Classification: PDPClassGeneral, EffectiveClass: PDPClassGeneral,
			Trigger: "Format validasi eksplisit nik16", Overridable: false,
		}, true
	}
	if field.Config.Format == "nip18" {
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: "PDP_NIP", CategoryLabel: "NIP / Nomor Pegawai",
			Classification: PDPClassGeneral, EffectiveClass: PDPClassGeneral,
			Trigger: "Format validasi eksplisit nip18", Overridable: false,
		}, true
	}

	// Gabungkan metadata teks pertanyaan untuk pemindaian kata kunci.
	parts := []string{field.Label, field.Description, field.Config.Placeholder}
	for _, opt := range field.Options {
		parts = append(parts, opt.Label)
	}
	haystack := strings.Join(parts, " ")

	for _, rule := range pdpRules {
		if rule.regex.MatchString(haystack) {
			return PDPFinding{
				FieldID: field.ID, FieldLabel: field.Label,
				PatternCode: rule.code, CategoryLabel: rule.categoryLabel,
				Classification: rule.class, EffectiveClass: rule.class,
				Trigger: "Kata kunci pada judul/deskripsi/isian", Overridable: true,
			}, true
		}
	}

	// 2. Pemicu format eksplisit kontak/email atau pola regex 16/18 digit.
	if field.Config.Format == "phone_id" {
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: "PDP_PHONE", CategoryLabel: "Nomor Telepon / HP",
			Classification: PDPClassGeneral, EffectiveClass: PDPClassGeneral,
			Trigger: "Format validasi phone_id", Overridable: true,
		}, true
	}
	if field.Config.Format == "email" {
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: "PDP_EMAIL", CategoryLabel: "Alamat Email / Surel",
			Classification: PDPClassGeneral, EffectiveClass: PDPClassGeneral,
			Trigger: "Format validasi email", Overridable: true,
		}, true
	}
	if field.Config.Format == "custom" && (regex16Digits.MatchString(field.Config.Pattern) || regex18Digits.MatchString(field.Config.Pattern)) {
		code, label := "PDP_NIK", "NIK / KTP"
		if regex18Digits.MatchString(field.Config.Pattern) {
			code, label = "PDP_NIP", "NIP / Nomor Pegawai"
		}
		return PDPFinding{
			FieldID: field.ID, FieldLabel: field.Label,
			PatternCode: code, CategoryLabel: label,
			Classification: PDPClassGeneral, EffectiveClass: PDPClassGeneral,
			Trigger: "Pola regex khusus 16/18 digit", Overridable: true,
		}, true
	}
	return PDPFinding{}, false
}

// ValidatePDPMetadata memvalidasi konsistensi deklarasi PDP dan daftar override false-positive
// saat draf disimpan. Override pada format nik16/nip18 atau signature selalu ditolak.
func ValidatePDPMetadata(fields []Field, decl *PDPDeclaration, overrides []PDPOverride) error {
	if decl != nil {
		decl.Purpose = strings.TrimSpace(decl.Purpose)
		decl.LegalBasis = strings.ToUpper(strings.TrimSpace(decl.LegalBasis))
		decl.ControllerUnit = strings.TrimSpace(decl.ControllerUnit)
		decl.PrivacyContact = strings.TrimSpace(decl.PrivacyContact)
		if !textLength(decl.Purpose, 500, false) {
			return errors.New("Tujuan pengumpulan PDP maksimal 500 karakter.")
		}
		if decl.LegalBasis != "" && !slices.Contains(validPDPLegalBases, decl.LegalBasis) {
			return errors.New("Dasar pemrosesan PDP tidak dikenal.")
		}
		if decl.RetentionDays < 0 || decl.RetentionDays > 3650 {
			return errors.New("Masa retensi PDP harus antara 1 hingga 3.650 hari (atau 0 saat draf belum diisi).")
		}
		if !textLength(decl.ControllerUnit, 160, false) || !textLength(decl.PrivacyContact, 200, false) {
			return errors.New("Nama pengendali unit atau kontak privasi PDP melebihi batas panjang.")
		}
	}
	if len(overrides) > 100 {
		return errors.New("Jumlah pengecualian PDP terlalu banyak.")
	}
	byField := make(map[string]Field, len(fields))
	for _, f := range fields {
		byField[f.ID] = f
	}
	seen := make(map[string]bool)
	for i := range overrides {
		ov := &overrides[i]
		ov.FieldID = strings.TrimSpace(ov.FieldID)
		ov.Classification = strings.ToUpper(strings.TrimSpace(ov.Classification))
		ov.Reason = strings.TrimSpace(ov.Reason)
		if !validID(ov.FieldID) || seen[ov.FieldID] {
			return errors.New("ID pertanyaan pada pengecualian PDP tidak valid atau duplikat.")
		}
		seen[ov.FieldID] = true
		if ov.Classification != PDPClassNone {
			return errors.New("Klasifikasi pengecualian PDP hanya mendukung NONE.")
		}
		if utf8.RuneCountInString(ov.Reason) < 20 || !textLength(ov.Reason, 400, true) {
			return errors.New("Alasan pengecualian PDP wajib diisi minimal 20 hingga 400 karakter.")
		}
		if f, exists := byField[ov.FieldID]; exists {
			if finding, detected := detectFieldPDP(f); detected && !finding.Overridable {
				return fmt.Errorf("Pertanyaan '%s' memakai format/tipe eksplisit (%s) sehingga tidak dapat dikecualikan dari kebijakan PDP.", f.Label, finding.PatternCode)
			}
		}
	}
	return nil
}

// EvaluatePDP menilai seluruh pertanyaan terhadap 15 pola UU PDP, menerapkan override sah,
// menghitung kapabilitas IAM yang dibutuhkan, dan menyiapkan proyeksi Privacy Notice publik.
func EvaluatePDP(fields []Field, decl *PDPDeclaration, overrides []PDPOverride, controllerFallback string) PDPAssessment {
	return EvaluatePDPWithIdentity(fields, decl, overrides, controllerFallback, false, false)
}

// EvaluatePDPWithIdentity treats built-in participant identity as general PDP,
// independently of question classification and question-specific overrides.
func EvaluatePDPWithIdentity(fields []Field, decl *PDPDeclaration, overrides []PDPOverride, controllerFallback string, collectName, collectEmail bool) PDPAssessment {
	overrideMap := make(map[string]PDPOverride, len(overrides))
	for _, ov := range overrides {
		if ov.Classification == PDPClassNone && utf8.RuneCountInString(strings.TrimSpace(ov.Reason)) >= 20 {
			overrideMap[ov.FieldID] = ov
		}
	}

	result := PDPAssessment{
		HighestClass:         PDPClassNone,
		RequiredCapabilities: make([]string, 0),
		Findings:             make([]PDPFinding, 0),
	}
	needGeneral, needSpecific := false, false
	categorySet := make(map[string]struct{})
	addIdentity := func(id, label, pattern, category string) {
		result.Findings = append(result.Findings, PDPFinding{FieldID: id, FieldLabel: label,
			PatternCode: pattern, CategoryLabel: category, Classification: PDPClassGeneral,
			EffectiveClass: PDPClassGeneral, Trigger: "Pengaturan identitas peserta"})
		categorySet[category] = struct{}{}
		needGeneral = true
	}
	if collectName {
		addIdentity("participant_name", "Nama peserta", "PDP_PARTICIPANT_NAME", "Nama lengkap")
	}
	if collectEmail {
		addIdentity("participant_email", "Email peserta", "PDP_EMAIL", "Alamat Email / Surel")
	}

	for _, f := range fields {
		finding, detected := detectFieldPDP(f)
		if !detected {
			continue
		}
		if finding.Overridable {
			if ov, ok := overrideMap[f.ID]; ok {
				finding.EffectiveClass = PDPClassNone
				finding.Overridden = true
				finding.OverrideReason = strings.TrimSpace(ov.Reason)
			}
		}
		result.Findings = append(result.Findings, finding)
		if finding.EffectiveClass == PDPClassGeneral {
			needGeneral = true
			categorySet[finding.CategoryLabel] = struct{}{}
		} else if finding.EffectiveClass == PDPClassSpecific {
			needSpecific = true
			categorySet[finding.CategoryLabel] = struct{}{}
		}
	}

	if needGeneral {
		result.RequiredCapabilities = append(result.RequiredCapabilities, "pdp:collect:general")
		result.HighestClass = PDPClassGeneral
		result.HasPDPFields = true
	}
	if needSpecific {
		result.RequiredCapabilities = append(result.RequiredCapabilities, "pdp:collect:specific")
		result.HighestClass = PDPClassSpecific
		result.HasPDPFields = true
	}
	sort.Strings(result.RequiredCapabilities)

	if !result.HasPDPFields {
		result.DeclarationComplete = true
		return result
	}

	missing := make([]string, 0)
	var purpose, basis, unitLabel, contact string
	var retention int
	if decl != nil {
		purpose = strings.TrimSpace(decl.Purpose)
		basis = strings.ToUpper(strings.TrimSpace(decl.LegalBasis))
		retention = decl.RetentionDays
		unitLabel = strings.TrimSpace(decl.ControllerUnit)
		contact = strings.TrimSpace(decl.PrivacyContact)
	}
	if unitLabel == "" {
		unitLabel = strings.TrimSpace(controllerFallback)
	}
	if purpose == "" {
		missing = append(missing, "purpose")
	}
	if !slices.Contains(validPDPLegalBases, basis) {
		missing = append(missing, "legal_basis")
	}
	if retention < 1 || retention > 3650 {
		missing = append(missing, "retention_days")
	}
	if contact == "" {
		missing = append(missing, "privacy_contact")
	}
	result.MissingDeclaration = missing
	result.DeclarationComplete = len(missing) == 0

	categories := make([]string, 0, len(categorySet))
	for cat := range categorySet {
		categories = append(categories, cat)
	}
	sort.Strings(categories)

	notice := PDPNotice{
		HasPDPFields:   true,
		HighestClass:   result.HighestClass,
		Categories:     categories,
		Purpose:        purpose,
		LegalBasis:     basis,
		RetentionDays:  retention,
		ControllerUnit: unitLabel,
		PrivacyContact: contact,
	}
	raw, _ := json.Marshal(notice)
	sum := sha256.Sum256(raw)
	notice.NoticeHash = hex.EncodeToString(sum[:])
	result.Notice = &notice
	return result
}

var pdpHashPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// ValidPDPNotice memverifikasi bentuk proyeksi Privacy Notice pada aktivasi consumer.
func ValidPDPNotice(n *PDPNotice) bool {
	if n == nil {
		return true
	}
	if !n.HasPDPFields {
		return false
	}
	if n.HighestClass != PDPClassGeneral && n.HighestClass != PDPClassSpecific {
		return false
	}
	if len(n.Categories) == 0 || len(n.Categories) > 20 {
		return false
	}
	if !textLength(n.Purpose, 500, true) || !slices.Contains(validPDPLegalBases, n.LegalBasis) ||
		n.RetentionDays < 1 || n.RetentionDays > 3650 ||
		!textLength(n.ControllerUnit, 160, false) || !textLength(n.PrivacyContact, 200, true) ||
		!pdpHashPattern.MatchString(n.NoticeHash) {
		return false
	}
	return true
}
