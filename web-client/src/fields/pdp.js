// Pemindai deterministik UU PDP (UU No. 27 Tahun 2022) sisi klien.
// Cerminan langsung dari 15 pola server di contracts/form/pdp.go agar pembuat
// formulir memperoleh umpan balik seketika saat menyusun pertanyaan.

export const PDP_CLASS_NONE = 'NONE';
export const PDP_CLASS_GENERAL = 'PII_GENERAL';
export const PDP_CLASS_SPECIFIC = 'PII_SPECIFIC';

export const PDP_LEGAL_BASES = [
  { value: 'CONSENT', label: 'Persetujuan eksplisit responden (Pasal 20 ayat 2 huruf a)' },
  { value: 'PUBLIC_SERVICE_TASK', label: 'Tugas pelayanan publik / kepentingan umum (Pasal 20 ayat 2 huruf e)' },
  { value: 'LEGAL_OBLIGATION', label: 'Kewajiban hukum peraturan perundang-undangan (Pasal 20 ayat 2 huruf c)' },
  { value: 'VITAL_INTEREST', label: 'Kepentingan vital subjek data (Pasal 20 ayat 2 huruf d)' },
];

export const PDP_LEGAL_BASIS_LABELS = Object.fromEntries(
  PDP_LEGAL_BASES.map((item) => [item.value, item.label]),
);

export const PDP_CLASS_LABELS = {
  [PDP_CLASS_NONE]: 'Bukan Data Pribadi',
  [PDP_CLASS_GENERAL]: 'Data Pribadi Umum',
  [PDP_CLASS_SPECIFIC]: 'Data Pribadi Spesifik',
};

export const PDP_DECLARATION_FIELD_LABELS = {
  purpose: 'Tujuan pengumpulan data',
  legal_basis: 'Dasar pemrosesan UU PDP',
  retention_days: 'Masa retensi penyimpanan (hari)',
  privacy_contact: 'Kontak privasi / PPID OPD',
};

const PDP_RULES = [
  // Data Pribadi Spesifik (dievaluasi lebih dulu)
  {
    code: 'PDP_HEALTH',
    categoryLabel: 'Data Kesehatan / Medis',
    classification: PDP_CLASS_SPECIFIC,
    regex: /\b(rekam\s+medis|diagnosis|diagnosa|riwayat\s+penyakit|golongan\s+darah|bpjs\s+kesehatan|disabilitas|kesehatan\s+mental|hasil\s+lab|vaksin|vaksinasi|medis)\b/i,
  },
  {
    code: 'PDP_BIOMETRIC',
    categoryLabel: 'Data Biometrik',
    classification: PDP_CLASS_SPECIFIC,
    regex: /\b(biometrik|sidik\s+jari|pengenalan\s+wajah|selfie\s+ktp|foto\s+wajah|rekaman\s+suara|iris\s+mata)\b/i,
  },
  {
    code: 'PDP_GENETIC',
    categoryLabel: 'Data Genetika',
    classification: PDP_CLASS_SPECIFIC,
    regex: /\b(genetika|profil\s+genetik|tes\s+dna|dna)\b/i,
  },
  {
    code: 'PDP_CRIMINAL',
    categoryLabel: 'Catatan Kejahatan / Hukum',
    classification: PDP_CLASS_SPECIFIC,
    regex: /\b(skck|catatan\s+kejahatan|catatan\s+pidana|riwayat\s+hukum|kriminal)\b/i,
  },
  {
    code: 'PDP_CHILD',
    categoryLabel: 'Data Anak',
    classification: PDP_CLASS_SPECIFIC,
    regex: /\b(data\s+anak|kartu\s+identitas\s+anak|kia|nisn|siswa\s+sd|balita|anak\s+di\s+bawah\s+umur)\b/i,
  },
  {
    code: 'PDP_FINANCE',
    categoryLabel: 'Data Keuangan Pribadi',
    classification: PDP_CLASS_SPECIFIC,
    regex: /\b(no\.?\s*rekening|nomor\s+rekening|rekening\s+bank|slip\s+gaji|penghasilan\s+pribadi|gaji\s+pokok|kartu\s+kredit|utang\s+pribadi|aset\s+pribadi|pajak\s+pribadi)\b/i,
  },

  // Data Pribadi Umum
  {
    code: 'PDP_NIK',
    categoryLabel: 'NIK / KTP',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(nik|no\.?\s*ktp|nomor\s+ktp|nomor\s+induk\s+kependudukan|e-?ktp|ktp)\b/i,
  },
  {
    code: 'PDP_KK',
    categoryLabel: 'Nomor Kartu Keluarga',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(no\.?\s*kk|nomor\s+kk|kartu\s+keluarga|nkk)\b/i,
  },
  {
    code: 'PDP_NIP',
    categoryLabel: 'NIP / Nomor Pegawai',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(nip|nomor\s+induk\s+pegawai|nip\s+asn|nip\s+pppk|nrk)\b/i,
  },
  {
    code: 'PDP_NPWP',
    categoryLabel: 'NPWP',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(npwp|nomor\s+pokok\s+wajib\s+pajak)\b/i,
  },
  {
    code: 'PDP_PHONE',
    categoryLabel: 'Nomor Telepon / HP',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(no\.?\s*hp|nomor\s+hp|no\.?\s*wa|whatsapp|telepon|no\.?\s*telp|ponsel|handphone)\b/i,
  },
  {
    code: 'PDP_EMAIL',
    categoryLabel: 'Alamat Email / Surel',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(email|e-mail|surel|pos-el|alamat\s+email)\b/i,
  },
  {
    code: 'PDP_ADDRESS_DOB',
    categoryLabel: 'Alamat Domisili / Kelahiran',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(alamat\s+rumah|alamat\s+domisili|alamat\s+ktp|tanggal\s+lahir|tempat\s+lahir|ttl|status\s+perkawinan)\b/i,
  },
  {
    code: 'PDP_GEO_EXACT',
    categoryLabel: 'Lokasi Presisi / GPS',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(koordinat\s+rumah|lokasi\s+tempat\s+tinggal|titik\s+gps|koordinat\s+gps)\b/i,
  },
  {
    code: 'PDP_ID_DOC',
    categoryLabel: 'Dokumen Identitas Pribadi',
    classification: PDP_CLASS_GENERAL,
    regex: /\b(foto\s+ktp|scan\s+ktp|unggah\s+kk|scan\s+kk|paspor|surat\s+izin\s+mengemudi|akta\s+kelahiran)\b/i,
  },
];

export function detectFieldPDP(field) {
  if (!field) return null;
  const cfg = field.config || {};
  if (field.type === 'signature') {
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: 'PDP_SIGNATURE',
      category_label: 'Tanda Tangan Visual',
      classification: PDP_CLASS_GENERAL,
      effective_class: PDP_CLASS_GENERAL,
      trigger: 'Tipe pertanyaan tanda tangan visual',
      overridable: false,
    };
  }
  if (field.type === 'address') {
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: 'PDP_ADDRESS_DOB',
      category_label: 'Alamat Domisili Terstruktur',
      classification: PDP_CLASS_GENERAL,
      effective_class: PDP_CLASS_GENERAL,
      trigger: 'Tipe pertanyaan alamat terstruktur',
      overridable: false,
    };
  }
  if (field.type === 'gps_location') {
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: 'PDP_GEO_EXACT',
      category_label: 'Lokasi Presisi / GPS',
      classification: PDP_CLASS_GENERAL,
      effective_class: PDP_CLASS_GENERAL,
      trigger: 'Tipe pertanyaan lokasi GPS',
      overridable: false,
    };
  }
  if (field.type === 'audio') {
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: 'PDP_BIOMETRIC',
      category_label: 'Rekaman Suara / Audio',
      classification: PDP_CLASS_SPECIFIC,
      effective_class: PDP_CLASS_SPECIFIC,
      trigger: 'Tipe pertanyaan rekaman audio',
      overridable: false,
    };
  }
  if (cfg.format === 'nik16') {
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: 'PDP_NIK',
      category_label: 'NIK / KTP',
      classification: PDP_CLASS_GENERAL,
      effective_class: PDP_CLASS_GENERAL,
      trigger: 'Format validasi eksplisit nik16',
      overridable: false,
    };
  }
  if (cfg.format === 'nip18') {
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: 'PDP_NIP',
      category_label: 'NIP / Nomor Pegawai',
      classification: PDP_CLASS_GENERAL,
      effective_class: PDP_CLASS_GENERAL,
      trigger: 'Format validasi eksplisit nip18',
      overridable: false,
    };
  }

  const parts = [field.label || '', field.description || '', cfg.placeholder || ''];
  if (Array.isArray(field.options)) {
    for (const opt of field.options) parts.push(opt.label || '');
  }
  const haystack = parts.join(' ');
  for (const rule of PDP_RULES) {
    if (rule.regex.test(haystack)) {
      return {
        field_id: field.id,
        field_label: field.label,
        pattern_code: rule.code,
        category_label: rule.categoryLabel,
        classification: rule.classification,
        effective_class: rule.classification,
        trigger: 'Kata kunci pada judul/deskripsi/isian',
        overridable: true,
      };
    }
  }
  if (cfg.format === 'phone_id') {
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: 'PDP_PHONE',
      category_label: 'Nomor Telepon / HP',
      classification: PDP_CLASS_GENERAL,
      effective_class: PDP_CLASS_GENERAL,
      trigger: 'Format validasi phone_id',
      overridable: true,
    };
  }
  if (cfg.format === 'email') {
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: 'PDP_EMAIL',
      category_label: 'Alamat Email / Surel',
      classification: PDP_CLASS_GENERAL,
      effective_class: PDP_CLASS_GENERAL,
      trigger: 'Format validasi email',
      overridable: true,
    };
  }
  if (cfg.format === 'custom' && typeof cfg.pattern === 'string' && (/\{16\}/.test(cfg.pattern) || /\{18\}/.test(cfg.pattern))) {
    const is18 = /\{18\}/.test(cfg.pattern);
    return {
      field_id: field.id,
      field_label: field.label,
      pattern_code: is18 ? 'PDP_NIP' : 'PDP_NIK',
      category_label: is18 ? 'NIP / Nomor Pegawai' : 'NIK / KTP',
      classification: PDP_CLASS_GENERAL,
      effective_class: PDP_CLASS_GENERAL,
      trigger: 'Pola regex khusus 16/18 digit',
      overridable: true,
    };
  }
  return null;
}

export function evaluateFormPDP(fields, metadata, identity) {
  const overrides = Array.isArray(metadata?.pdp_overrides) ? metadata.pdp_overrides : [];
  const overrideMap = new Map(overrides.map((item) => [item.field_id, item]));
  const findings = [];
  let highest = PDP_CLASS_NONE;
  const reqCaps = new Set();

  for (const [enabled, id, label, category] of [
    [identity?.collect_name, 'participant_name', 'Nama peserta', 'Nama lengkap'],
    [identity?.collect_email, 'participant_email', 'Email peserta', 'Alamat Email / Surel'],
  ]) {
    if (!enabled) continue;
    findings.push({ field_id: id, field_label: label, category_label: category, trigger: 'Pengaturan identitas peserta',
      classification: PDP_CLASS_GENERAL, effective_class: PDP_CLASS_GENERAL, overridable: false });
    highest = PDP_CLASS_GENERAL;
    reqCaps.add('pdp:collect:general');
  }

  for (const field of fields || []) {
    const base = detectFieldPDP(field);
    if (!base) continue;
    const ov = overrideMap.get(field.id);
    const finding = { ...base };
    if (ov && base.overridable && ov.classification === PDP_CLASS_NONE && (ov.reason || '').trim().length >= 20) {
      finding.effective_class = PDP_CLASS_NONE;
      finding.overridden = true;
      finding.override_reason = ov.reason.trim();
    }
    findings.push(finding);
    if (finding.effective_class === PDP_CLASS_SPECIFIC) {
      highest = PDP_CLASS_SPECIFIC;
      reqCaps.add('pdp:collect:general');
      reqCaps.add('pdp:collect:specific');
    } else if (finding.effective_class === PDP_CLASS_GENERAL) {
      if (highest === PDP_CLASS_NONE) highest = PDP_CLASS_GENERAL;
      reqCaps.add('pdp:collect:general');
    }
  }

  const decl = metadata?.pdp_declaration || {};
  const missing = [];
  if (highest !== PDP_CLASS_NONE) {
    if (!(decl.purpose || '').trim()) missing.push('purpose');
    if (!(decl.legal_basis || '').trim()) missing.push('legal_basis');
    const days = Number(decl.retention_days);
    if (!Number.isInteger(days) || days < 1 || days > 3650) missing.push('retention_days');
    if (!(decl.privacy_contact || '').trim()) missing.push('privacy_contact');
  }

  return {
    has_pdp_fields: highest !== PDP_CLASS_NONE,
    highest_class: highest,
    required_capabilities: Array.from(reqCaps),
    findings,
    declaration_complete: highest === PDP_CLASS_NONE || missing.length === 0,
    missing_declaration: missing,
  };
}
