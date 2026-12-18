import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fieldCategories } from '../fields/registry';
import { fieldTypeDescriptions } from './BuilderGuide';
import { Icon } from './Icon';

// Metadata visual dan kata kunci pencarian untuk combobox Select2 kanonis.
// Daftar tipe tetap bersumber tunggal dari registry.json melalui fieldCategories.
const TYPE_META = {
  text_short: { icon: 'text', tone: 'lavender', tab: 'basic', kw: 'nama email nik nip hp input baris singkat short text' },
  text_long: { icon: 'list', tone: 'lavender', tab: 'basic', kw: 'paragraf uraian saran alasan komentar panjang textarea' },
  radio_group: { icon: 'radio', tone: 'mint', tab: 'basic', kw: 'pilihan tunggal radio satu opsi ganda' },
  checkbox_group: { icon: 'checkbox', tone: 'mint', tab: 'basic', kw: 'kotak centang multi banyak opsi checkbox' },
  select_combo: { icon: 'chevronDown', tone: 'mint', tab: 'basic', kw: 'dropdown daftar pilihan combo select' },
  linear_scale: { icon: 'sliders', tone: 'peach', tab: 'scale', kw: 'skala linier likert angka rentang survei' },
  rating_scale: { icon: 'star', tone: 'peach', tab: 'scale', kw: 'rating bintang nilai kepuasan skor' },
  matrix_grid: { icon: 'table', tone: 'peach', tab: 'scale', kw: 'matriks kisi grid tabel pilihan tunggal baris kolom' },
  matrix_checkbox: { icon: 'grid', tone: 'peach', tab: 'scale', kw: 'matriks centang grid tabel multi checkbox' },
  datetime_picker: { icon: 'calendar', tone: 'sky', tab: 'field', kw: 'tanggal kalender lahir kegiatan date' },
  'datetime_picker:time': { icon: 'clock', tone: 'sky', tab: 'field', kw: 'waktu jam durasi pukul time' },
  file_attachment: { icon: 'upload', tone: 'sky', tab: 'media', kw: 'unggah berkas file dokumen pdf foto lampiran clamav' },
  signature: { icon: 'pen', tone: 'rose', tab: 'media', kw: 'tanda tangan ttd daftar hadir paraf visual', badge: 'PDP Umum', badgeTone: 'pdp-general' },
  toggle: { icon: 'toggle', tone: 'mint', tab: 'basic', kw: 'sakelar ya tidak switch boolean' },
  counter: { icon: 'hash', tone: 'peach', tab: 'scale', kw: 'penghitung angka jumlah tambah kurang stepper' },
  tags: { icon: 'tag', tone: 'lavender', tab: 'basic', kw: 'tag kata kunci label chip' },
  slider: { icon: 'sliders', tone: 'peach', tab: 'scale', kw: 'penggeser rentang range slider nilai' },
  address: { icon: 'home', tone: 'rose', tab: 'field', kw: 'alamat domisili jalan rt rw kelurahan kecamatan kota', badge: 'PDP Umum', badgeTone: 'pdp-general' },
  unique_numbering: { icon: 'hash', tone: 'sky', tab: 'field', kw: 'nomor urut otomatis registrasi antrean tiket non-pii', badge: 'Otomatis', badgeTone: 'v4' },
  code_scanner: { icon: 'qr', tone: 'sky', tab: 'field', kw: 'pemindai qr barcode scan kode kamera', badge: 'Lapangan', badgeTone: 'v4' },
  gps_location: { icon: 'pin', tone: 'rose', tab: 'field', kw: 'lokasi gps koordinat peta latitude longitude', badge: 'PDP Umum', badgeTone: 'pdp-general' },
  audio: { icon: 'mic', tone: 'rose', tab: 'media', kw: 'rekaman unggah audio suara mikrofon mp3 wav', badge: 'PDP Spesifik', badgeTone: 'pdp-specific' },
  rich_text: { icon: 'file', tone: 'lavender', tab: 'basic', kw: 'rich text markdown format tebal miring daftar tautan aman' },
  number_currency: { icon: 'calculator', tone: 'peach', tab: 'scale', kw: 'angka nominal uang rupiah mata uang biaya anggaran', badge: 'Nominal', badgeTone: 'enterprise' },
};

const FILTER_TABS = [
  { id: 'all', label: 'Semua' },
  { id: 'basic', label: 'Teks & Pilihan' },
  { id: 'scale', label: 'Skala & Angka' },
  { id: 'field', label: 'Waktu & Lapangan' },
  { id: 'media', label: 'Berkas & Media' },
];

export const QUICK_ADD_TYPES = [
  'text_short',
  'text_long',
  'radio_group',
  'checkbox_group',
  'datetime_picker',
  'rating_scale',
  'signature',
  'file_attachment',
];

function groupOf(item) {
  if (item.order >= 1 && item.order <= 13) return { id: 'core', label: 'Kategori utama (13)' };
  if (item.order >= 14) return { id: 'v4', label: 'Blok lapangan & lanjutan' };
  return { id: 'enterprise', label: 'Keuangan & nominal' };
}

export function getFieldTypeMeta(id) {
  const category = fieldCategories.find((item) => item.id === id) || fieldCategories[0];
  const meta = TYPE_META[id] || { icon: 'file', tone: 'lavender', tab: 'basic', kw: '' };
  const description = fieldTypeDescriptions[id] || 'Nilai angka dan nominal dengan batas serta format yang dapat diatur.';
  return { ...category, ...meta, description, group: groupOf(category) };
}

/**
 * Combobox Select2 kanonis untuk memilih tipe pertanyaan formulir.
 * Mendukung pencarian kata kunci, tab kategori cepat, navigasi keyboard penuh,
 * dan penempatan popover adaptif tanpa library UI eksternal.
 */
export function FieldTypePicker({
  id,
  value,
  onChange,
  disabled = false,
  ariaDescribedBy,
  ariaLabel,
  placeholder = 'Pilih jenis pertanyaan…',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 380, maxHeight: 380, placement: 'bottom' });

  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  const uid = useId();
  const listboxId = uid + '-listbox';

  const items = useMemo(() => fieldCategories.map((cat) => {
    const meta = TYPE_META[cat.id] || { icon: 'file', tone: 'lavender', tab: 'basic', kw: '' };
    const description = fieldTypeDescriptions[cat.id] || 'Nilai angka dan nominal dengan batas serta format yang dapat diatur.';
    const group = groupOf(cat);
    const haystack = `${cat.label} ${description} ${meta.kw} ${group.label} ${meta.badge || ''}`.toLowerCase();
    return { ...cat, ...meta, description, group, haystack };
  }), []);

  const selected = useMemo(
    () => items.find((item) => item.id === value) || items[0],
    [items, value],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (tab !== 'all' && item.tab !== tab) return false;
      if (!needle) return true;
      return needle.split(/\s+/).every((part) => item.haystack.includes(part));
    });
  }, [items, query, tab]);

  const grouped = useMemo(() => {
    const map = new Map();
    for (const item of filtered) {
      if (!map.has(item.group.id)) map.set(item.group.id, { ...item.group, items: [] });
      map.get(item.group.id).items.push(item);
    }
    return Array.from(map.values());
  }, [filtered]);

  // Sinkronkan posisi popover agar selalu terlihat di dalam viewport.
  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const desiredWidth = Math.min(Math.max(rect.width, 390), vw - margin * 2);
    let left = rect.left;
    if (left + desiredWidth > vw - margin) left = Math.max(margin, vw - margin - desiredWidth);
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < 300 && spaceAbove > spaceBelow;
    const available = Math.max(220, Math.min(440, (openUp ? spaceAbove : spaceBelow) - 8));
    const top = openUp ? Math.max(margin, rect.top - available - 6) : rect.bottom + 6;
    setPos({ top, left, width: desiredWidth, maxHeight: available, placement: openUp ? 'top' : 'bottom' });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = filtered.findIndex((item) => item.id === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex((current) => (filtered.length === 0 ? -1 : Math.min(Math.max(current, 0), filtered.length - 1)));
  }, [filtered.length, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event) => {
      if (triggerRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    const onReposition = (event) => {
      if (event?.type === 'scroll' && panelRef.current?.contains(event.target)) return;
      updatePosition();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const optEl = listRef.current?.querySelector(`[data-opt-index="${activeIndex}"]`);
    optEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  function commit(nextId) {
    setOpen(false);
    setQuery('');
    setTab('all');
    if (nextId !== value) onChange?.(nextId);
    requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }

  function handleSearchKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length) setActiveIndex((i) => (i + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length) setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      if (filtered.length) setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      if (filtered.length) setActiveIndex(filtered.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (filtered[activeIndex]) commit(filtered[activeIndex].id);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  function handleTriggerKeyDown(event) {
    if (disabled) return;
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      setOpen(true);
    }
  }

  let flatCursor = -1;

  return (
    <div className={'s2-picker' + (open ? ' is-open' : '')}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-describedby={ariaDescribedBy}
        aria-label={ariaLabel}
        disabled={disabled}
        className="s2-trigger"
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={'s2-icon-chip tone-' + (selected?.tone || 'lavender')} aria-hidden="true">
          <Icon name={selected?.icon || 'file'} size={15} />
        </span>
        <span className="s2-trigger-text">
          <span className="s2-trigger-label">{selected?.label || placeholder}</span>
          {selected?.badge && (
            <span className={'s2-badge badge-' + selected.badgeTone}>{selected.badge}</span>
          )}
        </span>
        <span className="s2-chevron" aria-hidden="true"><Icon name="chevronDown" size={16} /></span>
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          className={'s2-popover placement-' + pos.placement}
          style={{
            top: pos.top + 'px',
            left: pos.left + 'px',
            width: pos.width + 'px',
            maxHeight: pos.maxHeight + 'px',
          }}
        >
          <div className="s2-search-wrap">
            <span className="s2-search-icon" aria-hidden="true"><Icon name="search" size={15} /></span>
            <input
              ref={searchRef}
              type="search"
              className="s2-search-input"
              value={query}
              placeholder="Cari tipe pertanyaan… (mis. teks, pilihan, QR, GPS, rupiah)"
              aria-label="Cari tipe pertanyaan"
              aria-controls={listboxId}
              aria-activedescendant={activeIndex >= 0 && filtered[activeIndex] ? `${listboxId}-opt-${filtered[activeIndex].id}` : undefined}
              onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
              onKeyDown={handleSearchKeyDown}
            />
            {query && (
              <button
                type="button"
                className="s2-search-clear"
                aria-label="Hapus pencarian"
                onClick={() => { setQuery(''); setActiveIndex(0); searchRef.current?.focus(); }}
              >
                <Icon name="close" size={14} />
              </button>
            )}
            <span className="s2-count" aria-live="polite">{filtered.length}</span>
          </div>

          <div className="s2-tabs" role="tablist" aria-label="Filter kelompok tipe pertanyaan">
            {FILTER_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={'s2-tab' + (tab === t.id ? ' is-active' : '')}
                onClick={() => { setTab(t.id); setActiveIndex(0); searchRef.current?.focus({ preventScroll: true }); }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div ref={listRef} id={listboxId} role="listbox" aria-label="Daftar tipe pertanyaan" className="s2-list">
            {grouped.length === 0 ? (
              <div className="s2-empty">
                <p>Tidak ada tipe yang cocok dengan <strong>“{query}”</strong>.</p>
                <button
                  type="button"
                  className="secondary s2-reset-btn"
                  onClick={() => { setQuery(''); setTab('all'); setActiveIndex(0); searchRef.current?.focus(); }}
                >
                  Tampilkan semua tipe
                </button>
              </div>
            ) : grouped.map((group) => (
              <div key={group.id} className="s2-group" role="group" aria-label={group.label}>
                <div className="s2-group-heading">{group.label}</div>
                {group.items.map((item) => {
                  flatCursor += 1;
                  const idx = flatCursor;
                  const isSelected = item.id === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      id={`${listboxId}-opt-${item.id}`}
                      data-opt-index={idx}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={'s2-option' + (isSelected ? ' is-selected' : '') + (isActive ? ' is-active' : '')}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => commit(item.id)}
                    >
                      <span className={'s2-icon-chip tone-' + item.tone} aria-hidden="true">
                        <Icon name={item.icon} size={16} />
                      </span>
                      <span className="s2-option-body">
                        <span className="s2-option-title-row">
                          <strong>{item.label}</strong>
                          {item.badge && <span className={'s2-badge badge-' + item.badgeTone}>{item.badge}</span>}
                        </span>
                        <small>{item.description}</small>
                      </span>
                      {isSelected && <span className="s2-check" aria-hidden="true"><Icon name="check" size={16} /></span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
