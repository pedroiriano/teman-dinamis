import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { showToast } from './ConfirmDialog';
import { DisclosureMenu } from './DisclosureMenu';
import { Icon } from './Icon';
import { Select2 } from './Select2';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100, 'ALL'];
const idCollator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' });
const numFmt = new Intl.NumberFormat('id-ID');
const exportDateFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

function compareValues(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  return idCollator.compare(String(a), String(b));
}

function buildPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('…');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push('…');
  pages.push(total);
  return pages;
}

function formatPlainValue(val) {
  if (val == null) return '';
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? '' : exportDateFmt.format(val);
  if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak';
  if (typeof val === 'object') return '';
  return String(val).trim();
}

function extractColumnText(column, row) {
  if (typeof column.exportValue === 'function') return formatPlainValue(column.exportValue(row));
  if (typeof column.searchValue === 'function') return formatPlainValue(column.searchValue(row));
  if (typeof column.sortValue === 'function') {
    const sv = column.sortValue(row);
    if (typeof sv === 'string' || typeof sv === 'number' || sv instanceof Date) return formatPlainValue(sv);
  }
  const direct = row?.[column.key];
  if (typeof direct === 'string' || typeof direct === 'number') return String(direct);
  return '';
}

function csvSafeCell(raw) {
  let str = String(raw ?? '').replace(/\r?\n/g, ' ');
  // Cegah injeksi formula spreadsheet saat CSV dibuka di Excel/LibreOffice.
  if (/^[=+\-@\t\r]/.test(str)) str = "'" + str;
  if (/[",\n\r]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
  return str;
}

function slugifyFilename(name) {
  return String(name || 'data-tabel')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'data-tabel';
}

function downloadBlob(content, mimeType, filename) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Komponen tabel data kanonis Teman Dinamis (standar Data Tables).
 * Mendukung Bulk Selection, Pagination, Sorting (client/server + mobile sort),
 * Number of Data Show (10/20/50/100/Semua), Live Search (client/server),
 * Filter terintegrasi (Select2), Export Data (CSV UTF-8 BOM, JSON, Salin TSV),
 * Visibilitas Kolom, Kepadatan Baris, dan Tabel Responsif.
 */
export function DataTable({
  label,
  caption,
  columns,
  rows = [],
  getKey = (row) => row.id,
  getRowLabel = (row) => row?.title || row?.name || row?.full_name || row?.email || row?.summary || String(getKey(row)),
  getRowSearchText,
  // Seleksi massal (bisa terkontrol atau otomatis internal)
  selectable = true,
  selected: controlledSelected,
  onSelect: controlledOnSelect,
  bulkActions,
  // Live Search (otomatis lokal atau terkontrol via server)
  searchable = true,
  searchPlaceholder = 'Cari di tabel…',
  searchValue: controlledSearch,
  onSearchChange,
  // Filter kolom/status/unit (Select2 terintegrasi di toolbar)
  filters = [],
  // Export data (CSV aman formula, JSON, salin TSV)
  exportable = true,
  exportFilename,
  // Kontrol tampilan kanonis
  columnToggle = true,
  densityToggle = true,
  toolbarExtra,
  footerExtra,
  // Sorting (opsional: terkontrol via server `onSort`, atau otomatis lokal)
  onSort,
  defaultSort,
  // Pagination (otomatis lokal, atau manual/server via `manualPagination`)
  initialPageSize = 10,
  manualPagination = false,
  pageSize: controlledPageSize,
  onPageSizeChange,
  showPageSize = true,
  totalRows,
  currentPage = 1,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  loading = false,
  emptyText = 'Belum ada data untuk ditampilkan.',
}) {
  const selectId = useId();
  const searchId = useId();
  const mobileSortId = useId();
  const headerCheckRef = useRef(null);
  const exportMenuRef = useRef(null);

  // State internal untuk mode otomatis (client-side)
  const [sortState, setSortState] = useState(() => defaultSort || { key: '', dir: 'none' });
  const [localPageSize, setLocalPageSize] = useState(initialPageSize);
  const [localPage, setLocalPage] = useState(1);
  const [localSelected, setLocalSelected] = useState(() => new Set());
  const [localSearch, setLocalSearch] = useState('');
  const [localFilters, setLocalFilters] = useState(() => {
    const init = {};
    for (const f of filters) {
      if (f.value === undefined) init[f.key] = f.defaultValue ?? '';
    }
    return init;
  });
  const [hiddenCols, setHiddenCols] = useState(() => new Set());
  const [compact, setCompact] = useState(false);

  const isControlledSearch = typeof onSearchChange === 'function';
  const activeSearch = isControlledSearch ? (controlledSearch ?? '') : localSearch;
  const activePageSize = manualPagination ? (controlledPageSize ?? initialPageSize) : localPageSize;
  const activeSelected = controlledSelected ?? localSelected;

  const dataColumns = useMemo(() => columns.filter((c) => c.key !== 'actions'), [columns]);
  const visibleColumns = useMemo(
    () => columns.filter((c) => c.key === 'actions' || !hiddenCols.has(c.key)),
    [columns, hiddenCols],
  );
  const exportColumns = useMemo(
    () => visibleColumns.filter((c) => c.key !== 'actions' && c.exportable !== false),
    [visibleColumns],
  );

  function getFilterValue(filter) {
    return filter.value !== undefined ? filter.value : (localFilters[filter.key] ?? '');
  }

  function setFilterValue(filter, val) {
    if (typeof filter.onChange === 'function') {
      filter.onChange(val);
    } else {
      setLocalFilters((prev) => ({ ...prev, [filter.key]: val }));
    }
    if (!manualPagination) setLocalPage(1);
  }

  const hasActiveFilterOrSearch = Boolean(
    activeSearch.trim() || filters.some((f) => String(getFilterValue(f) || '') !== ''),
  );

  function resetAllFilters() {
    if (isControlledSearch) onSearchChange('');
    else setLocalSearch('');
    for (const f of filters) {
      if (typeof f.onChange === 'function') f.onChange('');
    }
    setLocalFilters({});
    if (!manualPagination) setLocalPage(1);
  }

  // 1. Client-side filtering (filter kolom dengan `match` + live search lokal)
  const filteredRows = useMemo(() => {
    let list = rows;
    for (const f of filters) {
      const val = getFilterValue(f);
      if (val !== '' && val != null && typeof f.match === 'function') {
        list = list.filter((row) => f.match(row, val));
      }
    }
    const needle = !isControlledSearch && searchable ? activeSearch.trim().toLowerCase() : '';
    if (needle) {
      list = list.filter((row) => {
        if (typeof getRowSearchText === 'function') {
          return String(getRowSearchText(row) || '').toLowerCase().includes(needle);
        }
        const labelHit = String(getRowLabel(row) || '').toLowerCase().includes(needle);
        if (labelHit) return true;
        return dataColumns.some((col) => extractColumnText(col, row).toLowerCase().includes(needle));
      });
    }
    return list;
  }, [rows, filters, localFilters, isControlledSearch, searchable, activeSearch, getRowSearchText, getRowLabel, dataColumns]);

  // 2. Client-side sorting (aktif jika tidak menggunakan server-side `onSort`)
  const sortedRows = useMemo(() => {
    if (onSort || !sortState.key || sortState.dir === 'none') return filteredRows;
    const col = columns.find((c) => c.key === sortState.key);
    if (!col) return filteredRows;
    const getSort = typeof col.sortValue === 'function'
      ? col.sortValue
      : (typeof col.exportValue === 'function' ? col.exportValue : null);
    if (!getSort) return filteredRows;
    const factor = sortState.dir === 'ascending' ? 1 : -1;
    return [...filteredRows].sort((a, b) => compareValues(getSort(a), getSort(b)) * factor);
  }, [filteredRows, columns, onSort, sortState]);

  // 3. Pagination
  const totalCount = manualPagination
    ? (isControlledSearch ? (totalRows ?? sortedRows.length) : (activeSearch.trim() ? sortedRows.length : (totalRows ?? sortedRows.length)))
    : sortedRows.length;
  const numericPageSize = activePageSize === 'ALL' ? Math.max(1, sortedRows.length) : Number(activePageSize) || 10;
  const totalPages = manualPagination ? 1 : (activePageSize === 'ALL' ? 1 : Math.max(1, Math.ceil(sortedRows.length / numericPageSize)));
  const safePage = manualPagination ? currentPage : Math.min(localPage, totalPages);

  useEffect(() => {
    if (!manualPagination && localPage > totalPages) setLocalPage(totalPages);
  }, [manualPagination, localPage, totalPages]);

  const visibleRows = useMemo(() => {
    if (manualPagination || activePageSize === 'ALL') return sortedRows;
    const startIdx = (safePage - 1) * numericPageSize;
    return sortedRows.slice(startIdx, startIdx + numericPageSize);
  }, [manualPagination, activePageSize, sortedRows, safePage, numericPageSize]);

  // Bersihkan ID terpilih internal yang sudah tidak ada di dataset saat filter berubah
  useEffect(() => {
    if (controlledSelected) return;
    const valid = new Set(rows.map(getKey));
    setLocalSelected((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [rows, controlledSelected, getKey]);

  function updateSelection(ids, checked) {
    if (controlledOnSelect) {
      controlledOnSelect(ids, checked);
      return;
    }
    setLocalSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function clearSelection() {
    if (controlledOnSelect) {
      controlledOnSelect(Array.from(activeSelected), false);
      return;
    }
    setLocalSelected(new Set());
  }

  function columnSortable(column) {
    if (column.key === 'actions' || column.sortable === false) return false;
    return Boolean((onSort && column.sort) || (!onSort && (column.sortValue || column.exportValue)));
  }

  function handleSortClick(column) {
    if (onSort && column.sort) {
      onSort(column.sort);
      return;
    }
    if (!columnSortable(column)) return;
    setSortState((prev) => {
      if (prev.key !== column.key) return { key: column.key, dir: 'ascending' };
      if (prev.dir === 'ascending') return { key: column.key, dir: 'descending' };
      return { key: '', dir: 'none' };
    });
    if (!manualPagination) setLocalPage(1);
  }

  function handlePageSizeChange(rawValue) {
    const nextVal = rawValue === 'ALL' ? 'ALL' : Number(rawValue);
    if (manualPagination) {
      onPageSizeChange?.(nextVal);
      return;
    }
    setLocalPageSize(nextVal);
    setLocalPage(1);
  }

  function toggleColumn(colKey) {
    setHiddenCols((prev) => {
      const next = new Set(prev);
      if (next.has(colKey)) {
        next.delete(colKey);
      } else {
        const remaining = dataColumns.filter((c) => !next.has(c.key) && c.key !== colKey);
        if (remaining.length === 0) return prev;
        next.add(colKey);
      }
      return next;
    });
  }

  function exportRows(format, onlySelected = false) {
    const target = onlySelected && selectedRows.length > 0 ? selectedRows : sortedRows;
    if (target.length === 0) {
      showToast('Tidak ada data untuk diekspor.', 'info');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const baseName = slugifyFilename(exportFilename || label) + (onlySelected ? '-terpilih' : '') + '-' + stamp;

    if (format === 'csv') {
      const header = exportColumns.map((c) => csvSafeCell(c.label)).join(',');
      const lines = target.map((row) => exportColumns.map((c) => csvSafeCell(extractColumnText(c, row))).join(','));
      downloadBlob('\uFEFF' + [header, ...lines].join('\r\n'), 'text/csv;charset=utf-8', baseName + '.csv');
      showToast(`Berhasil mengekspor ${numFmt.format(target.length)} data ke CSV.`, 'info');
    } else if (format === 'json') {
      const payload = target.map((row) => {
        const obj = {};
        for (const col of exportColumns) obj[col.label] = extractColumnText(col, row);
        return obj;
      });
      downloadBlob(JSON.stringify(payload, null, 2), 'application/json;charset=utf-8', baseName + '.json');
      showToast(`Berhasil mengekspor ${numFmt.format(target.length)} data ke JSON.`, 'info');
    } else if (format === 'copy') {
      const header = exportColumns.map((c) => c.label).join('\t');
      const lines = target.map((row) => exportColumns.map((c) => extractColumnText(c, row).replace(/[\t\r\n]+/g, ' ')).join('\t'));
      navigator.clipboard?.writeText([header, ...lines].join('\n'))
        .then(() => showToast(`${numFmt.format(target.length)} baris data disalin ke papan klip.`, 'info'))
        .catch(() => showToast('Gagal menyalin ke papan klip.', 'error'));
    }
    if (exportMenuRef.current) exportMenuRef.current.open = false;
  }

  const visibleKeys = visibleRows.map(getKey);
  const chosenOnPage = selectable ? visibleKeys.filter((k) => activeSelected.has(k)).length : 0;
  const allOnPageSelected = selectable && visibleKeys.length > 0 && chosenOnPage === visibleKeys.length;
  const selectedRows = useMemo(
    () => (selectable && activeSelected.size > 0 ? sortedRows.filter((row) => activeSelected.has(getKey(row))) : []),
    [selectable, activeSelected, sortedRows, getKey],
  );

  useEffect(() => {
    if (headerCheckRef.current) {
      headerCheckRef.current.indeterminate = chosenOnPage > 0 && chosenOnPage < visibleKeys.length;
    }
  }, [chosenOnPage, visibleKeys.length]);

  const startRecord = visibleRows.length === 0 ? 0
    : manualPagination
      ? (activePageSize === 'ALL' ? 1 : (safePage - 1) * Number(activePageSize) + 1)
      : (activePageSize === 'ALL' ? 1 : (safePage - 1) * numericPageSize + 1);
  const endRecord = visibleRows.length === 0 ? 0 : startRecord + visibleRows.length - 1;
  const pageNumbers = !manualPagination ? buildPageNumbers(safePage, totalPages) : [];
  const sortableColumns = useMemo(() => visibleColumns.filter(columnSortable), [visibleColumns, onSort]);
  const mobileSortValue = !onSort && sortState.key && sortState.dir !== 'none' ? `${sortState.key}:${sortState.dir}` : '';

  return (
    <div className="dt-wrapper">
      <div className="dt-toolbar">
        <div className="dt-toolbar-left">
          {showPageSize && (
            <div className="dt-size-control">
              <label htmlFor={selectId}>Tampilkan</label>
              <Select2 size="sm" id={selectId} value={String(activePageSize)} onChange={(e) => handlePageSizeChange(e.target.value)}>
                {PAGE_SIZE_OPTIONS.map((opt) => (
                  <option key={String(opt)} value={String(opt)}>{opt === 'ALL' ? 'Semua' : opt}</option>
                ))}
              </Select2>
              <span className="dt-size-suffix">data</span>
            </div>
          )}
          {filters.map((filter) => (
            <div key={filter.key} className="dt-filter-control">
              <Select2
                size="sm"
                aria-label={filter.label}
                value={String(getFilterValue(filter) ?? '')}
                allowClear={filter.allowClear !== false}
                clearValue=""
                groupTabs={filter.groupTabs}
                searchPlaceholder={filter.searchPlaceholder || ('Cari ' + filter.label.toLowerCase() + '…')}
                options={filter.options}
                onChange={(e) => setFilterValue(filter, e.target.value)}
              />
            </div>
          ))}
          {toolbarExtra}
        </div>

        <div className="dt-toolbar-right">
          {searchable && (
            <div className="dt-search-control" role="search">
              <label htmlFor={searchId} className="visually-hidden">{searchPlaceholder}</label>
              <Icon name="search" size={15} className="dt-search-icon" />
              <input
                id={searchId}
                type="search"
                value={activeSearch}
                maxLength={200}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                onChange={(e) => {
                  if (isControlledSearch) onSearchChange(e.target.value);
                  else {
                    setLocalSearch(e.target.value);
                    if (!manualPagination) setLocalPage(1);
                  }
                }}
              />
              {activeSearch && (
                <button type="button" className="dt-search-clear" aria-label="Bersihkan pencarian tabel"
                  onClick={() => {
                    if (isControlledSearch) onSearchChange('');
                    else { setLocalSearch(''); if (!manualPagination) setLocalPage(1); }
                  }}>×</button>
              )}
            </div>
          )}

          {hasActiveFilterOrSearch && (
            <button type="button" className="quiet-button dt-reset-btn" onClick={resetAllFilters}>
              Reset filter
            </button>
          )}

          {columnToggle && dataColumns.length > 1 && (
            <DisclosureMenu
              className="dt-tool-menu"
              panelClassName="dt-tool-panel"
              panelLabel={'Pengaturan kolom ' + label}
              summary={
                <summary className="dt-tool-trigger" aria-label="Atur visibilitas kolom">
                  <Icon name="sliders" size={15} />
                  <span>Kolom</span>
                  {hiddenCols.size > 0 && <span className="dt-tool-badge">{dataColumns.length - hiddenCols.size}/{dataColumns.length}</span>}
                </summary>
              }
            >
              <div className="dt-colvis-list">
                {dataColumns.map((col) => {
                  const checked = !hiddenCols.has(col.key);
                  const visibleDataCount = dataColumns.length - hiddenCols.size;
                  return (
                    <label key={col.key} className="dt-colvis-item">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={checked && visibleDataCount <= 1}
                        onChange={() => toggleColumn(col.key)}
                      />
                      <span>{col.label}</span>
                    </label>
                  );
                })}
                {hiddenCols.size > 0 && (
                  <button type="button" className="quiet-button dt-colvis-reset" onClick={() => setHiddenCols(new Set())}>
                    Tampilkan semua kolom
                  </button>
                )}
              </div>
            </DisclosureMenu>
          )}

          {densityToggle && (
            <button
              type="button"
              className="secondary dt-tool-btn"
              aria-pressed={compact}
              title={compact ? 'Ubah ke tampilan nyaman' : 'Ubah ke tampilan padat'}
              onClick={() => setCompact((v) => !v)}
            >
              <Icon name="list" size={15} />
              <span>{compact ? 'Padat' : 'Nyaman'}</span>
            </button>
          )}

          {exportable && exportColumns.length > 0 && (
            <DisclosureMenu
              ref={exportMenuRef}
              className="dt-tool-menu"
              panelClassName="dt-tool-panel dt-export-panel"
              panelLabel={'Ekspor data ' + label}
              summary={
                <summary className="dt-tool-trigger" aria-label={'Ekspor data ' + label}>
                  <Icon name="import" size={15} />
                  <span>Ekspor</span>
                </summary>
              }
            >
              <div className="dt-export-actions">
                {selectedRows.length > 0 && (
                  <>
                    <button type="button" className="secondary" onClick={() => exportRows('csv', true)}>
                      Ekspor {numFmt.format(selectedRows.length)} terpilih (CSV)
                    </button>
                    <button type="button" className="secondary" onClick={() => exportRows('json', true)}>
                      Ekspor {numFmt.format(selectedRows.length)} terpilih (JSON)
                    </button>
                  </>
                )}
                <button type="button" className="secondary" disabled={sortedRows.length === 0} onClick={() => exportRows('csv', false)}>
                  Ekspor semua tampil (CSV)
                </button>
                <button type="button" className="secondary" disabled={sortedRows.length === 0} onClick={() => exportRows('json', false)}>
                  Ekspor semua tampil (JSON)
                </button>
                <button type="button" className="secondary" disabled={sortedRows.length === 0} onClick={() => exportRows('copy', selectedRows.length > 0)}>
                  {selectedRows.length > 0 ? `Salin ${numFmt.format(selectedRows.length)} terpilih` : 'Salin ke papan klip'}
                </button>
              </div>
            </DisclosureMenu>
          )}
        </div>
      </div>

      <div className="dt-status-bar">
        <div className="dt-summary" role="status" aria-live="polite">
          {selectable && visibleKeys.length > 0 && (
            <button type="button" className="quiet-button dt-mobile-select-all"
              onClick={() => updateSelection(visibleKeys, !allOnPageSelected)}>
              {allOnPageSelected ? 'Batal pilih halaman' : 'Pilih semua di halaman'}
            </button>
          )}
          <span>
            {loading ? 'Memuat data…' : visibleRows.length === 0
              ? '0 data'
              : manualPagination && totalRows === undefined
                ? `Menampilkan ${numFmt.format(visibleRows.length)} data pada halaman ini`
                : `Menampilkan ${numFmt.format(startRecord)}–${numFmt.format(endRecord)} dari ${numFmt.format(totalCount)} data`}
            {!manualPagination && !isControlledSearch && rows.length !== sortedRows.length
              ? ` (disaring dari ${numFmt.format(rows.length)} total data)`
              : ''}
          </span>
        </div>

        {!onSort && sortableColumns.length > 0 && (
          <div className="dt-mobile-sort">
            <label htmlFor={mobileSortId} className="visually-hidden">Urutkan tabel</label>
            <Select2
              size="sm"
              id={mobileSortId}
              aria-label="Urutkan tabel"
              value={mobileSortValue}
              allowClear
              clearValue=""
              options={[
                { value: '', label: 'Urutan bawaan' },
                ...sortableColumns.flatMap((c) => [
                  { value: `${c.key}:ascending`, label: `${c.label} (A → Z / Naik)` },
                  { value: `${c.key}:descending`, label: `${c.label} (Z → A / Turun)` },
                ]),
              ]}
              onChange={(e) => {
                const raw = e.target.value;
                if (!raw) setSortState({ key: '', dir: 'none' });
                else {
                  const [key, dir] = raw.split(':');
                  setSortState({ key, dir });
                }
                if (!manualPagination) setLocalPage(1);
              }}
            />
          </div>
        )}
      </div>

      {selectable && activeSelected.size > 0 && (
        <div className="dt-bulk-bar" role="region" aria-label="Tindakan data terpilih">
          <strong className="dt-bulk-count">{numFmt.format(activeSelected.size)} data dipilih</strong>
          <div className="dt-bulk-actions">
            {bulkActions?.(selectedRows, clearSelection)}
            {exportable && exportColumns.length > 0 && (
              <>
                <button type="button" className="secondary" onClick={() => exportRows('csv', true)}>
                  Ekspor CSV terpilih
                </button>
                <button type="button" className="secondary" onClick={() => exportRows('copy', true)}>
                  Salin terpilih
                </button>
              </>
            )}
            {!manualPagination && activeSelected.size < sortedRows.length && sortedRows.length > visibleRows.length && (
              <button type="button" className="secondary" onClick={() => updateSelection(sortedRows.map(getKey), true)}>
                Pilih semua ({numFmt.format(sortedRows.length)})
              </button>
            )}
            <button type="button" className="quiet-button" onClick={clearSelection}>Batalkan pilihan</button>
          </div>
        </div>
      )}

      <div className="matrix-scroll data-table dt-scroll" role="region" aria-label={label} tabIndex={0}>
        <table className={'dt-table' + (compact ? ' is-compact' : '')} aria-label={label}>
          {caption && <caption className="visually-hidden">{caption}</caption>}
          <thead>
            <tr>
              {selectable && (
                <th scope="col" className="data-table-check">
                  <input
                    type="checkbox"
                    ref={headerCheckRef}
                    aria-label="Pilih semua data pada halaman ini"
                    checked={allOnPageSelected}
                    disabled={visibleKeys.length === 0}
                    onChange={(event) => updateSelection(visibleKeys, event.target.checked)}
                  />
                </th>
              )}
              {visibleColumns.map((column) => {
                const isSortable = columnSortable(column);
                const direction = onSort
                  ? column.direction
                  : (sortState.key === column.key && sortState.dir !== 'none' ? sortState.dir : undefined);
                return (
                  <th scope="col" key={column.key} aria-sort={direction || (isSortable ? 'none' : undefined)}
                    className={column.key === 'actions' ? 'dt-col-actions' : undefined}>
                    {isSortable ? (
                      <button type="button" className="quiet-button data-table-sort" onClick={() => handleSortClick(column)}>
                        <span>{column.label}</span>
                        <span className="dt-sort-icon" aria-hidden="true">
                          {direction === 'ascending' ? '↑' : direction === 'descending' ? '↓' : '↕'}
                        </span>
                      </button>
                    ) : column.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr className="dt-empty-row">
                <td colSpan={visibleColumns.length + (selectable ? 1 : 0)}>
                  {loading ? 'Memuat data…' : hasActiveFilterOrSearch ? 'Tidak ada data yang cocok dengan pencarian atau filter saat ini.' : emptyText}
                </td>
              </tr>
            ) : visibleRows.map((row) => {
              const rowKey = getKey(row);
              const isSelected = selectable && activeSelected.has(rowKey);
              return (
                <tr key={rowKey} data-form-id={rowKey} data-selected={isSelected ? 'true' : undefined}>
                  {selectable && (
                    <td className="data-table-check" data-label="Pilih">
                      <input
                        type="checkbox"
                        aria-label={'Pilih ' + getRowLabel(row)}
                        checked={isSelected}
                        onChange={(event) => updateSelection([rowKey], event.target.checked)}
                      />
                    </td>
                  )}
                  {visibleColumns.map((column) => {
                    const cls = column.key === 'actions' ? 'dt-cell-actions' : undefined;
                    return column.header ? (
                      <th key={column.key} scope="row" data-label={column.label} className={cls}>
                        {column.render(row)}
                      </th>
                    ) : (
                      <td key={column.key} data-label={column.label} className={cls}>
                        {column.render(row)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(manualPagination ? (hasPrev || hasNext || totalCount > 0) : totalCount > 0) && (
        <div className="dt-footer">
          <span className="dt-page-info">
            {manualPagination
              ? (activePageSize === 'ALL' ? `Menampilkan seluruh ${numFmt.format(visibleRows.length)} data` : `Halaman ${numFmt.format(safePage)}`)
              : `Halaman ${numFmt.format(safePage)} dari ${numFmt.format(totalPages)}`}
          </span>
          {footerExtra}
          {manualPagination ? (
            (hasPrev || hasNext) && (
              <nav className="dt-pagination" aria-label={'Navigasi halaman ' + label}>
                <button type="button" className="secondary" disabled={!hasPrev} onClick={onPrev}>‹ Sebelumnya</button>
                <button type="button" className="secondary" disabled={!hasNext} onClick={onNext}>Berikutnya ›</button>
              </nav>
            )
          ) : (
            <nav className="dt-pagination" aria-label={'Navigasi halaman ' + label}>
              <button type="button" className="secondary dt-page-nav" disabled={safePage <= 1} onClick={() => setLocalPage(1)} aria-label="Halaman pertama">«</button>
              <button type="button" className="secondary dt-page-nav" disabled={safePage <= 1} onClick={() => setLocalPage((p) => Math.max(1, p - 1))}>‹ Sebelumnya</button>
              <div className="dt-page-numbers">
                {pageNumbers.map((item, idx) => item === '…' ? (
                  <span key={'gap-' + idx} className="dt-page-ellipsis" aria-hidden="true">…</span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    className={item === safePage ? 'dt-page-num is-active' : 'secondary dt-page-num'}
                    aria-current={item === safePage ? 'page' : undefined}
                    onClick={() => setLocalPage(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
              <button type="button" className="secondary dt-page-nav" disabled={safePage >= totalPages} onClick={() => setLocalPage((p) => Math.min(totalPages, p + 1))}>Berikutnya ›</button>
              <button type="button" className="secondary dt-page-nav" disabled={safePage >= totalPages} onClick={() => setLocalPage(totalPages)} aria-label="Halaman terakhir">»</button>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
