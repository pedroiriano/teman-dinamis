import React, { useMemo, useState } from 'react';
import { iam } from '../api/http';
import { Icon } from './Icon';
import { WorkspaceDialog } from './WorkspaceDialog';
import { ConfirmDialog, showToast } from './ConfirmDialog';
import { DataTable } from './DataTable';
import { Select2 } from './Select2';
import { StructureBulkImportDialog } from './RbacBulkImport';

const PATTERN_PRESETS = [
  {
    label: 'Perangkat Daerah / Dinas',
    code: 'perangkat_daerah',
    name: 'Perangkat Daerah / Dinas',
    description: 'Struktur dinas/badan daerah beserta bidang dan seksi atau subbagian.',
    levels: [
      { code: 'dinas', name: 'Perangkat Daerah / Dinas', attribute_schema: [
        { key: 'kode_opd', label: 'Kode OPD', type: 'text', required: false, placeholder: 'Mis. DISKOMINFO' },
        { key: 'pimpinan', label: 'Kepala Dinas / Badan', type: 'text', required: false, placeholder: 'Nama pimpinan' },
        { key: 'alamat', label: 'Alamat Kantor', type: 'textarea', required: false, placeholder: 'Alamat lengkap kantor' },
      ] },
      { code: 'bidang', name: 'Bidang / Bagian', attribute_schema: [
        { key: 'pimpinan', label: 'Kepala Bidang', type: 'text', required: false, placeholder: 'Nama kepala bidang' },
      ] },
      { code: 'seksi', name: 'Seksi / Subbagian / Tim Kerja', attribute_schema: [
        { key: 'koordinator', label: 'Koordinator / Ketua Tim', type: 'text', required: false, placeholder: 'Nama koordinator' },
      ] },
    ],
  },
  {
    label: 'Wilayah (Kecamatan → RT)',
    code: 'wilayah_pemerintahan',
    name: 'Wilayah Pemerintahan',
    description: 'Hierarki kewilayahan berjenjang dari Kecamatan, Kelurahan, RW, hingga RT.',
    levels: [
      { code: 'kecamatan', name: 'Kecamatan', attribute_schema: [
        { key: 'kode_wilayah', label: 'Kode Wilayah Kemendagri', type: 'text', required: false, placeholder: 'Mis. 32.76.06' },
        { key: 'camat', label: 'Nama Camat', type: 'text', required: false, placeholder: 'Nama camat' },
      ] },
      { code: 'kelurahan', name: 'Kelurahan', attribute_schema: [
        { key: 'kode_wilayah', label: 'Kode Kelurahan', type: 'text', required: false, placeholder: 'Mis. 32.76.06.1001' },
        { key: 'lurah', label: 'Nama Lurah', type: 'text', required: false, placeholder: 'Nama lurah' },
      ] },
      { code: 'rw', name: 'RW', attribute_schema: [
        { key: 'nomor_rw', label: 'Nomor RW', type: 'text', required: false, placeholder: 'Mis. 001' },
        { key: 'ketua_rw', label: 'Ketua RW', type: 'text', required: false, placeholder: 'Nama ketua RW' },
      ] },
      { code: 'rt', name: 'RT', attribute_schema: [
        { key: 'nomor_rt', label: 'Nomor RT', type: 'text', required: false, placeholder: 'Mis. 002' },
        { key: 'ketua_rt', label: 'Ketua RT', type: 'text', required: false, placeholder: 'Nama ketua RT' },
      ] },
    ],
  },
  {
    label: 'Departemen Riset & Sub',
    code: 'departemen_riset',
    name: 'Departemen Riset & Pengembangan',
    description: 'Pola struktur fleksibel untuk departemen riset, sub departemen, dan unit/kelompok kerja.',
    levels: [
      { code: 'departemen', name: 'Departemen Riset', attribute_schema: [
        { key: 'fokus_riset', label: 'Bidang Fokus', type: 'text', required: false, placeholder: 'Mis. Analitik & Kebijakan Publik' },
        { key: 'pimpinan', label: 'Kepala Departemen', type: 'text', required: false, placeholder: 'Nama pimpinan' },
      ] },
      { code: 'sub_departemen', name: 'Sub Departemen', attribute_schema: [
        { key: 'koordinator', label: 'Koordinator Sub', type: 'text', required: false, placeholder: 'Nama koordinator' },
      ] },
      { code: 'kelompok_riset', name: 'Level Sub Lainnya / Tim Riset', attribute_schema: [
        { key: 'lokasi_lab', label: 'Lokasi / Ruang Kerja', type: 'text', required: false, placeholder: 'Gedung / ruang' },
      ] },
    ],
  },
];

const ATTR_TYPES = [
  ['text', 'Teks singkat'],
  ['textarea', 'Paragraf'],
  ['number', 'Angka'],
  ['email', 'Email'],
  ['phone', 'Telepon'],
  ['url', 'Tautan URL'],
];

function slugify(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
}

export function PatternsPanel({ entity, patterns, canManage, onChanged, onMessage }) {
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function openNew() {
    setError('');
    setEditing({
      isNew: true,
      code: '',
      name: '',
      description: '',
      active: true,
      levels: [{ code: 'tingkat_1', name: 'Tingkat 1', attribute_schema: [] }],
    });
  }

  function openEdit(pattern) {
    setError('');
    setEditing({
      isNew: false,
      id: pattern.id,
      code: pattern.code,
      name: pattern.name,
      description: pattern.description || '',
      active: pattern.active,
      levels: (pattern.levels || []).map((lvl) => ({
        id: lvl.id,
        code: lvl.code,
        name: lvl.name,
        attribute_schema: (lvl.attribute_schema || []).map((item) => ({ ...item })),
      })),
    });
  }

  function applyPreset(preset) {
    setEditing((prev) => ({
      ...prev,
      code: prev.isNew ? preset.code : prev.code,
      name: preset.name,
      description: preset.description,
      levels: preset.levels.map((lvl) => ({
        code: lvl.code,
        name: lvl.name,
        attribute_schema: lvl.attribute_schema.map((a) => ({ ...a })),
      })),
    }));
  }

  function updateLevel(index, patch) {
    setEditing((prev) => ({
      ...prev,
      levels: prev.levels.map((lvl, idx) => (idx === index ? { ...lvl, ...patch } : lvl)),
    }));
  }

  function addLevel() {
    setEditing((prev) => {
      if (prev.levels.length >= 10) return prev;
      const n = prev.levels.length + 1;
      return {
        ...prev,
        levels: [...prev.levels, { code: 'level_' + n, name: 'Level Sub ' + n, attribute_schema: [] }],
      };
    });
  }

  function removeLevel(index) {
    setEditing((prev) => (prev.levels.length <= 1 ? prev : {
      ...prev,
      levels: prev.levels.filter((_, idx) => idx !== index),
    }));
  }

  function moveLevel(index, delta) {
    setEditing((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.levels.length) return prev;
      const copy = [...prev.levels];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return { ...prev, levels: copy };
    });
  }

  function addLevelAttr(levelIndex) {
    setEditing((prev) => ({
      ...prev,
      levels: prev.levels.map((lvl, idx) => (idx === levelIndex ? {
        ...lvl,
        attribute_schema: [...lvl.attribute_schema, { key: '', label: '', type: 'text', required: false, placeholder: '' }],
      } : lvl)),
    }));
  }

  function updateLevelAttr(levelIndex, attrIndex, patch) {
    setEditing((prev) => ({
      ...prev,
      levels: prev.levels.map((lvl, idx) => (idx === levelIndex ? {
        ...lvl,
        attribute_schema: lvl.attribute_schema.map((item, aIdx) => (aIdx === attrIndex ? { ...item, ...patch } : item)),
      } : lvl)),
    }));
  }

  function removeLevelAttr(levelIndex, attrIndex) {
    setEditing((prev) => ({
      ...prev,
      levels: prev.levels.map((lvl, idx) => (idx === levelIndex ? {
        ...lvl,
        attribute_schema: lvl.attribute_schema.filter((_, aIdx) => aIdx !== attrIndex),
      } : lvl)),
    }));
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = {
        code: editing.code,
        name: editing.name,
        description: editing.description,
        active: editing.active,
        levels: editing.levels.map((lvl, idx) => ({
          ...(lvl.id ? { id: lvl.id } : {}),
          depth: idx + 1,
          code: lvl.code,
          name: lvl.name,
          attribute_schema: lvl.attribute_schema.filter((a) => a.key.trim() || a.label.trim()),
        })),
      };
      if (editing.isNew) {
        await iam('/entities/' + entity + '/rbac/patterns', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        onMessage('Pola organisasi "' + editing.name + '" berhasil dibuat.');
      } else {
        await iam('/entities/' + entity + '/rbac/patterns/' + editing.id, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        onMessage('Pola organisasi "' + editing.name + '" berhasil diperbarui.');
      }
      setEditing(null);
      await onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!deleteTarget) return;
    const pattern = deleteTarget;
    setBusy(true);
    setError('');
    try {
      await iam('/entities/' + entity + '/rbac/patterns/' + pattern.id, { method: 'DELETE' });
      setDeleteTarget(null);
      onMessage('Pola organisasi "' + pattern.name + '" telah dihapus.');
      await onChanged();
    } catch (failure) {
      setError(failure.message);
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  }

  return <section className="rbac-section" aria-label="Pola dan level sub organisasi">
    <div className="rbac-section-head">
      <div>
        <h2>Pola Organisasi &amp; Level Sub Organisasi</h2>
        <p className="rbac-muted">Definisikan jenjang struktur organisasi (misal Dinas → Bidang, Kecamatan → Kelurahan → RW → RT, atau Departemen Riset → Sub → Tim) beserta atribut tiap level.</p>
      </div>
      {canManage && <button type="button" onClick={openNew}><Icon name="plus" size={16} /> Tambah pola organisasi</button>}
    </div>
    {error && !editing && <p role="alert" className="error">{error}</p>}
    {patterns.length === 0 ? (
      <div className="rbac-empty">
        <p>Belum ada pola organisasi pada entitas ini. Buat pola pertama untuk menata hierarki struktur dan atributnya.</p>
        {canManage && <button type="button" onClick={openNew}>Buat pola pertama</button>}
      </div>
    ) : (
      <div className="rbac-card-grid">
        {patterns.map((pattern) => (
          <article key={pattern.id} className="rbac-card">
            <div className="rbac-card-head">
              <div>
                <h3>{pattern.name}</h3>
                <span className="rbac-code">{pattern.code}</span>
              </div>
              <span className={'rbac-badge ' + (pattern.active ? 'ok' : 'muted')}>{pattern.active ? 'Aktif' : 'Nonaktif'}</span>
            </div>
            {pattern.description && <p className="rbac-card-desc">{pattern.description}</p>}
            <ol className="rbac-level-chain" aria-label={'Level pola ' + pattern.name}>
              {pattern.levels.map((lvl) => (
                <li key={lvl.id || lvl.depth}>
                  <span className="rbac-level-num">Lv {lvl.depth}</span>
                  <strong>{lvl.name}</strong>
                  <span className="rbac-code-inline">{lvl.code}</span>
                  {lvl.attribute_schema?.length > 0 && (
                    <small className="rbac-attr-hint">Atribut: {lvl.attribute_schema.map((a) => a.label).join(', ')}</small>
                  )}
                </li>
              ))}
            </ol>
            <div className="rbac-card-foot">
              <small>{pattern.structure_count} struktur memakai pola ini</small>
              {canManage && <div className="rbac-inline-actions">
                <button type="button" className="secondary" onClick={() => openEdit(pattern)}>Ubah</button>
                <button type="button" className="secondary danger-text" disabled={pattern.structure_count > 0}
                  title={pattern.structure_count > 0 ? 'Tidak dapat dihapus karena masih digunakan struktur' : 'Hapus pola'}
                  onClick={() => setDeleteTarget(pattern)}>Hapus</button>
              </div>}
            </div>
          </article>
        ))}
      </div>
    )}
    {deleteTarget && (
      <ConfirmDialog title="Hapus pola organisasi?" message={'Hapus pola "' + deleteTarget.name + '" beserta seluruh definisi levelnya?'}
        confirmLabel="Hapus pola" danger busy={busy} onCancel={() => setDeleteTarget(null)} onConfirm={confirmRemove} />
    )}

    {editing && (
      <WorkspaceDialog title={editing.isNew ? 'Tambah Pola Organisasi' : 'Ubah Pola Organisasi'} className="rbac-dialog-wide" onClose={() => setEditing(null)}>
        {editing.isNew && (
          <div className="rbac-presets">
            <span>Isi cepat contoh pola:</span>
            {PATTERN_PRESETS.map((preset) => (
              <button key={preset.code} type="button" className="secondary" onClick={() => applyPreset(preset)}>{preset.label}</button>
            ))}
          </div>
        )}
        <form onSubmit={save} className="rbac-form" aria-busy={busy}>
          <div className="rbac-two-col">
            <div>
              <label htmlFor="pat-name">Nama pola organisasi</label>
              <input id="pat-name" required minLength={2} maxLength={120} value={editing.name}
                onChange={(e) => {
                  const next = e.target.value;
                  setEditing((prev) => ({ ...prev, name: next, code: prev.isNew && !prev.codeTouched ? slugify(next) : prev.code }));
                }} />
            </div>
            <div>
              <label htmlFor="pat-code">Kode unik pola</label>
              <input id="pat-code" required minLength={2} maxLength={48} disabled={!editing.isNew} value={editing.code}
                pattern="[a-z0-9][a-z0-9_-]{1,47}" placeholder="mis. perangkat_daerah"
                onChange={(e) => setEditing((prev) => ({ ...prev, code: e.target.value.toLowerCase(), codeTouched: true }))} />
            </div>
          </div>
          <div>
            <label htmlFor="pat-desc">Deskripsi</label>
            <textarea id="pat-desc" rows={2} maxLength={400} value={editing.description}
              onChange={(e) => setEditing((prev) => ({ ...prev, description: e.target.value }))} />
          </div>
          {!editing.isNew && (
            <label className="rbac-check-row">
              <input type="checkbox" checked={editing.active} onChange={(e) => setEditing((prev) => ({ ...prev, active: e.target.checked }))} />
              <span>Pola organisasi aktif</span>
            </label>
          )}

          <div className="rbac-subblock">
            <div className="rbac-subblock-head">
              <h3>Urutan Level Sub Organisasi (1–10 level)</h3>
              <button type="button" className="secondary" disabled={editing.levels.length >= 10} onClick={addLevel}>
                <Icon name="plus" size={16} /> Tambah level
              </button>
            </div>
            {editing.levels.map((lvl, idx) => (
              <div key={lvl.id || 'new-' + idx} className="rbac-level-editor">
                <div className="rbac-level-editor-head">
                  <strong>Level {idx + 1}</strong>
                  <div className="rbac-inline-actions">
                    <button type="button" className="secondary" disabled={idx === 0} aria-label="Naikkan level" onClick={() => moveLevel(idx, -1)}>↑</button>
                    <button type="button" className="secondary" disabled={idx === editing.levels.length - 1} aria-label="Turunkan level" onClick={() => moveLevel(idx, 1)}>↓</button>
                    <button type="button" className="secondary danger-text" disabled={editing.levels.length <= 1} onClick={() => removeLevel(idx)}>Hapus</button>
                  </div>
                </div>
                <div className="rbac-two-col">
                  <div>
                    <label htmlFor={'lvl-name-' + idx}>Nama level</label>
                    <input id={'lvl-name-' + idx} required minLength={2} maxLength={120} value={lvl.name}
                      onChange={(e) => updateLevel(idx, { name: e.target.value, code: lvl.id ? lvl.code : slugify(e.target.value) || lvl.code })} />
                  </div>
                  <div>
                    <label htmlFor={'lvl-code-' + idx}>Kode level</label>
                    <input id={'lvl-code-' + idx} required minLength={2} maxLength={48} value={lvl.code}
                      pattern="[a-z0-9][a-z0-9_-]{1,47}"
                      onChange={(e) => updateLevel(idx, { code: e.target.value.toLowerCase() })} />
                  </div>
                </div>

                <div className="rbac-attr-builder">
                  <div className="rbac-subblock-head">
                    <small>Definisi atribut khusus level ini ({lvl.attribute_schema.length})</small>
                    <button type="button" className="secondary" onClick={() => addLevelAttr(idx)}>+ Atribut level</button>
                  </div>
                  {lvl.attribute_schema.map((attr, aIdx) => (
                    <div key={aIdx} className="rbac-attr-row">
                      <input aria-label="Label atribut" placeholder="Label (mis. Nama Pimpinan)" value={attr.label}
                        onChange={(e) => updateLevelAttr(idx, aIdx, { label: e.target.value, key: attr.key || slugify(e.target.value) })} />
                      <input aria-label="Kunci atribut" placeholder="kunci_atribut" value={attr.key}
                        onChange={(e) => updateLevelAttr(idx, aIdx, { key: e.target.value.toLowerCase() })} />
                      <Select2 aria-label="Tipe atribut" size="sm" value={attr.type} searchPlaceholder="Cari tipe atribut…" onChange={(e) => updateLevelAttr(idx, aIdx, { type: e.target.value })}>
                        {ATTR_TYPES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                      </Select2>
                      <label className="rbac-check-inline">
                        <input type="checkbox" checked={Boolean(attr.required)} onChange={(e) => updateLevelAttr(idx, aIdx, { required: e.target.checked })} />
                        <span>Wajib</span>
                      </label>
                      <button type="button" className="secondary danger-text" aria-label="Hapus atribut" onClick={() => removeLevelAttr(idx, aIdx)}>×</button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {error && <p role="alert" className="error">{error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" onClick={() => setEditing(null)}>Batal</button>
            <button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan pola'}</button>
          </div>
        </form>
      </WorkspaceDialog>
    )}
  </section>;
}

export function StructuresPanel({ entity, patterns, structures, capabilities, onChanged, onMessage }) {
  const [query, setQuery] = useState('');
  const [patternFilter, setPatternFilter] = useState('');
  const [view, setView] = useState('tree');
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const patternMap = useMemo(() => Object.fromEntries(patterns.map((p) => [p.id, p])), [patterns]);
  const structureMap = useMemo(() => Object.fromEntries(structures.map((s) => [s.id, s])), [structures]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('id');
    return structures.filter((item) => {
      if (patternFilter === '__none__' && item.pattern_id) return false;
      if (patternFilter && patternFilter !== '__none__' && item.pattern_id !== patternFilter) return false;
      if (!q) return true;
      const attrs = Object.entries(item.attributes || {}).map(([k, v]) => k + ' ' + v).join(' ');
      const haystack = [item.name, item.code, item.pattern_name, item.level_name, (item.path || []).join(' '), attrs].join(' ').toLocaleLowerCase('id');
      return haystack.includes(q);
    });
  }, [structures, query, patternFilter]);

  const { treeRows, parentIDs } = useMemo(() => {
    const childrenByParent = new Map();
    const visibleIDs = new Set(filtered.map((s) => s.id));
    for (const item of filtered) {
      const parentKey = item.parent_unit_id && visibleIDs.has(item.parent_unit_id) ? item.parent_unit_id : '';
      if (!childrenByParent.has(parentKey)) childrenByParent.set(parentKey, []);
      childrenByParent.get(parentKey).push(item);
    }
    const parents = [];
    const ordered = [];
    const searching = Boolean(query.trim());
    function walk(parentKey, indent) {
      const list = childrenByParent.get(parentKey) || [];
      for (const node of list) {
        const hasVisibleChildren = (childrenByParent.get(node.id) || []).length > 0;
        if (hasVisibleChildren) parents.push(node.id);
        const isCollapsed = !searching && collapsed.has(node.id);
        ordered.push({ ...node, indent, hasVisibleChildren, isCollapsed });
        if (!isCollapsed) walk(node.id, indent + 1);
      }
    }
    walk('', 0);
    return { treeRows: ordered, parentIDs: parents };
  }, [filtered, collapsed, query]);

  function toggleBranch(id) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function canEditNode(node) {
    if (!capabilities?.can_manage_structures) return false;
    if (capabilities.is_entity_admin) return true;
    return capabilities.managed_unit_ids?.includes(node.id);
  }

  function openNew(parentNode = null) {
    setError('');
    let patternID = '';
    let levelID = '';
    if (parentNode && parentNode.pattern_id) {
      const pat = patternMap[parentNode.pattern_id];
      const nextLvl = pat?.levels?.find((l) => l.depth === (parentNode.level_depth || 0) + 1);
      if (nextLvl) {
        patternID = parentNode.pattern_id;
        levelID = nextLvl.id;
      }
    } else if (!parentNode && patterns.length === 1 && patterns[0].levels?.length > 0) {
      patternID = patterns[0].id;
      levelID = patterns[0].levels[0].id;
    }
    setEditing({
      isNew: true,
      name: '',
      code: '',
      parent_unit_id: parentNode ? parentNode.id : '',
      pattern_id: patternID,
      level_id: levelID,
      active: true,
      attributes: {},
      customAttrs: [],
    });
  }

  function openEdit(node) {
    setError('');
    const pat = patternMap[node.pattern_id];
    const lvl = pat?.levels?.find((l) => l.id === node.level_id);
    const schemaKeys = new Set((lvl?.attribute_schema || []).map((a) => a.key));
    const schemaAttrs = {};
    const customAttrs = [];
    for (const [k, v] of Object.entries(node.attributes || {})) {
      if (schemaKeys.has(k)) schemaAttrs[k] = v;
      else customAttrs.push({ key: k, value: v });
    }
    setEditing({
      isNew: false,
      id: node.id,
      name: node.name,
      code: node.code || '',
      parent_unit_id: node.parent_unit_id || '',
      pattern_id: node.pattern_id || '',
      level_id: node.level_id || '',
      active: node.active,
      attributes: schemaAttrs,
      customAttrs,
    });
  }

  const selectedPattern = editing?.pattern_id ? patternMap[editing.pattern_id] : null;
  const selectedLevel = selectedPattern?.levels?.find((l) => l.id === editing?.level_id) || null;

  const validParentOptions = useMemo(() => {
    if (!editing) return [];
    return structures.filter((candidate) => {
      if (!candidate.active) return false;
      if (!editing.isNew && candidate.id === editing.id) return false;
      if (!capabilities?.is_entity_admin && !capabilities?.managed_unit_ids?.includes(candidate.id)) return false;
      if (selectedLevel) {
        if (selectedLevel.depth === 1) return false;
        return candidate.pattern_id === editing.pattern_id && candidate.level_depth === selectedLevel.depth - 1;
      }
      return true;
    });
  }, [editing, structures, selectedLevel, capabilities]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const mergedAttrs = { ...(editing.attributes || {}) };
      for (const row of editing.customAttrs || []) {
        const k = row.key.trim();
        const v = row.value.trim();
        if (k && v) mergedAttrs[k] = v;
      }
      const body = {
        name: editing.name,
        code: editing.code,
        parent_unit_id: selectedLevel?.depth === 1 ? '' : editing.parent_unit_id,
        pattern_id: editing.pattern_id,
        level_id: editing.level_id,
        attributes: mergedAttrs,
        active: editing.active,
      };
      if (editing.isNew) {
        await iam('/entities/' + entity + '/rbac/structures', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        onMessage('Struktur "' + editing.name + '" berhasil ditambahkan.');
      } else {
        await iam('/entities/' + entity + '/rbac/structures/' + editing.id, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        onMessage('Struktur "' + editing.name + '" berhasil diperbarui.');
      }
      setEditing(null);
      await onChanged();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!deleteTarget) return;
    const node = deleteTarget;
    setBusy(true);
    setError('');
    try {
      await iam('/entities/' + entity + '/rbac/structures/' + node.id, { method: 'DELETE' });
      setDeleteTarget(null);
      onMessage('Struktur "' + node.name + '" telah dihapus.');
      await onChanged();
    } catch (failure) {
      setError(failure.message);
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  }

  return <section className="rbac-section" aria-label="Struktur organisasi dan atribut">
    <div className="rbac-section-head">
      <div>
        <h2>Nama Struktur &amp; Atribut</h2>
        <p className="rbac-muted">Kelola unit/sub-organisasi berdasarkan pola hierarki beserta kode, induk, dan atribut khususnya.</p>
      </div>
      {capabilities?.can_manage_structures && (capabilities.is_entity_admin || capabilities.managed_unit_ids?.length > 0) && (
        <div className="draft-actions">
          <button type="button" className="secondary" onClick={() => setBulkImportOpen(true)}>
            <Icon name="upload" size={16} /> Impor CSV
          </button>
          <button type="button" onClick={() => openNew(capabilities.is_entity_admin ? null : structureMap[capabilities.managed_unit_ids[0]])}>
            <Icon name="plus" size={16} /> Tambah struktur
          </button>
        </div>
      )}
    </div>

    <div className="rbac-toolbar">
      <input type="search" aria-label="Cari struktur atau atribut" placeholder="Cari nama, kode, jalur, atau atribut…"
        value={query} onChange={(e) => setQuery(e.target.value)} />
      <Select2 aria-label="Filter pola organisasi" value={patternFilter} allowClear clearValue=""
        searchPlaceholder="Cari pola organisasi…" onChange={(e) => setPatternFilter(e.target.value)}>
        <option value="">Semua pola organisasi</option>
        {patterns.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="__none__">Tanpa pola (unit bawaan)</option>
      </Select2>
      <div className="rbac-view-toggle" role="group" aria-label="Mode tampilan struktur">
        <button type="button" className={view === 'tree' ? '' : 'secondary'} onClick={() => setView('tree')}>Pohon</button>
        <button type="button" className={view === 'table' ? '' : 'secondary'} onClick={() => setView('table')}>Tabel</button>
      </div>
      {view === 'tree' && parentIDs.length > 0 && (
        <div className="rbac-view-toggle">
          <button type="button" className="secondary" onClick={() => setCollapsed(new Set())}>Perluas semua</button>
          <button type="button" className="secondary" onClick={() => setCollapsed(new Set(parentIDs))}>Ringkas semua</button>
        </div>
      )}
    </div>

    {error && !editing && <p role="alert" className="error">{error}</p>}

    {filtered.length === 0 ? (
      <div className="rbac-empty"><p>Tidak ada struktur organisasi yang cocok dengan filter saat ini.</p></div>
    ) : view === 'tree' ? (
      <div className="rbac-tree" role="list" aria-label="Hierarki struktur organisasi">
        {treeRows.map((node) => {
          const pat = patternMap[node.pattern_id];
          const hasNextLevel = !pat || pat.levels?.some((l) => l.depth === (node.level_depth || 0) + 1);
          const attrEntries = Object.entries(node.attributes || {});
          return (
            <div key={node.id} role="listitem" className="rbac-tree-row" style={{ '--depth': node.indent }}>
              <div className="rbac-tree-main">
                <div className="rbac-tree-title">
                  {node.hasVisibleChildren ? (
                    <button type="button" className="secondary rbac-tree-toggle"
                      aria-expanded={!node.isCollapsed}
                      aria-label={(node.isCollapsed ? 'Perluas cabang ' : 'Ringkas cabang ') + node.name}
                      onClick={() => toggleBranch(node.id)}>{node.isCollapsed ? '▸' : '▾'}</button>
                  ) : <span className="rbac-tree-spacer" aria-hidden="true" />}
                  {node.level_name && <span className="rbac-badge level">Lv {node.level_depth} · {node.level_name}</span>}
                  <strong>{node.name}</strong>
                  {node.code && <span className="rbac-code">{node.code}</span>}
                  {!node.active && <span className="rbac-badge muted">Nonaktif</span>}
                </div>
                <div className="rbac-tree-meta">
                  <span>{node.path?.join(' › ')}</span>
                  <span>{node.child_count} sub · {node.assignment_count} penugasan</span>
                </div>
                {attrEntries.length > 0 && (
                  <div className="rbac-attr-chips">
                    {attrEntries.map(([k, v]) => <span key={k} className="rbac-chip"><strong>{k}:</strong> {v}</span>)}
                  </div>
                )}
              </div>
              {canEditNode(node) && (
                <div className="rbac-inline-actions">
                  {node.active && hasNextLevel && <button type="button" className="secondary" onClick={() => openNew(node)}>+ Sub</button>}
                  <button type="button" className="secondary" onClick={() => openEdit(node)}>Ubah</button>
                  <button type="button" className="secondary danger-text" disabled={node.child_count > 0 || node.assignment_count > 0}
                    onClick={() => setDeleteTarget(node)}>Hapus</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    ) : (
      <DataTable
        label="Tabel struktur organisasi"
        caption="Daftar struktur organisasi dan atribut hierarki"
        rows={filtered}
        getRowLabel={(r) => r.name}
        defaultSort={{ key: 'path', dir: 'ascending' }}
        searchable
        searchPlaceholder="Saring cepat di tabel struktur…"
        filters={[
          {
            key: 'active',
            label: 'Status struktur',
            searchPlaceholder: 'Cari status…',
            options: [
              { value: '', label: 'Semua status' },
              { value: 'active', label: 'Aktif' },
              { value: 'inactive', label: 'Nonaktif' },
            ],
            match: (row, val) => (val === 'active' ? Boolean(row.active) : !row.active),
          },
        ]}
        exportable
        exportFilename="struktur-organisasi"
        columnToggle
        columns={[
          { key: 'name', label: 'Nama Struktur', header: true, sortValue: (r) => r.name || '', exportValue: (r) => [r.name, r.code ? `(${r.code})` : ''].filter(Boolean).join(' '), render: (r) => <><strong>{r.name}</strong>{r.code && <> <span className="rbac-code">{r.code}</span></>}</> },
          { key: 'path', label: 'Jalur Hierarki', sortValue: (r) => r.path?.join(' › ') || '', exportValue: (r) => r.path?.join(' › ') || '—', render: (r) => r.path?.join(' › ') || '—' },
          { key: 'level', label: 'Pola & Level', sortValue: (r) => `${r.pattern_name || ''} ${String(r.level_depth || 0).padStart(2, '0')} ${r.level_name || ''}`, exportValue: (r) => r.pattern_name ? `${r.pattern_name} · Lv ${r.level_depth} ${r.level_name}` : 'Unit bawaan', render: (r) => r.pattern_name ? `${r.pattern_name} · Lv ${r.level_depth} ${r.level_name}` : 'Unit bawaan' },
          { key: 'attrs', label: 'Atribut', sortValue: (r) => Object.keys(r.attributes || {}).length, exportValue: (r) => Object.keys(r.attributes || {}).length ? Object.entries(r.attributes).map(([k, v]) => `${k}: ${v}`).join('; ') : '—', render: (r) => Object.keys(r.attributes || {}).length ? Object.entries(r.attributes).map(([k, v]) => `${k}: ${v}`).join('; ') : '—' },
          { key: 'status', label: 'Status', sortValue: (r) => r.active ? 1 : 0, exportValue: (r) => r.active ? 'Aktif' : 'Nonaktif', render: (r) => <span className={'rbac-badge ' + (r.active ? 'ok' : 'muted')}>{r.active ? 'Aktif' : 'Nonaktif'}</span> },
          { key: 'actions', label: 'Tindakan', render: (r) => canEditNode(r) ? <div className="rbac-inline-actions">
            <button type="button" className="secondary" onClick={() => openEdit(r)}>Ubah</button>
            <button type="button" className="secondary danger-text" disabled={r.child_count > 0 || r.assignment_count > 0} onClick={() => setDeleteTarget(r)}>Hapus</button>
          </div> : '—' },
        ]}
      />
    )}
    {deleteTarget && (
      <ConfirmDialog title="Hapus struktur organisasi?" message={'Hapus struktur "' + deleteTarget.name + '"?'}
        confirmLabel="Hapus struktur" danger busy={busy} onCancel={() => setDeleteTarget(null)} onConfirm={confirmRemove} />
    )}

    {editing && (
      <WorkspaceDialog title={editing.isNew ? 'Tambah Struktur Organisasi' : 'Ubah Struktur & Atribut'} className="rbac-dialog-wide" onClose={() => setEditing(null)}>
        <form onSubmit={save} className="rbac-form" aria-busy={busy}>
          <div className="rbac-two-col">
            <div>
              <label htmlFor="str-name">Nama struktur</label>
              <input id="str-name" required minLength={2} maxLength={120} value={editing.name}
                placeholder="Mis. Dinas Komunikasi dan Informatika / Kelurahan Kemiri Muka"
                onChange={(e) => setEditing((prev) => ({ ...prev, name: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="str-code">Kode struktur (opsional)</label>
              <input id="str-code" maxLength={48} value={editing.code} pattern="[A-Za-z0-9][A-Za-z0-9._-]{1,47}"
                placeholder="Mis. DISKOMINFO atau KEC-BEJI"
                onChange={(e) => setEditing((prev) => ({ ...prev, code: e.target.value }))} />
            </div>
          </div>

          <div className="rbac-two-col">
            <div>
              <label htmlFor="str-pattern">Pola organisasi</label>
              <Select2 id="str-pattern" value={editing.pattern_id} allowClear clearValue=""
                searchPlaceholder="Cari pola organisasi…" onChange={(e) => {
                const patID = e.target.value;
                const pat = patternMap[patID];
                setEditing((prev) => ({
                  ...prev,
                  pattern_id: patID,
                  level_id: pat?.levels?.[0]?.id || '',
                  parent_unit_id: '',
                }));
              }}>
                <option value="">Tanpa pola (bebas)</option>
                {patterns.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select2>
            </div>
            <div>
              <label htmlFor="str-level">Level sub organisasi</label>
              <Select2 id="str-level" disabled={!selectedPattern} value={editing.level_id}
                searchPlaceholder="Cari level…" onChange={(e) => {
                const lvlID = e.target.value;
                const lvl = selectedPattern?.levels?.find((l) => l.id === lvlID);
                setEditing((prev) => ({
                  ...prev,
                  level_id: lvlID,
                  parent_unit_id: lvl?.depth === 1 ? '' : prev.parent_unit_id,
                }));
              }}>
                <option value="">{selectedPattern ? 'Pilih level' : 'Pilih pola terlebih dahulu'}</option>
                {(selectedPattern?.levels || []).map((l) => <option key={l.id} value={l.id}>Level {l.depth} — {l.name}</option>)}
              </Select2>
            </div>
          </div>

          {(!selectedLevel || selectedLevel.depth > 1) && (
            <div>
              <label htmlFor="str-parent">Struktur induk {selectedLevel?.depth > 1 ? '(wajib level ' + (selectedLevel.depth - 1) + ')' : '(opsional)'}</label>
              <Select2
                id="str-parent"
                required={Boolean(selectedLevel && selectedLevel.depth > 1)}
                value={editing.parent_unit_id}
                allowClear={!selectedLevel || selectedLevel.depth <= 1}
                clearValue=""
                groupTabs="auto"
                dropdownMinWidth={360}
                searchPlaceholder="Cari struktur induk (dinas, kecamatan, bidang)…"
                options={[
                  {
                    value: '',
                    label: selectedLevel?.depth > 1 ? 'Pilih struktur induk…' : 'Tidak ada induk (tingkat teratas)',
                    group: 'Lingkup utama',
                    disabled: Boolean(selectedLevel && selectedLevel.depth > 1),
                  },
                  ...validParentOptions.map((item) => ({
                    value: item.id,
                    label: item.name,
                    badge: item.level_name || '',
                    group: item.level_name || 'Unit kerja',
                    subtitle: item.path?.length > 1 ? item.path.slice(0, -1).join(' › ') : '',
                    keywords: [item.level_name, item.code, item.name, ...(item.path || [])].filter(Boolean).join(' '),
                  })),
                ]}
                onChange={(e) => setEditing((prev) => ({ ...prev, parent_unit_id: e.target.value }))}
              />
            </div>
          )}

          {selectedLevel?.attribute_schema?.length > 0 && (
            <div className="rbac-subblock">
              <h3>Atribut Level {selectedLevel.name}</h3>
              <div className="rbac-two-col">
                {selectedLevel.attribute_schema.map((field) => (
                  <div key={field.key}>
                    <label htmlFor={'attr-' + field.key}>{field.label}{field.required ? ' *' : ''}</label>
                    {field.type === 'textarea' ? (
                      <textarea id={'attr-' + field.key} rows={2} required={field.required} placeholder={field.placeholder || ''}
                        value={editing.attributes[field.key] || ''}
                        onChange={(e) => setEditing((prev) => ({ ...prev, attributes: { ...prev.attributes, [field.key]: e.target.value } }))} />
                    ) : (
                      <input id={'attr-' + field.key} type={field.type === 'phone' ? 'tel' : field.type} required={field.required}
                        placeholder={field.placeholder || ''} value={editing.attributes[field.key] || ''}
                        onChange={(e) => setEditing((prev) => ({ ...prev, attributes: { ...prev.attributes, [field.key]: e.target.value } }))} />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rbac-subblock">
            <div className="rbac-subblock-head">
              <h3>Atribut Tambahan ({editing.customAttrs.length})</h3>
              <button type="button" className="secondary" onClick={() => setEditing((prev) => ({
                ...prev, customAttrs: [...prev.customAttrs, { key: '', value: '' }],
              }))}>+ Tambah atribut</button>
            </div>
            {editing.customAttrs.map((row, idx) => (
              <div key={idx} className="rbac-kv-row">
                <input aria-label="Nama atribut" placeholder="kunci (mis. telepon_kantor)" value={row.key}
                  onChange={(e) => setEditing((prev) => ({
                    ...prev, customAttrs: prev.customAttrs.map((it, i) => (i === idx ? { ...it, key: e.target.value } : it)),
                  }))} />
                <input aria-label="Nilai atribut" placeholder="Nilai atribut" value={row.value}
                  onChange={(e) => setEditing((prev) => ({
                    ...prev, customAttrs: prev.customAttrs.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it)),
                  }))} />
                <button type="button" className="secondary danger-text" aria-label="Hapus baris atribut"
                  onClick={() => setEditing((prev) => ({ ...prev, customAttrs: prev.customAttrs.filter((_, i) => i !== idx) }))}>×</button>
              </div>
            ))}
          </div>

          {!editing.isNew && (
            <label className="rbac-check-row">
              <input type="checkbox" checked={editing.active} onChange={(e) => setEditing((prev) => ({ ...prev, active: e.target.checked }))} />
              <span>Struktur aktif (tampil pada pemilih lingkup kerja)</span>
            </label>
          )}

          {error && <p role="alert" className="error">{error}</p>}
          <div className="rbac-form-foot">
            <button type="button" className="secondary" onClick={() => setEditing(null)}>Batal</button>
            <button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan struktur'}</button>
          </div>
        </form>
      </WorkspaceDialog>
    )}
    {bulkImportOpen && (
      <StructureBulkImportDialog
        entity={entity}
        patterns={patterns}
        structures={structures}
        capabilities={capabilities}
        onClose={() => setBulkImportOpen(false)}
        onCompleted={onChanged}
      />
    )}
  </section>;
}
