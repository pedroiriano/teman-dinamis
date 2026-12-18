package iam

import (
	"slices"
	"sort"
)

const (
	superAdmin = "ROLE_SUPER_ADMIN"
	owner      = "ROLE_ENTITY_OWNER"
	manager    = "ROLE_UNIT_MANAGER"
	creator    = "ROLE_FORM_CREATOR"
	member     = "ROLE_MEMBER"
	analyst    = "ROLE_DATA_ANALYST"
	verifier   = "ROLE_VERIFIER"
	respondent = "ROLE_RESPONDENT"
)

var roles = []string{superAdmin, owner, manager, creator, member, analyst, verifier, respondent}

const formCreate = "form:create"

// Kapabilitas membuat draf berasal dari keanggotaan internal. Jabatan tidak
// memberi hak atas objek. Form Schema memeriksa relasi pemilik atau ACL.
var formMemberRoles = []string{superAdmin, owner, manager, creator, member, analyst, verifier}

// PermissionMeta mendeskripsikan izin kanonis untuk katalog RBAC dan validasi peran kustom.
type PermissionMeta struct {
	Code        string `json:"code"`
	Group       string `json:"group"`
	Label       string `json:"label"`
	Description string `json:"description"`
	EntityOnly  bool   `json:"entity_only,omitempty"`
}

// SystemRoleMeta mendefinisikan metadata peran bawaan.
type SystemRoleMeta struct {
	Code        string
	Name        string
	Description string
	ScopeType   string
	Permissions []string
}

var permissionCatalog = []PermissionMeta{
	{Code: "account:entity:manage", Group: "Tata Kelola IAM & Struktur", Label: "Kelola entitas & organisasi", Description: "Mengelola pola organisasi, struktur tingkat atas, dan pengaturan entitas.", EntityOnly: true},
	{Code: "rbac:role:assign", Group: "Tata Kelola IAM & Struktur", Label: "Tugaskan peran", Description: "Memberikan dan mencabut penugasan peran sesuai batas lingkup."},
	{Code: "iam:structure:manage", Group: "Tata Kelola IAM & Struktur", Label: "Kelola struktur & atribut", Description: "Membuat, mengubah, dan menata hierarki struktur serta atributnya."},
	{Code: "iam:role:manage", Group: "Tata Kelola IAM & Struktur", Label: "Kelola peran & matriks akses", Description: "Membuat dan mengatur peran kustom beserta matriks izinnya.", EntityOnly: true},
	{Code: "iam:user:manage", Group: "Tata Kelola IAM & Struktur", Label: "Kelola akun pengguna", Description: "Membuat akun, memperbarui profil, mengatur status aktif, dan reset MFA/sandi."},
	{Code: "iam:audit:read", Group: "Tata Kelola IAM & Struktur", Label: "Lihat audit RBAC", Description: "Membaca riwayat perubahan struktur, peran, dan penugasan akun."},

	{Code: "form:create", Group: "Formulir & Ruang Kerja", Label: "Buat & kelola formulir sendiri", Description: "Membuat, menyunting, dan menerbitkan formulir milik akun sendiri sesuai ADR-0005."},
	{Code: "form:oversight:list", Group: "Formulir & Ruang Kerja", Label: "Lihat daftar formulir organisasi", Description: "Melihat judul, unit dan status formulir dalam lingkup penugasan."},
	{Code: "form:oversight:preview", Group: "Formulir & Ruang Kerja", Label: "Pratinjau formulir organisasi", Description: "Membaca pertanyaan dalam lingkup pengawasan jika memiliki izin daftar formulir organisasi."},
	{Code: "form:schema:create", Group: "Formulir & Ruang Kerja", Label: "Skema formulir (kompatibilitas)", Description: "Izin skema formulir untuk kompatibilitas kontrak lama."},
	{Code: "form:schema:update", Group: "Formulir & Ruang Kerja", Label: "Pembaruan skema (kompatibilitas)", Description: "Izin pembaruan skema untuk kompatibilitas kontrak lama; tidak melewati ACL objek."},
	{Code: "form:publish:approve", Group: "Formulir & Ruang Kerja", Label: "Persetujuan lama (kompatibilitas)", Description: "Dipertahankan hanya untuk kompatibilitas kontrak lama; bukan syarat publikasi v3."},

	{Code: "submission:data:read", Group: "Respons & Analitik", Label: "Baca respons berizin", Description: "Membaca data respons pada objek yang memiliki izin/penugasan."},
	{Code: "submission:data:verify", Group: "Respons & Analitik", Label: "Verifikasi / nilai respons", Description: "Melakukan verifikasi atau penilaian pada respons yang ditugaskan."},
	{Code: "submission:data:delete", Group: "Respons & Analitik", Label: "Hapus respons", Description: "Menghapus respons sesuai kebijakan retensi dan izin objek."},
	{Code: "analytics:account:view", Group: "Respons & Analitik", Label: "Lihat analitik unit/entitas", Description: "Melihat ringkasan agregat sesuai lingkup entitas atau unit."},
	{Code: "analytics:form:view", Group: "Respons & Analitik", Label: "Lihat analitik formulir", Description: "Melihat statistik formulir yang diizinkan."},
	{Code: "analytics:data:export", Group: "Respons & Analitik", Label: "Ekspor data", Description: "Mengekspor data berizin sesuai aturan privasi."},

	{Code: "pdp:collect:general", Group: "Pelindungan Data Pribadi (PDP)", Label: "Kumpulkan PDP Umum", Description: "Mengizinkan unit/akun menerbitkan formulir berisi Data Pribadi Umum (NIK, NIP, dll.)."},
	{Code: "pdp:collect:specific", Group: "Pelindungan Data Pribadi (PDP)", Label: "Kumpulkan PDP Spesifik", Description: "Mengizinkan unit/akun menerbitkan formulir berisi Data Pribadi Spesifik (kesehatan, keuangan, anak, biometrik)."},
	{Code: "pdp:responses:unmask", Group: "Pelindungan Data Pribadi (PDP)", Label: "Buka masking PDP", Description: "Melihat nilai Data Pribadi terbuka dengan pencatatan audit wajib."},
	{Code: "pdp:responses:export", Group: "Pelindungan Data Pribadi (PDP)", Label: "Ekspor data PDP", Description: "Mengekspor data bernilai PDP dengan otorisasi dan audit wajib."},
	{Code: "pdp:policy:manage", Group: "Pelindungan Data Pribadi (PDP)", Label: "Kelola kebijakan PDP", Description: "Mengatur batas kewenangan PDP per OPD/Unit dan masa retensi.", EntityOnly: true},
}

// Kode form:schema:* dan form:publish:approve dipertahankan untuk pemanggil
// lama. Layanan pemilik tetap wajib membuktikan akses ke formulir.
var actionRoles = map[string][]string{
	"account:entity:manage":  {superAdmin, owner},
	"rbac:role:assign":       {superAdmin, owner, manager},
	"iam:structure:manage":   {superAdmin, owner, manager},
	"iam:role:manage":        {superAdmin, owner},
	"iam:user:manage":        {superAdmin, owner, manager},
	"iam:audit:read":         {superAdmin, owner, manager},
	"form:schema:create":     {superAdmin, owner, manager, creator},
	"form:oversight:list":    {superAdmin, owner, manager},
	"form:oversight:preview": {superAdmin, owner, manager},
	"form:schema:update":     {superAdmin, owner, manager},
	"form:publish:approve":   {superAdmin, owner, manager},
	"submission:data:read":   {superAdmin, owner, manager, creator, analyst, verifier},
	"submission:data:verify": {superAdmin, owner, manager, verifier},
	"submission:data:delete": {superAdmin, owner, manager},
	"analytics:account:view": {superAdmin, owner, manager, analyst},
	"analytics:form:view":    {superAdmin, owner, manager, creator, analyst, verifier},
	"analytics:data:export":  {superAdmin, owner, manager, creator, analyst},
	"pdp:collect:general":    {superAdmin, owner},
	"pdp:collect:specific":   {superAdmin},
	"pdp:responses:unmask":   {superAdmin},
	"pdp:responses:export":   {superAdmin},
	"pdp:policy:manage":      {superAdmin, owner},
}

var systemRoleCatalog = []SystemRoleMeta{
	{Code: superAdmin, Name: "Administrator sistem", Description: "Pengelola tertinggi entitas, struktur organisasi, peran, akun, dan kebijakan sistem.", ScopeType: "ENTITY"},
	{Code: owner, Name: "Pemilik entitas", Description: "Pengelola struktur organisasi, peran, dan akun pada lingkup entitas.", ScopeType: "ENTITY"},
	{Code: manager, Name: "Manajer unit", Description: "Pengelola sub-struktur, penugasan peran, dan akun pada unit serta turunannya.", ScopeType: "UNIT"},
	{Code: creator, Name: "Pembuat formulir", Description: "Anggota internal yang membuat, menyunting, dan menerbitkan formulir miliknya.", ScopeType: "BOTH"},
	{Code: member, Name: "Anggota", Description: "Akses dasar untuk membuat dan mengelola formulir sendiri sesuai lingkup organisasi.", ScopeType: "BOTH"},
	{Code: analyst, Name: "Analis data", Description: "Analis yang melihat ringkasan agregat berizin serta dapat membuat formulir miliknya.", ScopeType: "BOTH"},
	{Code: verifier, Name: "Verifikator", Description: "Penilai atau pemeriksa respons pada penugasan yang diberikan kepadanya.", ScopeType: "BOTH"},
	{Code: respondent, Name: "Responden", Description: "Akun peserta terbatas tanpa hak pengelolaan ruang kerja formulir.", ScopeType: "BOTH"},
}

func knownAction(action string) bool {
	_, known := actionRoles[action]
	return known || action == formCreate
}

func isSystemRole(code string) bool {
	return slices.Contains(roles, code)
}

func isEntityOnlyPermission(code string) bool {
	for _, meta := range permissionCatalog {
		if meta.Code == code {
			return meta.EntityOnly
		}
	}
	return false
}

func systemRoleMeta(code string) (SystemRoleMeta, bool) {
	for _, item := range systemRoleCatalog {
		if item.Code == code {
			item.Permissions = allowedPermissions([]string{code})
			return item, true
		}
	}
	return SystemRoleMeta{}, false
}

func allowedPermissions(activeRoles []string) []string {
	return allowedPermissionsWithCustom(activeRoles, nil)
}

// allowedPermissionsWithCustom menggabungkan izin peran sistem dan peran kustom aktif.
// Izin selalu berasal dari katalog kanonis yang diketahui server.
func allowedPermissionsWithCustom(activeRoles []string, customPerms map[string][]string) []string {
	set := make(map[string]struct{})
	for _, role := range activeRoles {
		if slices.Contains(formMemberRoles, role) {
			set[formCreate] = struct{}{}
		}
		if perms, ok := customPerms[role]; ok {
			for _, perm := range perms {
				if knownAction(perm) {
					set[perm] = struct{}{}
				}
			}
		}
	}
	for action, allowed := range actionRoles {
		for _, role := range activeRoles {
			if slices.Contains(allowed, role) {
				set[action] = struct{}{}
				break
			}
		}
	}
	permitted := make([]string, 0, len(set))
	for perm := range set {
		permitted = append(permitted, perm)
	}
	sort.Strings(permitted)
	return permitted
}
