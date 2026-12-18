import React, { Children, Fragment, forwardRef, isValidElement, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

/**
 * Normalisasi teks pencarian agar konsisten lintas aksen dan Unicode
 * (termasuk pelipatan İ/U+0130 dan i+U+0307 menjadi i biasa).
 */
function normalizeSearch(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/\u0130/g, 'i')
    .toLowerCase()
    .replace(/i\u0307/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Ekstrak teks polos dari isi JSX <option>...</option>.
 */
function extractText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (isValidElement(node)) return extractText(node.props?.children);
  return '';
}

/**
 * Parsing drop-in <option> dan <optgroup> dari children React menjadi daftar opsi Select2.
 */
function parseChildrenOptions(children, inheritedGroup = '', inheritedDisabled = false, acc = []) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      parseChildrenOptions(child.props?.children, inheritedGroup, inheritedDisabled, acc);
      return;
    }
    if (child.type === 'optgroup') {
      const groupLabel = String(child.props?.label ?? '').trim();
      parseChildrenOptions(child.props?.children, groupLabel, inheritedDisabled || Boolean(child.props?.disabled), acc);
      return;
    }
    if (child.type === 'option') {
      const rawLabel = extractText(child.props?.children).replace(/\s+/g, ' ').trim();
      const rawValue = child.props?.value !== undefined ? String(child.props.value) : rawLabel;
      acc.push({
        value: rawValue,
        label: rawLabel || rawValue,
        group: child.props?.['data-group'] || inheritedGroup || '',
        badge: child.props?.['data-badge'] || '',
        subtitle: child.props?.['data-subtitle'] || '',
        keywords: child.props?.['data-keywords'] || '',
        disabled: inheritedDisabled || Boolean(child.props?.disabled),
      });
    }
  });
  return acc;
}

/**
 * Sorot potongan teks yang cocok dengan kata kunci pencarian secara aman tanpa dangerouslySetInnerHTML.
 */
function renderHighlighted(text, query) {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || !text) return text;
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp('(' + escaped.join('|') + ')', 'gi');
  const parts = String(text).split(re);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? <mark key={idx} className="s2-highlight">{part}</mark> : <Fragment key={idx}>{part}</Fragment>,
  );
}

/**
 * Komponen Combo Box Select2 kanonis Teman Dinamis (Bright Botanical Pastel, tanpa library UI eksternal).
 *
 * Mendukung dua pola pemakaian:
 * 1. Drop-in replacement <select> dengan children <option> / <optgroup> serta onChange(syntheticEvent).
 * 2. Prop terstruktur `options={[{ value, label, group?, badge?, subtitle?, keywords?, disabled? }]}`.
 *
 * Fitur: pencarian multi-kata instan (Unicode-safe), sorotan hasil, tab filter grup cepat (otomatis
 * untuk daftar panjang berkelompok seperti Unit Kerja), portal adaptif, tombol hapus pilihan opsional,
 * navigasi keyboard penuh (Arrow/Home/End/Enter/Escape/type-to-search), dan validasi form `required`.
 */
export const Select2 = forwardRef(function Select2({
  id,
  name,
  value,
  defaultValue,
  onChange,
  onValueChange,
  options: optionsProp,
  children,
  placeholder = 'Pilih satu…',
  searchPlaceholder = 'Cari pilihan…',
  emptyText = 'Tidak ada pilihan yang cocok.',
  multiple = false,
  disabled = false,
  required = false,
  allowClear = false,
  clearValue = '',
  groupTabs = 'auto',
  size = 'md',
  className = '',
  dropdownMinWidth,
  ariaLabel,
  'aria-label': ariaLabelAttr,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  title,
}, forwardedRef) {
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(() => {
    if (multiple) return Array.isArray(defaultValue) ? defaultValue.map(String) : [];
    return defaultValue !== undefined ? String(defaultValue) : '';
  });
  const currentValue = multiple
    ? (isControlled ? (Array.isArray(value) ? value.map(String) : []) : (Array.isArray(internalValue) ? internalValue : []))
    : (isControlled ? String(value ?? '') : String(internalValue ?? ''));
  const selectedSet = useMemo(
    () => (multiple ? new Set(currentValue) : new Set(currentValue ? [currentValue] : [])),
    [multiple, currentValue],
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState('__all__');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 280, maxHeight: 340, placement: 'bottom' });

  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  useImperativeHandle(forwardedRef, () => triggerRef.current, []);
  const uid = useId();
  const listboxId = uid + '-listbox';
  const resolvedAriaLabel = ariaLabel ?? ariaLabelAttr;

  const normalizedOptions = useMemo(() => {
    const raw = Array.isArray(optionsProp)
      ? optionsProp.map((item) => ({
          value: String(item.value ?? item.id ?? ''),
          label: String(item.label ?? item.name ?? item.value ?? ''),
          group: String(item.group ?? ''),
          badge: String(item.badge ?? ''),
          subtitle: String(item.subtitle ?? ''),
          keywords: String(item.keywords ?? ''),
          disabled: Boolean(item.disabled),
        }))
      : parseChildrenOptions(children);

    return raw.map((opt) => ({
      ...opt,
      _haystack: normalizeSearch(`${opt.label} ${opt.group} ${opt.badge} ${opt.subtitle} ${opt.keywords}`),
    }));
  }, [optionsProp, children]);

  const selectedOption = useMemo(
    () => (multiple ? null : normalizedOptions.find((opt) => opt.value === currentValue) || null),
    [multiple, normalizedOptions, currentValue],
  );
  const selectedOptions = useMemo(
    () => (multiple ? normalizedOptions.filter((opt) => selectedSet.has(opt.value)) : (selectedOption ? [selectedOption] : [])),
    [multiple, normalizedOptions, selectedSet, selectedOption],
  );

  // Hitung daftar grup unik untuk tab filter cepat (sangat berguna saat Unit berisi puluhan Dinas/Kecamatan/Kelurahan).
  const groupSummary = useMemo(() => {
    const counts = new Map();
    for (const opt of normalizedOptions) {
      if (!opt.group) continue;
      counts.set(opt.group, (counts.get(opt.group) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([label, count]) => ({ label, count }));
  }, [normalizedOptions]);

  const showGroupTabs = useMemo(() => {
    if (groupTabs === false) return false;
    if (groupTabs === true) return groupSummary.length >= 2;
    return groupSummary.length >= 2 && normalizedOptions.length >= 10;
  }, [groupTabs, groupSummary.length, normalizedOptions.length]);

  const filtered = useMemo(() => {
    const needle = normalizeSearch(query.trim());
    const tokens = needle ? needle.split(/\s+/).filter(Boolean) : [];
    return normalizedOptions.filter((opt) => {
      if (showGroupTabs && activeGroup !== '__all__' && opt.group !== activeGroup) return false;
      if (!tokens.length) return true;
      return tokens.every((tok) => opt._haystack.includes(tok));
    });
  }, [normalizedOptions, query, showGroupTabs, activeGroup]);

  const grouped = useMemo(() => {
    const sections = [];
    const byKey = new Map();
    for (const opt of filtered) {
      const key = opt.group || '__ungrouped__';
      if (!byKey.has(key)) {
        const section = { key, label: opt.group || '', items: [] };
        byKey.set(key, section);
        sections.push(section);
      }
      byKey.get(key).items.push(opt);
    }
    return sections;
  }, [filtered]);

  // Flat list dalam urutan render agar indeks navigasi keyboard cocok 1:1 dengan DOM.
  const flatItems = useMemo(() => grouped.flatMap((section) => section.items), [grouped]);

  // Batasi render awal saat sangat besar (>250) agar tetap ringan; pencarian langsung mempersempit.
  const maxVisible = 250;
  const truncatedCount = Math.max(0, flatItems.length - maxVisible);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const minW = dropdownMinWidth ?? (normalizedOptions.length >= 12 ? 320 : 220);
    const desiredWidth = Math.min(Math.max(rect.width, minW), vw - margin * 2);
    let left = rect.left;
    if (left + desiredWidth > vw - margin) left = Math.max(margin, vw - margin - desiredWidth);
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
    const available = Math.max(180, Math.min(420, (openUp ? spaceAbove : spaceBelow) - 8));
    const top = openUp ? Math.max(margin, rect.top - available - 6) : rect.bottom + 6;
    setPos({ top, left, width: desiredWidth, maxHeight: available, placement: openUp ? 'top' : 'bottom' });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = flatItems.findIndex((item) => item.value === currentValue && !item.disabled);
    const firstEnabled = flatItems.findIndex((item) => !item.disabled);
    setActiveIndex(idx >= 0 ? idx : firstEnabled);
    requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (flatItems.length === 0) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex((cur) => {
      if (cur >= 0 && cur < flatItems.length && !flatItems[cur].disabled) return cur;
      return flatItems.findIndex((item) => !item.disabled);
    });
  }, [flatItems, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event) => {
      if (triggerRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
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
    const el = listRef.current?.querySelector(`[data-s2-idx="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  function emitChange(nextVal) {
    if (!isControlled) setInternalValue(nextVal);
    const changed = multiple
      ? (nextVal.length !== currentValue.length || nextVal.some((v, idx) => v !== currentValue[idx]))
      : (nextVal !== currentValue);
    if (changed) {
      onValueChange?.(nextVal);
      if (onChange) {
        onChange({
          target: { value: nextVal, name: name || '', id: id || '' },
          currentTarget: { value: nextVal, name: name || '', id: id || '' },
        });
      }
    }
  }

  function commit(opt) {
    if (!opt || opt.disabled) return;
    if (multiple) {
      const next = selectedSet.has(opt.value)
        ? currentValue.filter((v) => v !== opt.value)
        : [...currentValue, opt.value];
      emitChange(next);
      requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
      return;
    }
    setOpen(false);
    setQuery('');
    setActiveGroup('__all__');
    emitChange(opt.value);
    requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }

  function stepActive(delta) {
    if (!flatItems.length) return;
    const limit = Math.min(flatItems.length, maxVisible);
    let idx = activeIndex;
    for (let tried = 0; tried < limit; tried += 1) {
      idx = idx < 0 ? (delta > 0 ? 0 : limit - 1) : (idx + delta + limit) % limit;
      if (!flatItems[idx]?.disabled) {
        setActiveIndex(idx);
        return;
      }
    }
  }

  function handleSearchKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      stepActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      stepActive(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      const first = flatItems.findIndex((item) => !item.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (event.key === 'End') {
      event.preventDefault();
      const limit = Math.min(flatItems.length, maxVisible);
      for (let i = limit - 1; i >= 0; i -= 1) {
        if (!flatItems[i]?.disabled) { setActiveIndex(i); break; }
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = flatItems[activeIndex] || flatItems.find((item) => !item.disabled);
      if (target) commit(target);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  function handleTriggerKeyDown(event) {
    if (disabled) return;
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      setQuery(event.key);
      setOpen(true);
    }
  }

  const canClear = multiple
    ? (!disabled && selectedOptions.length > 0)
    : (allowClear && !disabled && currentValue !== clearValue);
  const displayLabel = multiple
    ? (selectedOptions.length === 0
      ? placeholder
      : selectedOptions.length <= 2
        ? selectedOptions.map((o) => o.label).join(', ')
        : `${selectedOptions.length} pilihan dipilih`)
    : (selectedOption ? selectedOption.label : placeholder);
  const isPlaceholder = multiple ? selectedOptions.length === 0 : !selectedOption;
  const validationValue = multiple ? currentValue.join(',') : currentValue;

  let renderedCount = 0;
  let flatCursor = -1;

  return (
    <div
      className={
        's2-picker s2-select'
        + (open ? ' is-open' : '')
        + (size === 'sm' ? ' is-sm' : '')
        + (disabled ? ' is-disabled' : '')
        + (className ? ' ' + className : '')
      }
    >
      {/* Proxy tersembunyi untuk kompatibilitas name & validasi HTML5 required di dalam <form> */}
      {(name || required) && (
        <input
          className="s2-validation-proxy"
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          required={required}
          disabled={disabled}
          value={validationValue}
          onChange={() => {}}
        />
      )}
      <div className="s2-control-row">
        <button
          ref={triggerRef}
          id={id}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-label={resolvedAriaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid}
          aria-required={required || undefined}
          disabled={disabled}
          title={title || (multiple ? selectedOptions.map((o) => o.label).join(', ') || undefined : (selectedOption ? selectedOption.label : undefined))}
          className={'s2-trigger s2-select-trigger' + (isPlaceholder ? ' is-placeholder' : '')}
          onClick={() => { if (!disabled) setOpen((v) => !v); }}
          onKeyDown={handleTriggerKeyDown}
        >
          <span className="s2-trigger-text">
            {!multiple && selectedOption?.badge && (
              <span className="s2-opt-badge is-trigger">{selectedOption.badge}</span>
            )}
            <span className="s2-trigger-label">{displayLabel}</span>
          </span>
          <span className="s2-chevron" aria-hidden="true">
            <Icon name="chevronDown" size={16} />
          </span>
        </button>
        {canClear && (
          <button
            type="button"
            className="s2-clear-btn"
            aria-label={multiple ? 'Hapus semua pilihan' : 'Hapus pilihan'}
            title={multiple ? 'Hapus semua pilihan' : 'Hapus pilihan'}
            onClick={() => {
              emitChange(multiple ? [] : clearValue);
              triggerRef.current?.focus({ preventScroll: true });
            }}
          >
            <Icon name="close" size={14} />
          </button>
        )}
      </div>
      {multiple && selectedOptions.length > 0 && (
        <div className="s2-multi-tags" role="list" aria-label="Pilihan terpilih">
          {selectedOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="listitem"
              disabled={disabled}
              className="s2-multi-tag"
              aria-label={'Hapus pilihan ' + opt.label}
              onClick={() => emitChange(currentValue.filter((v) => v !== opt.value))}
            >
              <span>{opt.label}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}

      {open && createPortal(
        <div
          ref={panelRef}
          className={'s2-popover s2-select-popover placement-' + pos.placement}
          style={{
            top: pos.top + 'px',
            left: pos.left + 'px',
            width: pos.width + 'px',
            maxHeight: pos.maxHeight + 'px',
          }}
        >
          <div className="s2-search-wrap">
            <span className="s2-search-icon" aria-hidden="true">
              <Icon name="search" size={15} />
            </span>
            <input
              ref={searchRef}
              type="search"
              className="s2-search-input"
              value={query}
              placeholder={searchPlaceholder}
              aria-label={resolvedAriaLabel ? 'Cari ' + resolvedAriaLabel : searchPlaceholder}
              aria-controls={listboxId}
              aria-activedescendant={activeIndex >= 0 && flatItems[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleSearchKeyDown}
            />
            {query && (
              <button
                type="button"
                className="s2-search-clear"
                aria-label="Hapus pencarian"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(0);
                  searchRef.current?.focus();
                }}
              >
                <Icon name="close" size={14} />
              </button>
            )}
            <span className="s2-count" aria-live="polite" title={`${filtered.length} dari ${normalizedOptions.length} pilihan`}>
              {query || activeGroup !== '__all__' ? `${filtered.length}/${normalizedOptions.length}` : normalizedOptions.length}
            </span>
          </div>

          {showGroupTabs && (
            <div className="s2-tabs" role="tablist" aria-label="Filter kelompok pilihan">
              <button
                type="button"
                role="tab"
                aria-selected={activeGroup === '__all__'}
                className={'s2-tab' + (activeGroup === '__all__' ? ' is-active' : '')}
                onClick={() => {
                  setActiveGroup('__all__');
                  setActiveIndex(0);
                  searchRef.current?.focus({ preventScroll: true });
                }}
              >
                Semua ({normalizedOptions.length})
              </button>
              {groupSummary.map((grp) => (
                <button
                  key={grp.label}
                  type="button"
                  role="tab"
                  aria-selected={activeGroup === grp.label}
                  className={'s2-tab' + (activeGroup === grp.label ? ' is-active' : '')}
                  onClick={() => {
                    setActiveGroup(grp.label);
                    setActiveIndex(0);
                    searchRef.current?.focus({ preventScroll: true });
                  }}
                >
                  {grp.label} ({grp.count})
                </button>
              ))}
            </div>
          )}

          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-multiselectable={multiple || undefined}
            aria-label={resolvedAriaLabel || 'Daftar pilihan'}
            className="s2-list s2-select-list"
          >
            {flatItems.length === 0 ? (
              <div className="s2-empty">
                <p>
                  {query ? (
                    <>Tidak ada pilihan yang cocok dengan <strong>“{query}”</strong>.</>
                  ) : emptyText}
                </p>
                {(query || activeGroup !== '__all__') && (
                  <button
                    type="button"
                    className="secondary s2-reset-btn"
                    onClick={() => {
                      setQuery('');
                      setActiveGroup('__all__');
                      setActiveIndex(0);
                      searchRef.current?.focus();
                    }}
                  >
                    Tampilkan semua pilihan
                  </button>
                )}
              </div>
            ) : (
              grouped.map((section) => {
                if (renderedCount >= maxVisible) return null;
                const slice = section.items.slice(0, maxVisible - renderedCount);
                renderedCount += slice.length;
                if (!slice.length) return null;
                return (
                  <div key={section.key} className="s2-group" role={section.label ? 'group' : undefined} aria-label={section.label || undefined}>
                    {section.label && <div className="s2-group-heading">{section.label}</div>}
                    {slice.map((opt) => {
                      flatCursor += 1;
                      const idx = flatCursor;
                      const isSelected = multiple ? selectedSet.has(opt.value) : opt.value === currentValue;
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={opt.value + '::' + idx}
                          id={`${listboxId}-opt-${idx}`}
                          data-s2-idx={idx}
                          type="button"
                          role="option"
                          disabled={opt.disabled}
                          aria-selected={isSelected}
                          aria-disabled={opt.disabled || undefined}
                          className={
                            's2-option s2-select-option'
                            + (isSelected ? ' is-selected' : '')
                            + (isActive ? ' is-active' : '')
                            + (opt.disabled ? ' is-disabled' : '')
                          }
                          onMouseEnter={() => { if (!opt.disabled) setActiveIndex(idx); }}
                          onClick={() => commit(opt)}
                        >
                          <span className="s2-option-body">
                            <span className="s2-option-title-row">
                              {opt.badge && <span className="s2-opt-badge">{opt.badge}</span>}
                              <span className="s2-opt-label">{renderHighlighted(opt.label, query)}</span>
                            </span>
                            {opt.subtitle && <small>{renderHighlighted(opt.subtitle, query)}</small>}
                          </span>
                          {isSelected && (
                            <span className="s2-check" aria-hidden="true">
                              <Icon name="check" size={16} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
            {truncatedCount > 0 && (
              <p className="s2-truncated-note" role="status">
                +{truncatedCount} pilihan lainnya. Ketik kata kunci di atas untuk mempersempit hasil.
              </p>
            )}
          </div>
        </div>,
        triggerRef.current?.closest('dialog') || document.body,
      )}
    </div>
  );
});
