/**
 * Prototipe interaktif Teman Dinamis. Empat tampilan di file ini menjadi
 * acuan perilaku dan visual. Formulir serta respons hanya hidup di state React.
 * Panduan ./BLUEPRINT.md merujuk master Word microservices dan pemetaan fitur.
 * Urutan pengembangan ada di ./docs/pengembangan/FASE.md.
 */
import React, { useState, useMemo } from 'react';
import {
  FileText,
  Plus,
  BarChart3,
  Settings,
  Eye,
  Trash2,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  AlertCircle,
  Search,
  Filter,
  Download,
  Building2,
  User,
  Briefcase,
  Landmark,
  Users,
  Copy,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  Database,
  Code2,
  Send,
  RefreshCw,
  CheckSquare,
  CircleDot,
  ListFilter,
  AlignLeft,
  Type,
  Hash,
  Calendar,
  Star,
  ShieldCheck,
  FolderKanban,
  PieChart,
  TrendingUp,
  Clock,
  ExternalLink,
  X,
  Check
} from 'lucide-react';

// ==========================================
// KONSTANTA & KONFIGURASI TIPE KOMPONEN
// ==========================================

const OWNER_CATEGORIES = [
  { id: 'Instansi Pemerintah', label: 'Instansi Pemerintah', icon: Landmark, color: 'bg-blue-100 text-blue-800 border-blue-200', barColor: '#2563eb' },
  { id: 'Perusahaan', label: 'Perusahaan / Korporasi', icon: Building2, color: 'bg-emerald-100 text-emerald-800 border-emerald-200', barColor: '#059669' },
  { id: 'Unit Kerja', label: 'Unit Kerja / Divisi', icon: Briefcase, color: 'bg-amber-100 text-amber-800 border-amber-200', barColor: '#d97706' },
  { id: 'Organisasi', label: 'Organisasi / Asosiasi', icon: Users, color: 'bg-purple-100 text-purple-800 border-purple-200', barColor: '#7c3aed' },
  { id: 'Pribadi', label: 'Nama Pribadi / Individu', icon: User, color: 'bg-rose-100 text-rose-800 border-rose-200', barColor: '#e11d48' },
];

const FIELD_TYPES = [
  { type: 'text', label: 'Text Field (Teks Pendek)', icon: Type, hasOptions: false, supportsFormat: true },
  { type: 'textarea', label: 'Text Area (Paragraf)', icon: AlignLeft, hasOptions: false, supportsFormat: false },
  { type: 'select', label: 'Combo Box (Dropdown)', icon: ListFilter, hasOptions: true, supportsFormat: false },
  { type: 'radio', label: 'Radio Button (Pilihan Tunggal)', icon: CircleDot, hasOptions: true, supportsFormat: false },
  { type: 'checkbox', label: 'Check Box (Pilihan Ganda)', icon: CheckSquare, hasOptions: true, supportsFormat: false },
  { type: 'number', label: 'Number (Angka)', icon: Hash, hasOptions: false, supportsFormat: false },
  { type: 'date', label: 'Date (Tanggal)', icon: Calendar, hasOptions: false, supportsFormat: false },
  { type: 'rating', label: 'Skala Linear / Rating (1-5)', icon: Star, hasOptions: false, supportsFormat: false },
];

const VALIDATION_FORMATS = [
  { value: 'none', label: 'Bebas (Teks Standar)', hint: 'Menerima semua karakter teks' },
  { value: 'email', label: 'Alamat Email', hint: 'Contoh: nama@instansi.go.id' },
  { value: 'nik16', label: 'NIK (16 Digit Angka)', hint: 'Wajib tepat 16 digit angka numerik' },
  { value: 'phone', label: 'Nomor Telepon / WhatsApp', hint: 'Contoh: 081234567890 atau +62812...' },
  { value: 'numeric', label: 'Hanya Angka (Numerik)', hint: 'Hanya menerima karakter digit 0-9' },
  { value: 'url', label: 'Tautan / URL Website', hint: 'Contoh: https://domain.id' },
];

// ==========================================
// DATA AWAL (SEED DATA) - 3 FORMULIR LENGKAP
// ==========================================

const INITIAL_FORMS = [
  {
    id: 'form-101',
    code: 'SKM-KEMENDAGRI-2025',
    title: 'Survei Kepuasan Masyarakat Layanan Terpadu Satu Pintu (PTSP)',
    description: 'Formulir evaluasi kualitas pelayanan publik digital dan tatap muka pada Direktorat Pelayanan Terpadu untuk peningkatan mutu birokrasi.',
    ownerCategory: 'Instansi Pemerintah',
    ownerEntity: 'Kementerian Dalam Negeri RI',
    ownerSubUnit: 'Direktorat Jenderal Bina Administrasi Kewilayahan',
    ownerPic: 'Dr. Hendra Wijaya, M.Si.',
    status: 'Aktif',
    createdAt: '2025-01-10',
    fields: [
      {
        id: 'f1_nik',
        label: 'Nomor Induk Kependudukan (NIK)',
        type: 'text',
        required: true,
        validationFormat: 'nik16',
        placeholder: 'Masukkan 16 digit NIK sesuai KTP',
        options: []
      },
      {
        id: 'f1_nama',
        label: 'Nama Lengkap Pemohon',
        type: 'text',
        required: true,
        validationFormat: 'none',
        placeholder: 'Contoh: Budi Santoso',
        options: []
      },
      {
        id: 'f1_layanan',
        label: 'Jenis Layanan yang Diakses',
        type: 'select',
        required: true,
        validationFormat: 'none',
        placeholder: 'Pilih jenis layanan',
        options: [
          'Perizinan Berusaha (OSS)',
          'Legalisasi Dokumen Kependudukan',
          'Konsultasi Regulasi Daerah',
          'Pengaduan Masyarakat Terpadu',
          'Layanan Rekomendasi Teknis'
        ]
      },
      {
        id: 'f1_kanal',
        label: 'Kanal Pelayanan yang Digunakan',
        type: 'radio',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: [
          'Portal Web Layanan Digital',
          'Aplikasi Mobile PTSP',
          'Loket Tatap Muka Langsung',
          'Layanan Drive-Thru / Mandiri'
        ]
      },
      {
        id: 'f1_aspek',
        label: 'Aspek Pelayanan yang Dinilai Sudah Sangat Baik',
        type: 'checkbox',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: [
          'Kecepatan Waktu Penyelesaian',
          'Keramahan & Kompetensi Petugas',
          'Kemudahan Prosedur / Syarat',
          'Transparansi Biaya (Gratis/Resmi)',
          'Kenyamanan Sarana / Aplikasi'
        ]
      },
      {
        id: 'f1_waktu',
        label: 'Estimasi Durasi Penyelesaian Layanan (Menit)',
        type: 'number',
        required: true,
        validationFormat: 'numeric',
        placeholder: 'Contoh: 30',
        options: []
      },
      {
        id: 'f1_rating',
        label: 'Tingkat Kepuasan Keseluruhan (Skala 1 - 5)',
        type: 'rating',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: []
      },
      {
        id: 'f1_saran',
        label: 'Masukan & Saran Perbaikan Layanan',
        type: 'textarea',
        required: false,
        validationFormat: 'none',
        placeholder: 'Tuliskan saran konstruktif Anda...',
        options: []
      }
    ]
  },
  {
    id: 'form-102',
    code: 'IT-SEC-CORP-2025',
    title: 'Registrasi & Audit Kesiapan Keamanan Siber Vendor Korporasi',
    description: 'Pendataan kepatuhan standar ISO 27001, kesiapan infrastruktur cloud, dan kontak PIC teknis mitra teknologi PT Nusantara Digital Tbk.',
    ownerCategory: 'Perusahaan',
    ownerEntity: 'PT Nusantara Digital Solusi Tbk',
    ownerSubUnit: 'Divisi Enterprise Risk & IT Security',
    ownerPic: 'Rina Kartika, CISSP',
    status: 'Aktif',
    createdAt: '2025-01-18',
    fields: [
      {
        id: 'f2_vendor',
        label: 'Nama Resmi Perusahaan Mitra / Vendor',
        type: 'text',
        required: true,
        validationFormat: 'none',
        placeholder: 'Contoh: PT Siber Teknologi Mandiri',
        options: []
      },
      {
        id: 'f2_email',
        label: 'Email Korporat PIC Teknis',
        type: 'text',
        required: true,
        validationFormat: 'email',
        placeholder: 'security@perusahaan.co.id',
        options: []
      },
      {
        id: 'f2_kategori',
        label: 'Kategori Layanan Teknologi yang Disediakan',
        type: 'select',
        required: true,
        validationFormat: 'none',
        placeholder: 'Pilih kategori',
        options: [
          'Cloud Infrastructure & Hosting',
          'Pengembangan Aplikasi (SaaS)',
          'Payment Gateway & Fintech',
          'Managed Security Service (SOC)',
          'Hardware & Jaringan Enterprise'
        ]
      },
      {
        id: 'f2_sertifikasi',
        label: 'Sertifikasi & Kepatuhan yang Dimiliki Saat Ini',
        type: 'checkbox',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: [
          'ISO/IEC 27001:2022',
          'Kepatuhan UU PDP Indonesia',
          'SOC 2 Type II',
          'PCI-DSS Certified',
          'Audit Penetration Testing Berkala'
        ]
      },
      {
        id: 'f2_tier',
        label: 'Arsitektur Redundansi Pusat Data (Data Center)',
        type: 'radio',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: [
          'Tier IV (Fault Tolerant - Multi Region)',
          'Tier III (Concurrently Maintainable)',
          'Hybrid Cloud On-Premise',
          'Single Availability Zone'
        ]
      },
      {
        id: 'f2_sla',
        label: 'Target Uptime SLA Tahunan (%)',
        type: 'number',
        required: true,
        validationFormat: 'numeric',
        placeholder: 'Contoh: 99',
        options: []
      },
      {
        id: 'f2_skor',
        label: 'Skor Self-Assessment Kesiapan Insiden Siber (1-5)',
        type: 'rating',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: []
      }
    ]
  },
  {
    id: 'form-103',
    code: 'SDM-DIKLAT-09',
    title: 'Evaluasi Kebutuhan Pelatihan & Pengembangan Kompetensi SDM 2025',
    description: 'Pemetaan kebutuhan upskilling pegawai lintas unit kerja untuk penyusunan kurikulum Corporate University semester berjalan.',
    ownerCategory: 'Unit Kerja',
    ownerEntity: 'Badan Pengembangan SDM Aparatur & Korporat',
    ownerSubUnit: 'Pusat Perencanaan Talenta & Pelatihan',
    ownerPic: 'Ahmad Fauzi, S.Psi., M.M.',
    status: 'Aktif',
    createdAt: '2025-02-02',
    fields: [
      {
        id: 'f3_nama',
        label: 'Nama Lengkap Pegawai',
        type: 'text',
        required: true,
        validationFormat: 'none',
        placeholder: 'Masukkan nama lengkap',
        options: []
      },
      {
        id: 'f3_telp',
        label: 'Nomor WhatsApp Aktif',
        type: 'text',
        required: true,
        validationFormat: 'phone',
        placeholder: '0812xxxxxxxx',
        options: []
      },
      {
        id: 'f3_level',
        label: 'Jenjang Jabatan Saat Ini',
        type: 'radio',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: [
          'Staf Pelaksana / Specialist',
          'Supervisor / Team Leader',
          'Manajer Madya / Kepala Seksi',
          'Manajer Senior / Kepala Divisi'
        ]
      },
      {
        id: 'f3_topik',
        label: 'Kompetensi Prioritas yang Ingin Ditingkatkan',
        type: 'checkbox',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: [
          'Data Analytics & AI Prompting',
          'Manajemen Proyek Agile / Scrum',
          'Kepemimpinan Strategis & Negosiasi',
          'Tata Kelola Keuangan & Audit',
          'Bahasa Asing & Komunikasi Publik'
        ]
      },
      {
        id: 'f3_metode',
        label: 'Metode Pembelajaran yang Paling Diinginkan',
        type: 'select',
        required: true,
        validationFormat: 'none',
        placeholder: 'Pilih metode belajar',
        options: [
          'Bootcamp Intensif Tatap Muka',
          'Blended Learning (Hybrid)',
          'Self-Paced E-Learning Video',
          'Mentoring & Coaching Eksekutif'
        ]
      },
      {
        id: 'f3_jam',
        label: 'Alokasi Waktu Belajar Ideal per Minggu (Jam)',
        type: 'number',
        required: true,
        validationFormat: 'numeric',
        placeholder: 'Contoh: 6',
        options: []
      },
      {
        id: 'f3_tanggal',
        label: 'Rencana Tanggal Mulai Pelatihan yang Diharapkan',
        type: 'date',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: []
      },
      {
        id: 'f3_urgensi',
        label: 'Tingkat Urgensi Pelatihan bagi Pekerjaan Anda (1-5)',
        type: 'rating',
        required: true,
        validationFormat: 'none',
        placeholder: '',
        options: []
      }
    ]
  }
];

const INITIAL_RESPONSES = [
  // Respons untuk Form 101 (PTSP - Instansi Pemerintah)
  {
    id: 'resp-1001',
    formId: 'form-101',
    submittedAt: '2025-02-10 09:15',
    answers: {
      f1_nik: '3276011205880001',
      f1_nama: 'Andi Pratama Putra',
      f1_layanan: 'Perizinan Berusaha (OSS)',
      f1_kanal: 'Portal Web Layanan Digital',
      f1_aspek: ['Kecepatan Waktu Penyelesaian', 'Transparansi Biaya (Gratis/Resmi)', 'Kenyamanan Sarana / Aplikasi'],
      f1_waktu: 20,
      f1_rating: 5,
      f1_saran: 'Sistem portal sudah sangat responsif, verifikasi dokumen otomatis sangat membantu.'
    }
  },
  {
    id: 'resp-1002',
    formId: 'form-101',
    submittedAt: '2025-02-10 10:42',
    answers: {
      f1_nik: '3174052408920003',
      f1_nama: 'Siti Rahmawati',
      f1_layanan: 'Legalisasi Dokumen Kependudukan',
      f1_kanal: 'Aplikasi Mobile PTSP',
      f1_aspek: ['Keramahan & Kompetensi Petugas', 'Kemudahan Prosedur / Syarat'],
      f1_waktu: 25,
      f1_rating: 4,
      f1_saran: 'Notifikasi status di aplikasi mobile mohon dipercepat.'
    }
  },
  {
    id: 'resp-1003',
    formId: 'form-101',
    submittedAt: '2025-02-11 13:20',
    answers: {
      f1_nik: '3201140311850002',
      f1_nama: 'Bagus Setiawan',
      f1_layanan: 'Perizinan Berusaha (OSS)',
      f1_kanal: 'Portal Web Layanan Digital',
      f1_aspek: ['Kecepatan Waktu Penyelesaian', 'Kemudahan Prosedur / Syarat', 'Transparansi Biaya (Gratis/Resmi)'],
      f1_waktu: 15,
      f1_rating: 5,
      f1_saran: 'Pelayanan prima dan bebas pungli.'
    }
  },
  {
    id: 'resp-1004',
    formId: 'form-101',
    submittedAt: '2025-02-12 08:50',
    answers: {
      f1_nik: '3671021904900004',
      f1_nama: 'Dewi Lestari Ningrum',
      f1_layanan: 'Konsultasi Regulasi Daerah',
      f1_kanal: 'Loket Tatap Muka Langsung',
      f1_aspek: ['Keramahan & Kompetensi Petugas', 'Kenyamanan Sarana / Aplikasi'],
      f1_waktu: 45,
      f1_rating: 4,
      f1_saran: 'Ruang tunggu sangat nyaman, namun antrean loket konsultasi cukup padat di pagi hari.'
    }
  },
  {
    id: 'resp-1005',
    formId: 'form-101',
    submittedAt: '2025-02-12 14:10',
    answers: {
      f1_nik: '3275082107790005',
      f1_nama: 'Irwan Kurniawan',
      f1_layanan: 'Layanan Rekomendasi Teknis',
      f1_kanal: 'Portal Web Layanan Digital',
      f1_aspek: ['Kemudahan Prosedur / Syarat', 'Transparansi Biaya (Gratis/Resmi)'],
      f1_waktu: 35,
      f1_rating: 4,
      f1_saran: 'Panduan unggah berkas PDF sudah jelas.'
    }
  },
  {
    id: 'resp-1006',
    formId: 'form-101',
    submittedAt: '2025-02-13 11:05',
    answers: {
      f1_nik: '3578041502950001',
      f1_nama: 'Nadia Maharani',
      f1_layanan: 'Pengaduan Masyarakat Terpadu',
      f1_kanal: 'Aplikasi Mobile PTSP',
      f1_aspek: ['Kecepatan Waktu Penyelesaian', 'Keramahan & Kompetensi Petugas', 'Kenyamanan Sarana / Aplikasi'],
      f1_waktu: 18,
      f1_rating: 5,
      f1_saran: 'Tindak lanjut pengaduan sangat cepat, kurang dari 24 jam sudah direspons.'
    }
  },

  // Respons untuk Form 102 (IT Security Vendor - Perusahaan)
  {
    id: 'resp-2001',
    formId: 'form-102',
    submittedAt: '2025-02-09 15:30',
    answers: {
      f2_vendor: 'PT Awan Nusantara Cloud',
      f2_email: 'cto@awannusantara.co.id',
      f2_kategori: 'Cloud Infrastructure & Hosting',
      f2_sertifikasi: ['ISO/IEC 27001:2022', 'Kepatuhan UU PDP Indonesia', 'SOC 2 Type II', 'Audit Penetration Testing Berkala'],
      f2_tier: 'Tier IV (Fault Tolerant - Multi Region)',
      f2_sla: 99.99,
      f2_skor: 5
    }
  },
  {
    id: 'resp-2002',
    formId: 'form-102',
    submittedAt: '2025-02-10 11:20',
    answers: {
      f2_vendor: 'PT FinPay Gerbang Transaksi',
      f2_email: 'compliance@finpay.id',
      f2_kategori: 'Payment Gateway & Fintech',
      f2_sertifikasi: ['ISO/IEC 27001:2022', 'Kepatuhan UU PDP Indonesia', 'PCI-DSS Certified', 'Audit Penetration Testing Berkala'],
      f2_tier: 'Tier IV (Fault Tolerant - Multi Region)',
      f2_sla: 99.95,
      f2_skor: 5
    }
  },
  {
    id: 'resp-2003',
    formId: 'form-102',
    submittedAt: '2025-02-11 09:45',
    answers: {
      f2_vendor: 'CV Kreasi Aplikasi Solusi',
      f2_email: 'admin@kreasisolusi.com',
      f2_kategori: 'Pengembangan Aplikasi (SaaS)',
      f2_sertifikasi: ['Kepatuhan UU PDP Indonesia', 'Audit Penetration Testing Berkala'],
      f2_tier: 'Tier III (Concurrently Maintainable)',
      f2_sla: 99.5,
      f2_skor: 4
    }
  },
  {
    id: 'resp-2004',
    formId: 'form-102',
    submittedAt: '2025-02-12 16:05',
    answers: {
      f2_vendor: 'PT Garda Siber Proteksi',
      f2_email: 'soc-lead@gardasiber.co.id',
      f2_kategori: 'Managed Security Service (SOC)',
      f2_sertifikasi: ['ISO/IEC 27001:2022', 'Kepatuhan UU PDP Indonesia', 'SOC 2 Type II'],
      f2_tier: 'Tier III (Concurrently Maintainable)',
      f2_sla: 99.9,
      f2_skor: 5
    }
  },

  // Respons untuk Form 103 (Evaluasi Pelatihan SDM - Unit Kerja)
  {
    id: 'resp-3001',
    formId: 'form-103',
    submittedAt: '2025-02-11 08:30',
    answers: {
      f3_nama: 'Dimas Anggara',
      f3_telp: '081288990011',
      f3_level: 'Staf Pelaksana / Specialist',
      f3_topik: ['Data Analytics & AI Prompting', 'Manajemen Proyek Agile / Scrum'],
      f3_metode: 'Bootcamp Intensif Tatap Muka',
      f3_jam: 8,
      f3_tanggal: '2025-03-10',
      f3_urgensi: 5
    }
  },
  {
    id: 'resp-3002',
    formId: 'form-103',
    submittedAt: '2025-02-11 10:15',
    answers: {
      f3_nama: 'Farah Quinnisa',
      f3_telp: '081377665544',
      f3_level: 'Manajer Madya / Kepala Seksi',
      f3_topik: ['Kepemimpinan Strategis & Negosiasi', 'Data Analytics & AI Prompting'],
      f3_metode: 'Blended Learning (Hybrid)',
      f3_jam: 6,
      f3_tanggal: '2025-03-15',
      f3_urgensi: 4
    }
  },
  {
    id: 'resp-3003',
    formId: 'form-103',
    submittedAt: '2025-02-12 09:00',
    answers: {
      f3_nama: 'Reza Pahlevi',
      f3_telp: '085611223344',
      f3_level: 'Supervisor / Team Leader',
      f3_topik: ['Manajemen Proyek Agile / Scrum', 'Tata Kelola Keuangan & Audit'],
      f3_metode: 'Blended Learning (Hybrid)',
      f3_jam: 5,
      f3_tanggal: '2025-04-01',
      f3_urgensi: 4
    }
  },
  {
    id: 'resp-3004',
    formId: 'form-103',
    submittedAt: '2025-02-12 13:45',
    answers: {
      f3_nama: 'Kartika Sari',
      f3_telp: '081122334455',
      f3_level: 'Manajer Senior / Kepala Divisi',
      f3_topik: ['Kepemimpinan Strategis & Negosiasi', 'Bahasa Asing & Komunikasi Publik'],
      f3_metode: 'Mentoring & Coaching Eksekutif',
      f3_jam: 4,
      f3_tanggal: '2025-03-20',
      f3_urgensi: 5
    }
  },
  {
    id: 'resp-3005',
    formId: 'form-103',
    submittedAt: '2025-02-13 15:10',
    answers: {
      f3_nama: 'Yudha Pratama',
      f3_telp: '082199887766',
      f3_level: 'Staf Pelaksana / Specialist',
      f3_topik: ['Data Analytics & AI Prompting', 'Bahasa Asing & Komunikasi Publik'],
      f3_metode: 'Self-Paced E-Learning Video',
      f3_jam: 10,
      f3_tanggal: '2025-03-05',
      f3_urgensi: 5
    }
  }
];

// ==========================================
// FUNGSI HELPER & GENERATOR DUMMY DATA
// ==========================================

const SAMPLE_NAMES = [
  'Arif Budiman', 'Lestari Putri', 'Hendra Gunawan', 'Maya Sari', 'Rizky Ramadhan',
  'Putri Wulandari', 'Fajar Nugroho', 'Diana Puspita', 'Bayu Prakoso', 'Ratna Komala',
  'Taufik Hidayat', 'intan Permata', 'Gilang Dirga', 'Anisa Rahma', 'Eko Prasetyo'
];

const SAMPLE_FEEDBACKS = [
  'Proses pengisian dan alur layanan sudah sangat terstruktur dengan baik.',
  'Sangat terbantu dengan adanya sistem digitalisasi ini, menghemat waktu.',
  'Mohon dipertahankan kecepatan respons petugas dan kemudahan aksesnya.',
  'Secara umum sudah baik, namun panduan teknis dapat dibuat lebih ringkas.',
  'Integrasi data antar unit kerja sudah berjalan mulus dan transparan.'
];

function validateFieldValue(field, value) {
  const isEmpty =
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0);

  if (field.required && isEmpty) {
    return `Isian "${field.label}" wajib diisi.`;
  }

  if (isEmpty) return null;

  const strVal = String(value).trim();

  if (field.type === 'number' || field.validationFormat === 'numeric') {
    if (isNaN(Number(strVal))) {
      return `"${field.label}" harus berupa angka numerik yang valid.`;
    }
  }

  if (field.validationFormat === 'email') {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(strVal)) {
      return `"${field.label}" harus berformat email yang benar (contoh: user@domain.id).`;
    }
  }

  if (field.validationFormat === 'nik16') {
    const nikRegex = /^\d{16}$/;
    if (!nikRegex.test(strVal)) {
      return `"${field.label}" wajib berupa tepat 16 digit angka NIK.`;
    }
  }

  if (field.validationFormat === 'phone') {
    const phoneRegex = /^(\+62|62|0)8[1-9][0-9]{6,11}$/;
    if (!phoneRegex.test(strVal.replace(/[\s-]/g, ''))) {
      return `"${field.label}" harus berupa nomor telepon Indonesia yang valid (contoh: 081234567890).`;
    }
  }

  if (field.validationFormat === 'url') {
    try {
      new URL(strVal);
    } catch {
      return `"${field.label}" harus berupa URL lengkap (diawali http:// atau https://).`;
    }
  }

  return null;
}

function generateDummyAnswerForField(field, indexSeed = 0) {
  const randName = SAMPLE_NAMES[(Math.floor(Math.random() * SAMPLE_NAMES.length) + indexSeed) % SAMPLE_NAMES.length];

  switch (field.type) {
    case 'text': {
      if (field.validationFormat === 'nik16') {
        const random10 = Math.floor(1000000000 + Math.random() * 9000000000);
        return `327601${random10}`;
      }
      if (field.validationFormat === 'email') {
        const slug = randName.toLowerCase().replace(/\s+/g, '.');
        return `${slug}@instansi-nusantara.id`;
      }
      if (field.validationFormat === 'phone') {
        const rand8 = Math.floor(10000000 + Math.random() * 90000000);
        return `0812${rand8}`;
      }
      if (field.validationFormat === 'url') {
        return `https://portal.nusantara.id/unit-${indexSeed + 1}`;
      }
      if (field.validationFormat === 'numeric') {
        return String(Math.floor(10 + Math.random() * 90));
      }
      if (field.label.toLowerCase().includes('perusahaan') || field.label.toLowerCase().includes('vendor')) {
        const corps = ['PT Sinergi Digital Nusantara', 'PT Mega Data Teknika', 'CV Solusi Integrasi Mandiri', 'PT Mitra Siber Utama'];
        return corps[Math.floor(Math.random() * corps.length)];
      }
      return randName;
    }
    case 'textarea':
      return SAMPLE_FEEDBACKS[Math.floor(Math.random() * SAMPLE_FEEDBACKS.length)];
    case 'select':
    case 'radio': {
      if (!field.options || field.options.length === 0) return 'Opsi 1';
      return field.options[Math.floor(Math.random() * field.options.length)];
    }
    case 'checkbox': {
      if (!field.options || field.options.length === 0) return ['Opsi 1'];
      const shuffled = [...field.options].sort(() => 0.5 - Math.random());
      const count = Math.max(1, Math.min(field.options.length, Math.floor(Math.random() * 3) + 1));
      return shuffled.slice(0, count);
    }
    case 'number':
      return Math.floor(10 + Math.random() * 85);
    case 'date': {
      const day = String(Math.floor(1 + Math.random() * 28)).padStart(2, '0');
      const month = String(Math.floor(1 + Math.random() * 6)).padStart(2, '0');
      return `2025-${month}-${day}`;
    }
    case 'rating': {
      // Bias slightly toward 4 and 5 for realistic satisfaction curves
      const weights = [2, 3, 4, 4, 5, 5, 5];
      return weights[Math.floor(Math.random() * weights.length)];
    }
    default:
      return '';
  }
}

// ==========================================
// KOMPONEN UTAMA APLIKASI
// ==========================================

export default function App() {
  // State Utama
  const [forms, setForms] = useState(INITIAL_FORMS);
  const [responses, setResponses] = useState(INITIAL_RESPONSES);

  // Navigasi Mode: 'general-dashboard' | 'builder' | 'responder' | 'form-analytics'
  const [activeView, setActiveView] = useState('general-dashboard');
  const [selectedFormId, setSelectedFormId] = useState(INITIAL_FORMS[0].id);

  // Filter pada Dasbor Umum (Akun Pemilik)
  const [ownerFilter, setOwnerFilter] = useState('Semua');
  const [statusFilter, setStatusFilter] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Notifikasi Toast
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  };

  // Form yang sedang aktif dipilih
  const activeForm = useMemo(
    () => forms.find((f) => f.id === selectedFormId) || forms[0],
    [forms, selectedFormId]
  );

  // Handler Navigasi Cepat
  const openBuilderForForm = (formId) => {
    setSelectedFormId(formId);
    setActiveView('builder');
  };

  const openResponderForForm = (formId) => {
    setSelectedFormId(formId);
    setActiveView('responder');
  };

  const openAnalyticsForForm = (formId) => {
    setSelectedFormId(formId);
    setActiveView('form-analytics');
  };

  // Handler Buat Formulir Baru
  const handleCreateNewForm = () => {
    const newId = `form-${Date.now().toString().slice(-4)}`;
    const newForm = {
      id: newId,
      code: `FRM-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
      title: 'Formulir Dinamis Baru Tanpa Judul',
      description: 'Deskripsi tujuan pengumpulan data formulir dan instruksi pengisian bagi responden.',
      ownerCategory: ownerFilter !== 'Semua' ? ownerFilter : 'Instansi Pemerintah',
      ownerEntity: 'Instansi / Organisasi Pengelola',
      ownerSubUnit: 'Unit Kerja Pelaksana',
      ownerPic: 'Admin Pengelola Form',
      status: 'Aktif',
      createdAt: new Date().toISOString().slice(0, 10),
      fields: [
        {
          id: `fld_${Date.now()}_1`,
          label: 'Nama Lengkap Responden',
          type: 'text',
          required: true,
          validationFormat: 'none',
          placeholder: 'Masukkan nama lengkap Anda',
          options: []
        },
        {
          id: `fld_${Date.now()}_2`,
          label: 'Email Aktif',
          type: 'text',
          required: true,
          validationFormat: 'email',
          placeholder: 'nama@email.com',
          options: []
        },
        {
          id: `fld_${Date.now()}_3`,
          label: 'Kategori Kepesertaan / Unit',
          type: 'select',
          required: true,
          validationFormat: 'none',
          placeholder: 'Pilih salah satu opsi',
          options: ['Kategori A - Internal', 'Kategori B - Mitra Eksternal', 'Kategori C - Masyarakat Umum']
        },
        {
          id: `fld_${Date.now()}_4`,
          label: 'Penilaian Kualitas Layanan (1-5)',
          type: 'rating',
          required: true,
          validationFormat: 'none',
          placeholder: '',
          options: []
        }
      ]
    };

    setForms((prev) => [newForm, ...prev]);
    setSelectedFormId(newId);
    setActiveView('builder');
    showToast('Formulir baru berhasil dibuat! Silakan sesuaikan komponen isian.');
  };

  // Handler Duplikat Form
  const handleDuplicateForm = (formToCopy) => {
    const newId = `form-${Date.now().toString().slice(-4)}`;
    const duplicated = {
      ...JSON.parse(JSON.stringify(formToCopy)),
      id: newId,
      code: `${formToCopy.code}-COPY`,
      title: `${formToCopy.title} (Salinan)`,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setForms((prev) => [duplicated, ...prev]);
    showToast(`Formulir "${formToCopy.title}" berhasil diduplikasi.`);
  };

  // Handler Hapus Form
  const handleDeleteForm = (formId) => {
    if (forms.length <= 1) {
      showToast('Minimal harus terdapat 1 formulir aktif di dalam sistem.', 'error');
      return;
    }
    const target = forms.find((f) => f.id === formId);
    setForms((prev) => prev.filter((f) => f.id !== formId));
    setResponses((prev) => prev.filter((r) => r.formId !== formId));
    if (selectedFormId === formId) {
      const remaining = forms.filter((f) => f.id !== formId);
      setSelectedFormId(remaining[0]?.id || '');
    }
    showToast(`Formulir "${target?.title}" beserta datanya telah dihapus.`);
  };

  // Handler Simulasi +5 Respons Dummy
  const handleSimulateResponses = (formId, count = 5) => {
    const targetForm = forms.find((f) => f.id === formId);
    if (!targetForm) return;

    const newBatch = Array.from({ length: count }).map((_, idx) => {
      const answers = {};
      targetForm.fields.forEach((field) => {
        answers[field.id] = generateDummyAnswerForField(field, idx);
      });
      const now = new Date();
      const timestamp = `${now.toISOString().slice(0, 10)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      return {
        id: `resp-${Date.now().toString().slice(-4)}-${idx + 1}`,
        formId: targetForm.id,
        submittedAt: timestamp,
        answers
      };
    });

    setResponses((prev) => [...newBatch, ...prev]);
    showToast(`Berhasil menambahkan +${count} respons simulasi ke "${targetForm.title}"!`);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <title>Teman Dinamis · Formulir Dinamis Pemerintah Kota Depok</title>
      <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      <header className="sticky top-0 z-30 border-b border-[#DCD6E8] bg-[#FAF9F6] text-[#2D3142]">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-2 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:px-8">
          <h1 className="shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('general-dashboard')}
              aria-label="Teman Dinamis — buka dasbor umum"
              className="flex min-h-11 items-center rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D3142]"
            >
              <img src="/brand/teman-dinamis-navbar.svg" alt="" width="198" height="40" />
            </button>
          </h1>

          {/* Navigasi Mode Utama */}
          <nav aria-label="Navigasi utama" className="flex min-w-0 items-center gap-1.5 overflow-x-auto py-1 sm:gap-2">
            <button
              onClick={() => setActiveView('general-dashboard')}
              aria-current={activeView === 'general-dashboard' ? 'page' : undefined}
              className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-2 transition whitespace-nowrap ${
                activeView === 'general-dashboard'
                  ? 'bg-[#E6DEF2] text-[#2D3142] shadow-sm'
                  : 'text-[#2D3142] hover:bg-[#F4F1FA]'
              }`}
            >
              <PieChart className="w-4 h-4" />
              <span>Dasbor Umum Akun</span>
            </button>

            <button
              onClick={() => setActiveView('builder')}
              aria-current={activeView === 'builder' ? 'page' : undefined}
              className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-2 transition whitespace-nowrap ${
                activeView === 'builder'
                  ? 'bg-[#E6DEF2] text-[#2D3142] shadow-sm'
                  : 'text-[#2D3142] hover:bg-[#F4F1FA]'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>Pembuat Form</span>
            </button>

            <button
              onClick={() => setActiveView('responder')}
              aria-current={activeView === 'responder' ? 'page' : undefined}
              className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-2 transition whitespace-nowrap ${
                activeView === 'responder'
                  ? 'bg-[#A8DECF] text-[#2D3142] shadow-sm'
                  : 'text-[#2D3142] hover:bg-[#F4F1FA]'
              }`}
            >
              <Eye className="w-4 h-4" />
              <span>Isi Form (Responden)</span>
            </button>

            <button
              onClick={() => setActiveView('form-analytics')}
              aria-current={activeView === 'form-analytics' ? 'page' : undefined}
              className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-2 transition whitespace-nowrap ${
                activeView === 'form-analytics'
                  ? 'bg-[#E6DEF2] text-[#2D3142] shadow-sm'
                  : 'text-[#2D3142] hover:bg-[#F4F1FA]'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Dasbor Analitik Form</span>
            </button>
          </nav>
        </div>

        {/* Sub-Bar Konteks Formulir Aktif (Jika sedang di Builder / Responder / Analytics) */}
        {activeView !== 'general-dashboard' && activeForm && (
          <div className="bg-slate-800/90 border-t border-slate-700/80 px-4 sm:px-6 lg:px-8 py-2">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-300">
                <button
                  onClick={() => setActiveView('general-dashboard')}
                  className="text-indigo-400 hover:underline flex items-center gap-1 font-medium"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Semua Formulir
                </button>
                <span className="text-slate-600">/</span>
                <span className="text-slate-400">Formulir Aktif:</span>
                <select
                  value={selectedFormId}
                  onChange={(e) => setSelectedFormId(e.target.value)}
                  className="bg-slate-900 text-white border border-slate-700 rounded-md px-2.5 py-1 text-xs font-medium focus:outline-none focus:border-indigo-500"
                >
                  {forms.map((f) => (
                    <option key={f.id} value={f.id}>
                      [{f.ownerCategory}] {f.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-slate-400 hidden md:inline">
                  Pemilik: <strong className="text-slate-200">{activeForm.ownerEntity}</strong> ({activeForm.ownerSubUnit})
                </span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 font-medium">
                  {responses.filter((r) => r.formId === activeForm.id).length} Respons Tersimpan
                </span>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* TOAST NOTIFICATION */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md animate-bounce">
          <div
            className={`flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border ${
              toast.type === 'error'
                ? 'bg-rose-950 text-rose-100 border-rose-700'
                : 'bg-slate-900 text-white border-indigo-500'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            )}
            <span className="text-sm font-medium">{toast.message}</span>
            <button onClick={() => setToast(null)} className="text-slate-400 hover:text-white ml-2">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* KONTEN UTAMA BERDASARKAN VIEW */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeView === 'general-dashboard' && (
          <GeneralAccountDashboard
            forms={forms}
            responses={responses}
            ownerFilter={ownerFilter}
            setOwnerFilter={setOwnerFilter}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            onCreateNewForm={handleCreateNewForm}
            onOpenBuilder={openBuilderForForm}
            onOpenResponder={openResponderForForm}
            onOpenAnalytics={openAnalyticsForForm}
            onSimulateResponses={handleSimulateResponses}
            onDuplicateForm={handleDuplicateForm}
            onDeleteForm={handleDeleteForm}
          />
        )}

        {activeView === 'builder' && activeForm && (
          <DynamicFormBuilder
            form={activeForm}
            onUpdateForm={(updatedForm) => {
              setForms((prev) => prev.map((f) => (f.id === updatedForm.id ? updatedForm : f)));
            }}
            onOpenResponder={() => setActiveView('responder')}
            onOpenAnalytics={() => setActiveView('form-analytics')}
            showToast={showToast}
          />
        )}

        {activeView === 'responder' && activeForm && (
          <DynamicFormResponder
            form={activeForm}
            onSubmitResponse={(newResponse) => {
              setResponses((prev) => [newResponse, ...prev]);
              showToast('Respons Anda berhasil disimpan ke Database Dinamis!');
            }}
            onOpenAnalytics={() => setActiveView('form-analytics')}
            onOpenBuilder={() => setActiveView('builder')}
          />
        )}

        {activeView === 'form-analytics' && activeForm && (
          <PerFormAnalyticsDashboard
            form={activeForm}
            formResponses={responses.filter((r) => r.formId === activeForm.id)}
            onSimulateResponses={() => handleSimulateResponses(activeForm.id, 5)}
            onDeleteResponse={(respId) => {
              setResponses((prev) => prev.filter((r) => r.id !== respId));
              showToast('1 baris data respons telah dihapus dari database.');
            }}
            onOpenResponder={() => setActiveView('responder')}
            onOpenBuilder={() => setActiveView('builder')}
            showToast={showToast}
          />
        )}
      </main>

      <footer className="mt-12 border-t border-[#2D3142] bg-[#2D3142] px-4 py-5 text-xs text-[#F4F1FA] sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <img src="/brand/teman-dinamis-footer.svg" alt="Teman Dinamis — Pemerintah Kota Depok" width="210" height="55" />
          <p>
            <strong>{forms.length}</strong> formulir &bull; <strong>{responses.length}</strong> respons
          </p>
        </div>
      </footer>
    </div>
  );
}

// ============================================================================
// 1. KOMPONEN DASBOR ANALITIK UMUM (TINGKAT AKUN PEMILIK MULTI-ENTITAS)
// ============================================================================

function GeneralAccountDashboard({
  forms,
  responses,
  ownerFilter,
  setOwnerFilter,
  statusFilter,
  setStatusFilter,
  searchQuery,
  setSearchQuery,
  onCreateNewForm,
  onOpenBuilder,
  onOpenResponder,
  onOpenAnalytics,
  onSimulateResponses,
  onDuplicateForm,
  onDeleteForm
}) {
  // Daftar form yang terfilter
  const filteredForms = useMemo(() => {
    return forms.filter((form) => {
      const matchOwner = ownerFilter === 'Semua' || form.ownerCategory === ownerFilter;
      const matchStatus = statusFilter === 'Semua' || form.status === statusFilter;
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        form.title.toLowerCase().includes(q) ||
        form.ownerEntity.toLowerCase().includes(q) ||
        form.ownerSubUnit.toLowerCase().includes(q) ||
        form.ownerPic.toLowerCase().includes(q) ||
        form.code.toLowerCase().includes(q);
      return matchOwner && matchStatus && matchSearch;
    });
  }, [forms, ownerFilter, statusFilter, searchQuery]);

  // Statistik KPI Tingkat Akun
  const kpiStats = useMemo(() => {
    const filteredIds = new Set(filteredForms.map((f) => f.id));
    const relevantResponses = responses.filter((r) => filteredIds.has(r.formId));
    const uniqueEntities = new Set(filteredForms.map((f) => `${f.ownerEntity}-${f.ownerSubUnit}`));
    const totalFields = filteredForms.reduce((acc, f) => acc + f.fields.length, 0);
    const avgResponses = filteredForms.length > 0 ? (relevantResponses.length / filteredForms.length).toFixed(1) : 0;

    return {
      totalForms: filteredForms.length,
      totalResponses: relevantResponses.length,
      avgResponses,
      activeEntities: uniqueEntities.size,
      totalFields
    };
  }, [filteredForms, responses]);

  // Data Distribusi per Kategori Pemilik
  const categoryBreakdown = useMemo(() => {
    return OWNER_CATEGORIES.map((cat) => {
      const catForms = forms.filter((f) => f.ownerCategory === cat.id);
      const catFormIds = new Set(catForms.map((f) => f.id));
      const catResponses = responses.filter((r) => catFormIds.has(r.formId));
      return {
        ...cat,
        formCount: catForms.length,
        responseCount: catResponses.length,
        percentage: responses.length > 0 ? Math.round((catResponses.length / responses.length) * 100) : 0
      };
    });
  }, [forms, responses]);

  // Maksimum respons untuk skala bar chart
  const maxFormResponses = useMemo(() => {
    const counts = forms.map((f) => responses.filter((r) => r.formId === f.id).length);
    return Math.max(...counts, 1);
  }, [forms, responses]);

  return (
    <div className="space-y-6">
      {/* BANNER ATAS & TOMBOL BUAT FORM */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white shadow-lg border border-indigo-500/20 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 text-xs font-medium">
            <ShieldCheck className="w-4 h-4" /> Manajer Akun Multi-Entitas & Analitik Lintas Formulir
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Dasbor Analitik Umum Akun Pemilik</h2>
          <p className="text-slate-300 text-sm max-w-3xl">
            Pantau performa seluruh formulir dinamis lintas kategori pemilik (Pribadi, Perusahaan, Instansi Pemerintah, Unit Kerja, dan Organisasi), kelola struktur isian, serta analisis database kiriman secara real-time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            onClick={onCreateNewForm}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm flex items-center gap-2 shadow-md transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Formulir Dinamis Baru</span>
          </button>
        </div>
      </div>

      {/* FILTER CEPAT KATEGORI PEMILIK (MULTI-ENTITAS) */}
      <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-indigo-600" /> Filter Kategori Akun Pemilik Form
          </span>
          {ownerFilter !== 'Semua' && (
            <button
              onClick={() => setOwnerFilter('Semua')}
              className="text-xs text-indigo-600 hover:underline font-medium"
            >
              Tampilkan Semua Entitas
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <button
            onClick={() => setOwnerFilter('Semua')}
            className={`p-3 rounded-xl border text-left transition flex flex-col justify-between ${
              ownerFilter === 'Semua'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <FolderKanban className="w-4 h-4" />
              <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-black/10">
                {forms.length} Form
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xs font-bold">Semua Entitas</div>
              <div className={`text-[11px] ${ownerFilter === 'Semua' ? 'text-indigo-200' : 'text-slate-500'}`}>
                {responses.length} Total Respons
              </div>
            </div>
          </button>

          {categoryBreakdown.map((cat) => {
            const IconComp = cat.icon;
            const isSelected = ownerFilter === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setOwnerFilter(cat.id)}
                className={`p-3 rounded-xl border text-left transition flex flex-col justify-between ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <IconComp className={`w-4 h-4 ${isSelected ? 'text-white' : 'text-indigo-600'}`} />
                  <span
                    className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                      isSelected ? 'bg-black/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {cat.formCount} Form
                  </span>
                </div>
                <div className="mt-2">
                  <div className="text-xs font-bold truncate">{cat.id}</div>
                  <div className={`text-[11px] ${isSelected ? 'text-indigo-200' : 'text-slate-500'}`}>
                    {cat.responseCount} Respons ({cat.percentage}%)
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* KARTU KPI RINGKASAN AKUN */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Total Formulir Dinamis</p>
            <p className="text-3xl font-extrabold text-slate-900 mt-1">{kpiStats.totalForms}</p>
            <p className="text-xs text-slate-500 mt-1">
              Mencakup <strong>{kpiStats.totalFields}</strong> komponen isian dinamis
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <FileText className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Total Respons Masuk</p>
            <p className="text-3xl font-extrabold text-emerald-600 mt-1">{kpiStats.totalResponses}</p>
            <p className="text-xs text-slate-500 mt-1">
              Tersimpan pada Database Dokumen Dinamis
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Database className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Rata-rata Respons / Form</p>
            <p className="text-3xl font-extrabold text-blue-600 mt-1">{kpiStats.avgResponses}</p>
            <p className="text-xs text-slate-500 mt-1">
              Tingkat partisipasi responden aktif
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <TrendingUp className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Entitas / Unit Kerja Aktif</p>
            <p className="text-3xl font-extrabold text-purple-600 mt-1">{kpiStats.activeEntities}</p>
            <p className="text-xs text-slate-500 mt-1">
              Instansi, Perusahaan, & Divisi Pemilik
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
            <Landmark className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* GRAFIK ANALITIK LINTAS FORMULIR & DISTRIBUSI PEMILIK */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Grafik Perbandingan Jumlah Responden Antar Formulir */}
        <div className="lg:col-span-7 bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-slate-800 text-base flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-indigo-600" />
                  Perbandingan Jumlah Responden Antar Formulir
                </h3>
                <p className="text-xs text-slate-500">
                  Klik pada salah satu baris grafik untuk membuka Dasbor Analitik Spesifik Form
                </p>
              </div>
            </div>

            <div className="space-y-4 mt-2">
              {filteredForms.map((form) => {
                const count = responses.filter((r) => r.formId === form.id).length;
                const widthPct = Math.max(8, Math.round((count / maxFormResponses) * 100));
                const catObj = OWNER_CATEGORIES.find((c) => c.id === form.ownerCategory);
                return (
                  <div
                    key={form.id}
                    onClick={() => onOpenAnalytics(form.id)}
                    className="group p-3 rounded-xl border border-slate-100 hover:border-indigo-200 hover:bg-indigo-50/30 transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                      <div className="font-semibold text-slate-800 group-hover:text-indigo-700 truncate">
                        {form.title}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${catObj?.color}`}>
                          {form.ownerCategory}
                        </span>
                        <span className="font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                          {count} Respons
                        </span>
                      </div>
                    </div>
                    <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: catObj?.barColor || '#4f46e5'
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                      <span>{form.ownerEntity} &bull; {form.ownerSubUnit}</span>
                      <span className="text-indigo-600 font-medium opacity-0 group-hover:opacity-100 transition">
                        Lihat Analitik Detail &rarr;
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Distribusi Kategori Pemilik Form */}
        <div className="lg:col-span-5 bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="font-bold text-slate-800 text-base flex items-center gap-2 mb-1">
              <PieChart className="w-5 h-5 text-indigo-600" />
              Distribusi Berdasarkan Kategori Pemilik
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Proporsi volume pengumpulan data berdasarkan atribut entitas pemilik form
            </p>

            {/* Stacked Progress Bar Multi-Kategori */}
            <div className="h-5 w-full rounded-full bg-slate-100 overflow-hidden flex mb-5 shadow-inner">
              {categoryBreakdown.map((cat) =>
                cat.responseCount > 0 ? (
                  <div
                    key={cat.id}
                    style={{
                      width: `${Math.max(5, cat.percentage)}%`,
                      backgroundColor: cat.barColor
                    }}
                    title={`${cat.label}: ${cat.responseCount} Respons (${cat.percentage}%)`}
                    className="h-full transition-all duration-500 first:rounded-l-full last:rounded-r-full"
                  />
                ) : null
              )}
            </div>

            <div className="space-y-3">
              {categoryBreakdown.map((cat) => {
                const IconComp = cat.icon;
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200/70 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: cat.barColor }}
                      />
                      <IconComp className="w-4 h-4 text-slate-500" />
                      <div>
                        <div className="font-semibold text-slate-800">{cat.label}</div>
                        <div className="text-[11px] text-slate-400">{cat.formCount} Formulir Terdaftar</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-slate-800">{cat.responseCount} Respons</div>
                      <div className="text-[11px] text-slate-500">{cat.percentage}% dari total</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* DAFTAR FORMULIR & PANEL KONTROL CEPAT */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h3 className="font-bold text-slate-800 text-lg">Daftar Formulir Dinamis & Atribut Pemilik</h3>
            <p className="text-xs text-slate-500">
              Kelola skema pertanyaan, uji pengisian responden, simulasi data, atau buka dasbor analitik per form
            </p>
          </div>

          {/* Pencarian & Filter Status */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul, instansi, PIC, kode..."
                className="pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs w-64 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white font-medium text-slate-700 focus:outline-none focus:border-indigo-500"
            >
              <option value="Semua">Semua Status</option>
              <option value="Aktif">Status: Aktif</option>
              <option value="Ditutup">Status: Ditutup</option>
            </select>
          </div>
        </div>

        {/* Daftar Kartu Formulir */}
        <div className="divide-y divide-slate-200">
          {filteredForms.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">Tidak ada formulir yang sesuai dengan filter pencarian</p>
              <p className="text-xs mt-1">Coba ubah filter Kategori Pemilik atau buat formulir dinamis baru.</p>
            </div>
          ) : (
            filteredForms.map((form) => {
              const formRespCount = responses.filter((r) => r.formId === form.id).length;
              const catObj = OWNER_CATEGORIES.find((c) => c.id === form.ownerCategory);
              const CatIcon = catObj?.icon || Building2;

              return (
                <div key={form.id} className="p-5 hover:bg-slate-50/80 transition flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div className="space-y-2 max-w-3xl">
                    {/* Baris Badge Metadata Pemilik */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${catObj?.color}`}>
                        <CatIcon className="w-3.5 h-3.5" />
                        {form.ownerCategory}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[11px] border border-slate-200">
                        {form.code}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          form.status === 'Aktif'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        &bull; {form.status}
                      </span>
                      <span className="text-xs text-slate-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Dibuat {form.createdAt}
                      </span>
                    </div>

                    {/* Judul & Deskripsi */}
                    <div>
                      <h4
                        onClick={() => onOpenAnalytics(form.id)}
                        className="text-base font-bold text-slate-900 hover:text-indigo-600 cursor-pointer transition"
                      >
                        {form.title}
                      </h4>
                      <p className="text-xs text-slate-500 line-clamp-2 mt-0.5">{form.description}</p>
                    </div>

                    {/* Detail Atribut Pemilik (Instansi, Sub-Unit, PIC, Komponen) */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-1">
                      <div>
                        <span className="text-slate-400">Entitas/Instansi:</span>{' '}
                        <strong className="text-slate-800">{form.ownerEntity}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400">Unit Kerja/Divisi:</span>{' '}
                        <strong className="text-slate-700">{form.ownerSubUnit}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400">PIC Pembuat:</span>{' '}
                        <strong className="text-slate-700">{form.ownerPic}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400">Struktur:</span>{' '}
                        <strong className="text-indigo-600">{form.fields.length} Field Dinamis</strong>
                      </div>
                    </div>
                  </div>

                  {/* Panel Kanan: Jumlah Respons & Tombol Aksi */}
                  <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-3 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className="text-2xl font-extrabold text-slate-900">{formRespCount}</span>
                        <span className="text-xs text-slate-500 block">Respons Masuk</span>
                      </div>
                      <div className="h-8 w-px bg-slate-200 hidden sm:block" />
                      <button
                        onClick={() => onSimulateResponses(form.id, 5)}
                        title="Generate 5 data respons realistis secara otomatis untuk menguji grafik analitik"
                        className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                        <span>+5 Dummy</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => onOpenResponder(form.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Form</span>
                      </button>

                      <button
                        onClick={() => onOpenBuilder(form.id)}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Edit Struktur</span>
                      </button>

                      <button
                        onClick={() => onOpenAnalytics(form.id)}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Analitik & Database</span>
                      </button>

                      <button
                        onClick={() => onDuplicateForm(form)}
                        title="Duplikat Formulir"
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => onDeleteForm(form.id)}
                        title="Hapus Formulir"
                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. KOMPONEN PEMBUAT FORMULIR DINAMIS (DYNAMIC FORM BUILDER)
// ============================================================================

function DynamicFormBuilder({ form, onUpdateForm, onOpenResponder, onOpenAnalytics, showToast }) {
  const [selectedFieldId, setSelectedFieldId] = useState(form.fields[0]?.id || null);
  const [showSchemaModal, setShowSchemaModal] = useState(false);

  // Update metadata form
  const handleMetaChange = (key, value) => {
    onUpdateForm({
      ...form,
      [key]: value
    });
  };

  // Tambah komponen isian baru
  const handleAddField = (fieldType = 'text') => {
    const typeInfo = FIELD_TYPES.find((t) => t.type === fieldType) || FIELD_TYPES[0];
    const newField = {
      id: `fld_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      label: `Pertanyaan ${typeInfo.label.split(' (')[0]} Baru`,
      type: fieldType,
      required: true,
      validationFormat: 'none',
      placeholder: fieldType === 'text' || fieldType === 'textarea' ? 'Ketik jawaban Anda di sini...' : '',
      options: typeInfo.hasOptions ? ['Pilihan Opsi 1', 'Pilihan Opsi 2', 'Pilihan Opsi 3'] : []
    };

    const updatedFields = [...form.fields, newField];
    onUpdateForm({ ...form, fields: updatedFields });
    setSelectedFieldId(newField.id);
    showToast(`Komponen "${typeInfo.label}" berhasil ditambahkan ke form.`);
  };

  // Update properti field tertentu
  const handleFieldChange = (fieldId, key, value) => {
    const updatedFields = form.fields.map((f) => {
      if (f.id !== fieldId) return f;
      const updated = { ...f, [key]: value };
      // Jika ganti tipe ke select/radio/checkbox dan belum ada opsi, beri opsi default
      const typeMeta = FIELD_TYPES.find((t) => t.type === updated.type);
      if (typeMeta?.hasOptions && (!updated.options || updated.options.length === 0)) {
        updated.options = ['Opsi 1', 'Opsi 2', 'Opsi 3'];
      }
      return updated;
    });
    onUpdateForm({ ...form, fields: updatedFields });
  };

  // Geser urutan field (Naik / Turun)
  const handleMoveField = (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= form.fields.length) return;
    const updatedFields = [...form.fields];
    const temp = updatedFields[index];
    updatedFields[index] = updatedFields[targetIndex];
    updatedFields[targetIndex] = temp;
    onUpdateForm({ ...form, fields: updatedFields });
  };

  // Hapus field
  const handleDeleteField = (fieldId) => {
    if (form.fields.length <= 1) {
      showToast('Formulir harus memiliki minimal 1 komponen pertanyaan.', 'error');
      return;
    }
    const updatedFields = form.fields.filter((f) => f.id !== fieldId);
    onUpdateForm({ ...form, fields: updatedFields });
    if (selectedFieldId === fieldId) {
      setSelectedFieldId(updatedFields[0]?.id || null);
    }
    showToast('Komponen isian telah dihapus.');
  };

  // Tambah opsi pada Radio / Checkbox / Combo Box
  const handleAddOption = (fieldId) => {
    const target = form.fields.find((f) => f.id === fieldId);
    if (!target) return;
    const nextNum = (target.options?.length || 0) + 1;
    handleFieldChange(fieldId, 'options', [...(target.options || []), `Opsi Pilihan ${nextNum}`]);
  };

  // Edit teks opsi
  const handleOptionTextChange = (fieldId, optIndex, newText) => {
    const target = form.fields.find((f) => f.id === fieldId);
    if (!target) return;
    const updatedOpts = target.options.map((opt, idx) => (idx === optIndex ? newText : opt));
    handleFieldChange(fieldId, 'options', updatedOpts);
  };

  // Hapus opsi
  const handleRemoveOption = (fieldId, optIndex) => {
    const target = form.fields.find((f) => f.id === fieldId);
    if (!target || target.options.length <= 1) {
      showToast('Minimal harus terdapat 1 pilihan opsi.', 'error');
      return;
    }
    const updatedOpts = target.options.filter((_, idx) => idx !== optIndex);
    handleFieldChange(fieldId, 'options', updatedOpts);
  };

  return (
    <div className="space-y-6">
      {/* HEADER BUILDER */}
      <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-700">
              Mode Perancang Skema (Form Builder)
            </span>
            <span className="text-xs text-slate-400 font-mono">ID: {form.id}</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 mt-1">
            Konfigurasi Metadata, Atribut Pemilik, & Parameter Komponen Isian
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setShowSchemaModal(true)}
            className="px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Code2 className="w-4 h-4 text-indigo-600" />
            <span>Lihat JSON Skema Form</span>
          </button>

          <button
            onClick={onOpenResponder}
            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            <span>Uji Isi Formulir</span>
          </button>

          <button
            onClick={onOpenAnalytics}
            className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
          >
            <BarChart3 className="w-4 h-4" />
            <span>Lihat Dasbor Analitik</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* KOLOM KIRI (4 Kolom): PENGATURAN METADATA & PALET KOMPONEN */}
        <div className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
          {/* Card Metadata & Atribut Pemilik Form */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
              <span className="font-bold text-sm flex items-center gap-2">
                <Landmark className="w-4 h-4 text-indigo-400" />
                Metadata & Atribut Pemilik Form
              </span>
            </div>

            <div className="p-4 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Judul Formulir</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => handleMetaChange('title', e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Kode Dokumen Form</label>
                  <input
                    type="text"
                    value={form.code}
                    onChange={(e) => handleMetaChange('code', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-800 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status Formulir</label>
                  <select
                    value={form.status}
                    onChange={(e) => handleMetaChange('status', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="Aktif">Aktif (Menerima Respons)</option>
                    <option value="Ditutup">Ditutup Sementara</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Deskripsi / Instruksi Formulir</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => handleMetaChange('description', e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-700 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="pt-2 border-t border-slate-200">
                <label className="block font-bold text-indigo-900 mb-1">Kategori Akun Pemilik Form</label>
                <select
                  value={form.ownerCategory}
                  onChange={(e) => handleMetaChange('ownerCategory', e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-indigo-300 bg-indigo-50/50 font-semibold text-indigo-950 focus:outline-none focus:border-indigo-600"
                >
                  {OWNER_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Entitas / Instansi / Perusahaan / Pribadi
                </label>
                <input
                  type="text"
                  value={form.ownerEntity}
                  onChange={(e) => handleMetaChange('ownerEntity', e.target.value)}
                  placeholder="Contoh: Kementerian / PT / Organisasi..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-800 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Unit Kerja / Divisi</label>
                  <input
                    type="text"
                    value={form.ownerSubUnit}
                    onChange={(e) => handleMetaChange('ownerSubUnit', e.target.value)}
                    placeholder="Sub-unit / Divisi"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-800 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nama PIC Pembuat</label>
                  <input
                    type="text"
                    value={form.ownerPic}
                    onChange={(e) => handleMetaChange('ownerPic', e.target.value)}
                    placeholder="Nama Penanggung Jawab"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-800 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Card Palet Tambah Komponen Isian */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4">
            <h3 className="font-bold text-slate-800 text-sm mb-1 flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-600" />
              Tambah Komponen Isian Dinamis
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              Klik jenis input di bawah untuk menambahkan ke dalam struktur formulir:
            </p>
            <div className="grid grid-cols-2 gap-2">
              {FIELD_TYPES.map((ft) => {
                const IconComp = ft.icon;
                return (
                  <button
                    key={ft.type}
                    onClick={() => handleAddField(ft.type)}
                    className="p-2.5 rounded-lg border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/60 text-left transition flex items-center gap-2 group cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-md bg-slate-100 group-hover:bg-indigo-600 group-hover:text-white text-slate-600 flex items-center justify-center shrink-0 transition">
                      <IconComp className="w-4 h-4" />
                    </div>
                    <div className="text-[11px] font-semibold text-slate-700 group-hover:text-indigo-950 leading-tight">
                      {ft.label.split(' (')[0]}
                      <span className="block text-[10px] font-normal text-slate-400">
                        {ft.label.includes('(') ? `(${ft.label.split(' (')[1]}` : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* KOLOM KANAN (8 Kolom): DAFTAR EDITOR PERTANYAAN / FIELD DINAMIS */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-indigo-950 text-white rounded-xl p-4 flex items-center justify-between">
            <div>
              <span className="text-xs uppercase tracking-wider text-indigo-300 font-semibold">
                Struktur Komponen Formulir ({form.fields.length} Isian)
              </span>
              <h3 className="font-bold text-base mt-0.5">{form.title}</h3>
            </div>
            <button
              onClick={() => handleAddField('text')}
              className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah Field
            </button>
          </div>

          {form.fields.map((field, index) => {
            const isSelected = selectedFieldId === field.id;
            const typeMeta = FIELD_TYPES.find((t) => t.type === field.type) || FIELD_TYPES[0];
            const FieldIcon = typeMeta.icon;

            return (
              <div
                key={field.id}
                onClick={() => setSelectedFieldId(field.id)}
                className={`bg-white rounded-xl border transition shadow-sm overflow-hidden ${
                  isSelected
                    ? 'border-indigo-500 ring-2 ring-indigo-500/15'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Bar Atas Komponen */}
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">
                      {index + 1}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white border border-slate-200 text-xs font-semibold text-slate-700">
                      <FieldIcon className="w-3.5 h-3.5 text-indigo-600" />
                      {typeMeta.label}
                    </span>
                    {field.required && (
                      <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-semibold">
                        Wajib Diisi *
                      </span>
                    )}
                    {field.validationFormat && field.validationFormat !== 'none' && (
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-semibold">
                        Format: {field.validationFormat.toUpperCase()}
                      </span>
                    )}
                  </div>

                  {/* Kontrol Urutan & Hapus */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveField(index, -1);
                      }}
                      title="Geser Naik"
                      className="p-1.5 rounded hover:bg-slate-200 text-slate-600 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === form.fields.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveField(index, 1);
                      }}
                      title="Geser Turun"
                      className="p-1.5 rounded hover:bg-slate-200 text-slate-600 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteField(field.id);
                      }}
                      title="Hapus Komponen"
                      className="p-1.5 rounded hover:bg-rose-100 text-rose-600 ml-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Body Editor Parameter Komponen */}
                <div className="p-4 space-y-4 text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    {/* Judul Isian / Pertanyaan */}
                    <div className="md:col-span-7">
                      <label className="block font-semibold text-slate-700 mb-1">
                        Judul Isian / Pertanyaan
                      </label>
                      <input
                        type="text"
                        value={field.label}
                        onChange={(e) => handleFieldChange(field.id, 'label', e.target.value)}
                        placeholder="Masukkan pertanyaan..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    {/* Tipe Komponen */}
                    <div className="md:col-span-5">
                      <label className="block font-semibold text-slate-700 mb-1">
                        Bentuk Komponen Isian
                      </label>
                      <select
                        value={field.type}
                        onChange={(e) => handleFieldChange(field.id, 'type', e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
                      >
                        {FIELD_TYPES.map((ft) => (
                          <option key={ft.type} value={ft.type}>
                            {ft.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Baris Parameter Validasi, Placeholder, dan Wajib Diisi */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center bg-slate-50/80 p-3 rounded-lg border border-slate-200/80">
                    {/* Placeholder / Teks Bantuan */}
                    <div className="md:col-span-5">
                      <label className="block font-semibold text-slate-600 mb-1">
                        Teks Panduan / Placeholder
                      </label>
                      <input
                        type="text"
                        value={field.placeholder || ''}
                        onChange={(e) => handleFieldChange(field.id, 'placeholder', e.target.value)}
                        placeholder="Contoh pengisian..."
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-700 focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    {/* Format Validasi Khusus (Untuk Text Field) */}
                    <div className="md:col-span-4">
                      <label className="block font-semibold text-slate-600 mb-1">
                        Parameter Format Isian
                      </label>
                      <select
                        value={field.validationFormat || 'none'}
                        disabled={field.type !== 'text'}
                        onChange={(e) => handleFieldChange(field.id, 'validationFormat', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-700 disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:border-indigo-500"
                      >
                        {VALIDATION_FORMATS.map((vf) => (
                          <option key={vf.value} value={vf.value}>
                            {vf.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Toggle Wajib Diisi */}
                    <div className="md:col-span-3 flex items-center justify-end pt-4 md:pt-0">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) => handleFieldChange(field.id, 'required', e.target.checked)}
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="font-bold text-slate-700">Wajib Diisi</span>
                      </label>
                    </div>
                  </div>

                  {/* Editor Opsi Dinamis (Khusus Combo Box, Radio Button, Check Box) */}
                  {typeMeta.hasOptions && (
                    <div className="border-t border-slate-200 pt-3">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-bold text-slate-700 flex items-center gap-1.5">
                          Daftar Pilihan Opsi ({field.options?.length || 0} Opsi)
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAddOption(field.id)}
                          className="px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-xs flex items-center gap-1 transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Tambah Opsi
                        </button>
                      </div>

                      <div className="space-y-2">
                        {(field.options || []).map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <span className="text-slate-400 font-mono text-[11px] w-5 text-right">
                              {optIdx + 1}.
                            </span>
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => handleOptionTextChange(field.id, optIdx, e.target.value)}
                              className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-800 focus:outline-none focus:border-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveOption(field.id, optIdx)}
                              className="p-1.5 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* MODAL INSPEKSI SKEMA JSON FORMULIR */}
      {showSchemaModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Code2 className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-sm">Struktur JSON Skema Formulir Dinamis</h3>
              </div>
              <button
                onClick={() => setShowSchemaModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto bg-slate-950 text-emerald-300 font-mono text-xs flex-1">
              <pre>{JSON.stringify(form, null, 2)}</pre>
            </div>
            <div className="px-5 py-3 bg-slate-100 border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setShowSchemaModal(false)}
                className="px-4 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 3. MODE PENGISIAN FORMULIR (RESPONDER VIEW) & PENYIMPANAN DATABASE DINAMIS
// ============================================================================

function DynamicFormResponder({ form, onSubmitResponse, onOpenAnalytics, onOpenBuilder }) {
  const [answers, setAnswers] = useState({});
  const [errors, setErrors] = useState({});
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [lastSubmittedDoc, setLastSubmittedDoc] = useState(null);

  const catObj = OWNER_CATEGORIES.find((c) => c.id === form.ownerCategory);

  // Isi nilai input
  const handleValueChange = (fieldId, value) => {
    setAnswers((prev) => ({ ...prev, [fieldId]: value }));
    if (errors[fieldId]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[fieldId];
        return copy;
      });
    }
  };

  // Toggle nilai untuk Check Box (Pilihan Ganda)
  const handleCheckboxToggle = (fieldId, optionValue) => {
    const currentArr = Array.isArray(answers[fieldId]) ? answers[fieldId] : [];
    const exists = currentArr.includes(optionValue);
    const nextArr = exists
      ? currentArr.filter((item) => item !== optionValue)
      : [...currentArr, optionValue];
    handleValueChange(fieldId, nextArr);
  };

  // Fitur Isi Otomatis Contoh Valid (Memudahkan Pengujian Cepat)
  const handleAutoFillValidSample = () => {
    const sampleAnswers = {};
    form.fields.forEach((field, idx) => {
      sampleAnswers[field.id] = generateDummyAnswerForField(field, idx);
    });
    setAnswers(sampleAnswers);
    setErrors({});
  };

  // Validasi dan Submit ke Database Dinamis
  const handleSubmit = (e) => {
    e.preventDefault();
    if (form.status !== 'Aktif') return;

    const newErrors = {};
    form.fields.forEach((field) => {
      const err = validateFieldValue(field, answers[field.id]);
      if (err) {
        newErrors[field.id] = err;
      }
    });

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    const now = new Date();
    const timestamp = `${now.toISOString().slice(0, 10)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const newDoc = {
      id: `resp-${Date.now().toString().slice(-5)}`,
      formId: form.id,
      submittedAt: timestamp,
      answers
    };

    onSubmitResponse(newDoc);
    setLastSubmittedDoc(newDoc);
    setIsSubmitted(true);
  };

  const handleResetForm = () => {
    setAnswers({});
    setErrors({});
    setIsSubmitted(false);
    setLastSubmittedDoc(null);
  };

  if (isSubmitted && lastSubmittedDoc) {
    return (
      <div className="max-w-2xl mx-auto my-8 bg-white rounded-2xl border border-emerald-200 shadow-lg overflow-hidden">
        <div className="bg-emerald-600 p-6 text-white text-center">
          <CheckCircle2 className="w-14 h-14 mx-auto mb-2 text-emerald-100" />
          <h2 className="text-2xl font-bold">Respons Berhasil Dikirim & Tersimpan!</h2>
          <p className="text-emerald-100 text-sm mt-1">
            Data Anda telah divalidasi dan masuk ke Database Dinamis untuk formulir <strong>{form.title}</strong>.
          </p>
        </div>

        <div className="p-6 space-y-4">
          <div className="bg-slate-900 text-emerald-300 p-4 rounded-xl font-mono text-xs overflow-x-auto">
            <div className="text-slate-400 mb-1 font-sans font-semibold">
              Dokumen JSON yang Tersimpan di Database Dinamis (ID: {lastSubmittedDoc.id}):
            </div>
            <pre>{JSON.stringify(lastSubmittedDoc, null, 2)}</pre>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={handleResetForm}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs flex items-center gap-2 transition cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Kirim Respons Lainnya</span>
            </button>

            <button
              onClick={onOpenAnalytics}
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center gap-2 shadow-md transition cursor-pointer"
            >
              <BarChart3 className="w-4 h-4" />
              <span>Lihat Hasil di Dasbor Analitik Form</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Toolbar Pratinjau Responden */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-amber-900">
          <Eye className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Mode Pengisian Responden (Live Form):</strong> Setiap respons yang dikirim langsung memperbarui grafik pada Dasbor Analitik.
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAutoFillValidSample}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Isi Otomatis Contoh Valid</span>
          </button>
          <button
            type="button"
            onClick={onOpenBuilder}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-amber-300 font-semibold transition cursor-pointer"
          >
            Edit Form
          </button>
        </div>
      </div>

      {/* KARTU KEPALA FORMULIR & ATRIBUT PEMILIK */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="h-3 bg-gradient-to-r from-indigo-600 via-blue-600 to-emerald-500" />
        <div className="p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${catObj?.color}`}>
              Kategori Pemilik: {form.ownerCategory}
            </span>
            <span className="font-mono text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded">
              Kode: {form.code}
            </span>
          </div>

          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">{form.title}</h1>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">{form.description}</p>
          </div>

          {/* Box Metadata Pemilik Form */}
          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-slate-400 block">Instansi / Perusahaan / Pemilik</span>
              <strong className="text-slate-800">{form.ownerEntity}</strong>
            </div>
            <div>
              <span className="text-slate-400 block">Unit Kerja / Divisi Pelaksana</span>
              <strong className="text-slate-800">{form.ownerSubUnit}</strong>
            </div>
            <div>
              <span className="text-slate-400 block">Penanggung Jawab (PIC)</span>
              <strong className="text-slate-800">{form.ownerPic}</strong>
            </div>
          </div>

          <div className="text-xs text-rose-600 font-medium">
            * Menunjukkan pertanyaan yang wajib diisi sesuai parameter validasi.
          </div>
        </div>
      </div>

      {/* FORMULIR DINAMIS */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {form.fields.map((field, index) => {
          const fieldError = errors[field.id];
          const val = answers[field.id];
          const formatInfo = VALIDATION_FORMATS.find((vf) => vf.value === field.validationFormat);

          return (
            <div
              key={field.id}
              className={`bg-white rounded-xl p-5 sm:p-6 border transition shadow-xs ${
                fieldError ? 'border-rose-400 bg-rose-50/20' : 'border-slate-200'
              }`}
            >
              <label className="block text-sm font-bold text-slate-900 mb-1">
                <span className="text-slate-400 mr-1.5">{index + 1}.</span>
                {field.label}
                {field.required && <span className="text-rose-600 ml-1">*</span>}
              </label>

              {/* Info Format Validasi jika ada */}
              {field.type === 'text' && field.validationFormat && field.validationFormat !== 'none' && (
                <p className="text-[11px] text-indigo-600 font-medium mb-2.5">
                  Format wajib: {formatInfo?.label} ({formatInfo?.hint})
                </p>
              )}

              <div className="mt-2">
                {/* 1. TEXT FIELD */}
                {field.type === 'text' && (
                  <input
                    type="text"
                    value={val || ''}
                    onChange={(e) => handleValueChange(field.id, e.target.value)}
                    placeholder={field.placeholder || 'Jawaban singkat Anda...'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-indigo-600 bg-white"
                  />
                )}

                {/* 2. TEXT AREA */}
                {field.type === 'textarea' && (
                  <textarea
                    rows={3}
                    value={val || ''}
                    onChange={(e) => handleValueChange(field.id, e.target.value)}
                    placeholder={field.placeholder || 'Tuliskan jawaban lengkap Anda...'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-indigo-600 bg-white"
                  />
                )}

                {/* 3. COMBO BOX / DROPDOWN */}
                {field.type === 'select' && (
                  <select
                    value={val || ''}
                    onChange={(e) => handleValueChange(field.id, e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-indigo-600"
                  >
                    <option value="">-- Pilih salah satu opsi --</option>
                    {(field.options || []).map((opt, idx) => (
                      <option key={idx} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}

                {/* 4. RADIO BUTTON */}
                {field.type === 'radio' && (
                  <div className="space-y-2">
                    {(field.options || []).map((opt, idx) => {
                      const checked = val === opt;
                      return (
                        <label
                          key={idx}
                          className={`flex items-center gap-3 p-3 rounded-xl border text-sm cursor-pointer transition ${
                            checked
                              ? 'bg-indigo-50/70 border-indigo-500 font-semibold text-indigo-950'
                              : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <input
                            type="radio"
                            name={field.id}
                            value={opt}
                            checked={checked}
                            onChange={() => handleValueChange(field.id, opt)}
                            className="w-4 h-4 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {/* 5. CHECK BOX */}
                {field.type === 'checkbox' && (
                  <div className="space-y-2">
                    {(field.options || []).map((opt, idx) => {
                      const selectedArr = Array.isArray(val) ? val : [];
                      const checked = selectedArr.includes(opt);
                      return (
                        <label
                          key={idx}
                          className={`flex items-center gap-3 p-3 rounded-xl border text-sm cursor-pointer transition ${
                            checked
                              ? 'bg-indigo-50/70 border-indigo-500 font-semibold text-indigo-950'
                              : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleCheckboxToggle(field.id, opt)}
                            className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {/* 6. NUMBER */}
                {field.type === 'number' && (
                  <input
                    type="number"
                    step="any"
                    value={val !== undefined ? val : ''}
                    onChange={(e) => handleValueChange(field.id, e.target.value)}
                    placeholder={field.placeholder || '0'}
                    className="w-full sm:w-64 px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-indigo-600 bg-white"
                  />
                )}

                {/* 7. DATE */}
                {field.type === 'date' && (
                  <input
                    type="date"
                    value={val || ''}
                    onChange={(e) => handleValueChange(field.id, e.target.value)}
                    className="w-full sm:w-64 px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-indigo-600 bg-white"
                  />
                )}

                {/* 8. RATING / SKALA 1-5 */}
                {field.type === 'rating' && (
                  <div className="pt-1">
                    <div className="flex items-center gap-2 sm:gap-4">
                      {[1, 2, 3, 4, 5].map((score) => {
                        const active = Number(val) === score;
                        return (
                          <button
                            key={score}
                            type="button"
                            onClick={() => handleValueChange(field.id, score)}
                            className={`flex-1 py-3 rounded-xl border font-bold text-sm flex flex-col items-center gap-1 transition cursor-pointer ${
                              active
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-md scale-[1.02]'
                                : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            <Star className={`w-5 h-5 ${active ? 'fill-amber-300 text-amber-300' : 'text-slate-400'}`} />
                            <span>{score}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-400 mt-1.5 px-1">
                      <span>1 — Sangat Kurang / Rendah</span>
                      <span>5 — Sangat Baik / Tinggi</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Pesan Validasi Error */}
              {fieldError && (
                <div className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{fieldError}</span>
                </div>
              )}
            </div>
          );
        })}

        {/* Tombol Kirim */}
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={handleResetForm}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer"
          >
            Kosongkan Formulir
          </button>

          <button
            type="submit"
            disabled={form.status !== 'Aktif'}
            className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-400 text-white font-bold text-sm flex items-center gap-2 shadow-lg transition cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{form.status === 'Aktif' ? 'Kirim Respons ke Database' : 'Formulir Sedang Ditutup'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

// ============================================================================
// 4. DASBOR ANALITIK SPESIFIK FORM & TABEL DATABASE DINAMIS
// ============================================================================

function PerFormAnalyticsDashboard({
  form,
  formResponses,
  onSimulateResponses,
  onDeleteResponse,
  onOpenResponder,
  onOpenBuilder,
  showToast
}) {
  // Sub-tab: 'visual-summary' | 'dynamic-database'
  const [subTab, setSubTab] = useState('visual-summary');
  const [tableSearch, setTableSearch] = useState('');
  const [inspectedDoc, setInspectedDoc] = useState(null);

  const catObj = OWNER_CATEGORIES.find((c) => c.id === form.ownerCategory);

  // Filter baris pada Tabel Database Dinamis
  const filteredRows = useMemo(() => {
    const q = tableSearch.toLowerCase().trim();
    if (!q) return formResponses;
    return formResponses.filter((row) => {
      if (row.id.toLowerCase().includes(q) || row.submittedAt.toLowerCase().includes(q)) return true;
      return Object.values(row.answers || {}).some((val) =>
        String(Array.isArray(val) ? val.join(', ') : val)
          .toLowerCase()
          .includes(q)
      );
    });
  }, [formResponses, tableSearch]);

  // Ekspor ke CSV
  const handleExportCSV = () => {
    if (formResponses.length === 0) {
      showToast('Belum ada data respons untuk diekspor.', 'error');
      return;
    }

    const headers = ['ID_Respons', 'Waktu_Kirim', ...form.fields.map((f) => `"${f.label.replace(/"/g, '""')}"`)];
    const rows = formResponses.map((r) => {
      const cells = [
        `"${r.id}"`,
        `"${r.submittedAt}"`,
        ...form.fields.map((f) => {
          const raw = r.answers?.[f.id];
          const formatted = Array.isArray(raw) ? raw.join('; ') : raw !== undefined ? String(raw) : '';
          return `"${formatted.replace(/"/g, '""')}"`;
        })
      ];
      return cells.join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Database_${form.code}_${formResponses.length}Respons.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('File CSV Database Dinamis berhasil diunduh!');
  };

  // Ekspor ke JSON
  const handleExportJSON = () => {
    const payload = {
      formMetadata: {
        id: form.id,
        code: form.code,
        title: form.title,
        ownerCategory: form.ownerCategory,
        ownerEntity: form.ownerEntity,
        ownerSubUnit: form.ownerSubUnit,
        ownerPic: form.ownerPic
      },
      totalResponses: formResponses.length,
      records: formResponses
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Database_${form.code}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('File JSON Database Dinamis berhasil diunduh!');
  };

  return (
    <div className="space-y-6">
      {/* HEADER METADATA FORM & PEMILIK */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${catObj?.color}`}>
                {form.ownerCategory}
              </span>
              <span className="font-mono text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                {form.code}
              </span>
              <span className="text-xs text-slate-400">
                &bull; Dibuat oleh <strong className="text-slate-700">{form.ownerPic}</strong>
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">{form.title}</h2>
            <p className="text-xs text-slate-500">
              Pemilik Form: <strong className="text-slate-800">{form.ownerEntity}</strong> — {form.ownerSubUnit}
            </p>
          </div>

          {/* Tombol Aksi & Simulasi */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={onSimulateResponses}
              className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-amber-600" />
              <span>Simulasi +5 Respons Dummy</span>
            </button>

            <button
              onClick={onOpenResponder}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Respons Manual</span>
            </button>

            <button
              onClick={onOpenBuilder}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>Edit Komponen Form</span>
            </button>
          </div>
        </div>

        {/* Sub-Navigasi Tab Analitik vs Tabel Database Dinamis */}
        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSubTab('visual-summary')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                subTab === 'visual-summary'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Visualisasi Analitik per Pertanyaan ({form.fields.length})</span>
            </button>

            <button
              onClick={() => setSubTab('dynamic-database')}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                subTab === 'dynamic-database'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <Database className="w-4 h-4" />
              <span>Tabel Database Dinamis ({formResponses.length} Baris Data)</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleExportCSV}
              className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Ekspor CSV</span>
            </button>
            <button
              onClick={handleExportJSON}
              className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5 text-indigo-600" />
              <span>Ekspor JSON</span>
            </button>
          </div>
        </div>
      </div>

      {/* ISI SUB-TAB 1: VISUALISASI ANALITIK OTOMATIS PER KOMPONEN */}
      {subTab === 'visual-summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {form.fields.map((field, index) => (
            <FieldAnalyticsCard
              key={field.id}
              index={index}
              field={field}
              responses={formResponses}
            />
          ))}
        </div>
      )}

      {/* ISI SUB-TAB 2: TABEL DATABASE DINAMIS (RAW TABULATION) */}
      {subTab === 'dynamic-database' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-50">
            <div>
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                <Database className="w-4 h-4 text-indigo-600" />
                Tabulasi Database Dinamis (Kolom Otomatis Menyesuaikan Skema Form)
              </h3>
              <p className="text-xs text-slate-500">
                Menampilkan {filteredRows.length} dari {formResponses.length} dokumen respons yang tersimpan
              </p>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Cari isi data di seluruh kolom..."
                className="pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-64 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-900 text-white border-b border-slate-800">
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">#</th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">ID Dokumen</th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">Waktu Submit</th>
                  {form.fields.map((field) => (
                    <th key={field.id} className="py-3 px-3 font-semibold min-w-[160px]">
                      <div className="truncate max-w-[220px]" title={field.label}>
                        {field.label}
                      </div>
                      <span className="text-[10px] font-normal text-indigo-300 uppercase">
                        {field.type}
                      </span>
                    </th>
                  ))}
                  <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={form.fields.length + 4} className="py-10 text-center text-slate-400">
                      Belum ada data respons yang cocok dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-indigo-50/40 transition">
                      <td className="py-3 px-3 font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-3 px-3 font-mono font-semibold text-indigo-700 whitespace-nowrap">
                        {row.id}
                      </td>
                      <td className="py-3 px-3 text-slate-500 whitespace-nowrap">{row.submittedAt}</td>
                      {form.fields.map((field) => {
                        const val = row.answers?.[field.id];
                        return (
                          <td key={field.id} className="py-3 px-3 text-slate-800 align-top">
                            {Array.isArray(val) ? (
                              <div className="flex flex-wrap gap-1">
                                {val.map((item, i) => (
                                  <span
                                    key={i}
                                    className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px]"
                                  >
                                    {item}
                                  </span>
                                ))}
                              </div>
                            ) : field.type === 'rating' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                                <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> {val} / 5
                              </span>
                            ) : (
                              <span className="line-clamp-2">{val !== undefined && val !== '' ? String(val) : '-'}</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => setInspectedDoc(row)}
                            title="Lihat Dokumen JSON"
                            className="p-1.5 rounded bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 transition cursor-pointer"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onDeleteResponse(row.id)}
                            title="Hapus Baris Data"
                            className="p-1.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL INSPECT DOKUMEN JSON PER BARIS */}
      {inspectedDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-400" />
                <span className="font-bold text-xs">Dokumen Database Dinamis — {inspectedDoc.id}</span>
              </div>
              <button onClick={() => setInspectedDoc(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 text-emerald-300 font-mono text-xs overflow-x-auto max-h-[70vh]">
              <pre>{JSON.stringify(inspectedDoc, null, 2)}</pre>
            </div>
            <div className="px-5 py-3 bg-slate-100 flex justify-end">
              <button
                onClick={() => setInspectedDoc(null)}
                className="px-4 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// KOMPONEN KARTU ANALITIK PER FIELD / PERTANYAAN
// ============================================================================

function FieldAnalyticsCard({ index, field, responses }) {
  const [textFilter, setTextFilter] = useState('');
  const typeMeta = FIELD_TYPES.find((t) => t.type === field.type) || FIELD_TYPES[0];
  const FieldIcon = typeMeta.icon;

  // Ekstrak seluruh jawaban valid untuk field ini
  const validValues = useMemo(() => {
    return responses
      .map((r) => r.answers?.[field.id])
      .filter((v) => v !== undefined && v !== null && v !== '');
  }, [responses, field.id]);

  // 1. Analitik untuk Pilihan (Radio, Select/Combo Box, Checkbox)
  if (field.type === 'radio' || field.type === 'select' || field.type === 'checkbox') {
    const countsMap = {};
    (field.options || []).forEach((opt) => {
      countsMap[opt] = 0;
    });

    validValues.forEach((val) => {
      if (Array.isArray(val)) {
        val.forEach((item) => {
          countsMap[item] = (countsMap[item] || 0) + 1;
        });
      } else {
        countsMap[val] = (countsMap[val] || 0) + 1;
      }
    });

    const entries = Object.entries(countsMap).map(([option, count]) => ({
      option,
      count,
      percentage: validValues.length > 0 ? Math.round((count / validValues.length) * 100) : 0
    }));

    const maxCount = Math.max(...entries.map((e) => e.count), 1);
    const topEntry = [...entries].sort((a, b) => b.count - a.count)[0];

    return (
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-xs font-semibold">
              <FieldIcon className="w-3.5 h-3.5" />
              {typeMeta.label.split(' (')[0]}
            </span>
            <span className="text-xs text-slate-400 font-medium">
              {validValues.length} Responden Menjawab
            </span>
          </div>

          <h4 className="font-bold text-slate-900 text-sm mb-4">
            {index + 1}. {field.label}
          </h4>

          <div className="space-y-3">
            {entries.map((item, idx) => {
              const barWidth = Math.max(4, Math.round((item.count / maxCount) * 100));
              const isTop = item.count > 0 && item.option === topEntry?.option;
              return (
                <div key={idx} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-medium ${isTop ? 'text-indigo-950 font-bold' : 'text-slate-700'}`}>
                      {item.option}
                      {isTop && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          Terbanyak
                        </span>
                      )}
                    </span>
                    <span className="font-bold text-slate-800 shrink-0">
                      {item.count} suara ({item.percentage}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isTop ? 'bg-indigo-600' : 'bg-indigo-400'
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 2. Analitik untuk Angka (Number) & Skala Linear (Rating 1-5)
  if (field.type === 'number' || field.type === 'rating') {
    const nums = validValues.map((v) => Number(v)).filter((n) => !isNaN(n));
    const sum = nums.reduce((a, b) => a + b, 0);
    const avg = nums.length > 0 ? (sum / nums.length).toFixed(2) : 0;
    const min = nums.length > 0 ? Math.min(...nums) : 0;
    const max = nums.length > 0 ? Math.max(...nums) : 0;

    return (
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-50 text-amber-800 text-xs font-semibold">
              <FieldIcon className="w-3.5 h-3.5" />
              {typeMeta.label.split(' (')[0]}
            </span>
            <span className="text-xs text-slate-400 font-medium">{nums.length} Data Numerik</span>
          </div>

          <h4 className="font-bold text-slate-900 text-sm mb-4">
            {index + 1}. {field.label}
          </h4>

          {/* Ringkasan Statistik Mean / Min / Max */}
          <div className="grid grid-cols-3 gap-2.5 mb-4">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <span className="text-[11px] text-slate-400 block">Rata-rata (Mean)</span>
              <span className="text-xl font-extrabold text-indigo-600">{avg}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <span className="text-[11px] text-slate-400 block">Nilai Minimum</span>
              <span className="text-xl font-extrabold text-slate-800">{min}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <span className="text-[11px] text-slate-400 block">Nilai Maksimum</span>
              <span className="text-xl font-extrabold text-emerald-600">{max}</span>
            </div>
          </div>

          {/* Distribusi Khusus Rating 1-5 */}
          {field.type === 'rating' && (
            <div className="space-y-1.5 text-xs">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = nums.filter((n) => Math.round(n) === star).length;
                const pct = nums.length > 0 ? Math.round((count / nums.length) * 100) : 0;
                return (
                  <div key={star} className="flex items-center gap-2">
                    <span className="w-12 font-semibold text-slate-700 flex items-center gap-1">
                      {star} <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    </span>
                    <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-amber-400 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-16 text-right text-slate-600 font-medium">
                      {count} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 3. Analitik untuk Text Field, Text Area, dan Tanggal
  const filteredTexts = validValues.filter((v) =>
    String(v).toLowerCase().includes(textFilter.toLowerCase().trim())
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-semibold">
            <FieldIcon className="w-3.5 h-3.5 text-indigo-600" />
            {typeMeta.label.split(' (')[0]}
          </span>
          <span className="text-xs text-slate-400 font-medium">{validValues.length} Entri Teks</span>
        </div>

        <h4 className="font-bold text-slate-900 text-sm mb-3">
          {index + 1}. {field.label}
        </h4>

        <div className="relative mb-2.5">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={textFilter}
            onChange={(e) => setTextFilter(e.target.value)}
            placeholder="Filter jawaban teks..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
          {filteredTexts.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-3 text-center">Tidak ada jawaban teks yang cocok.</p>
          ) : (
            filteredTexts.map((txt, idx) => (
              <div
                key={idx}
                className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/70 text-xs text-slate-700"
              >
                {String(txt)}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
