import { Select2 } from './Select2';
import React, { useEffect, useRef, useState } from 'react';
import { request } from '../api/http';

const roleNames = { NONE: 'Tanpa kolaborasi', VIEW: 'Lihat', EDIT: 'Edit' };

export function AccessPanel({ draftId, entity, unit }) {
  const base = '/api/forms/entities/' + entity + '/drafts/' + draftId + '/access';
  const query = (params = {}) => '?' + new URLSearchParams({ unit, ...params });
  const [open, setOpen] = useState(false);
  const [grants, setGrants] = useState(null);
  const [after, setAfter] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState('');
  const [lastSearch, setLastSearch] = useState('');
  const [matches, setMatches] = useState(null);
  const [selection, setSelection] = useState(null);
  const [role, setRole] = useState('NONE');
  const [grader, setGrader] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const searchInput = useRef(null);
  const roleInput = useRef(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setGrants(null);
    request(base, query({ after }), { signal: controller.signal }).then(setGrants).catch((error) => {
      if (!controller.signal.aborted) setProblem(error.message);
    });
    return () => controller.abort();
  }, [base, unit, after, refresh, open]);

  useEffect(() => {
    if (selection?.id) roleInput.current?.focus();
  }, [selection?.id]);

  async function find(text, cursor = '') {
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      setMatches(await request(base, '/candidates' + query(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: text.trim(), after: cursor }),
      }));
      setLastSearch(text.trim());
    } catch (error) {
      setProblem(error.message);
    } finally {
      setBusy(false);
    }
  }

  function select(grant) {
    setProblem('');
    setNotice('');
    setSelection(grant);
    setRole(grant.access_role);
    setGrader(grant.grader);
  }

  async function selectCandidate(id) {
    setBusy(true);
    setProblem('');
    try {
      select(await request(base, '/' + encodeURIComponent(id) + query()));
    } catch (error) {
      setProblem(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      await request(base, '/' + encodeURIComponent(selection.id) + query(), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_role: role, grader, revision: selection.revision }),
      });
      setSelection(null);
      setAfter('');
      setRefresh((value) => value + 1);
      setNotice(role === 'NONE' && !grader ? 'Akses dicabut.' : 'Akses disimpan.');
      searchInput.current?.focus();
    } catch (error) {
      if (error.status === 409) setRefresh((value) => value + 1);
      setProblem(error.status === 409
        ? 'Akses telah berubah. Pilihan Anda masih tersimpan di panel ini. Batal, lalu pilih kembali akun untuk memakai izin terbaru.'
        : error.message);
    } finally {
      setBusy(false);
    }
  }

  return <details className="publication-panel access-panel" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Kelola akses</summary>
    <section aria-label="Kelola akses">
      <p>Pilih akun dalam lingkup formulir. Akses Penilai dapat diberikan secara terpisah dari Lihat atau Edit.</p>
      {problem && <p role="alert" className="error">{problem}</p>}
      <p className={notice ? '' : 'visually-hidden'} role="status">{notice}</p>
      <form className="config-grid" onSubmit={(event) => { event.preventDefault(); find(search); }}>
        <label>Cari akun melalui email
          <input ref={searchInput} type="search" value={search} minLength={3} maxLength={100} required
            onChange={(event) => setSearch(event.target.value)} />
        </label>
        <button type="submit" className="secondary" disabled={busy || search.trim().length < 3}>Cari akun</button>
      </form>
      {matches && <div>
        <h4>Hasil pencarian</h4>
        {matches.items.length === 0 && <p>Tidak ada akun yang cocok dalam lingkup formulir.</p>}
        <ul className="draft-list">{matches.items.map((item) => <li key={item.id}>
          <button type="button" className="secondary" disabled={busy} onClick={() => selectCandidate(item.id)}>
            Pilih {item.email}
          </button>
        </li>)}</ul>
        {matches.next_cursor && <button type="button" className="secondary" disabled={busy}
          onClick={() => find(lastSearch, matches.next_cursor)}>Hasil berikutnya</button>}
      </div>}
      {selection && <form onSubmit={save}>
        <fieldset className="publication-settings" disabled={busy}>
          <legend>Akses untuk {selection.email || 'akun ' + selection.id}</legend>
          {!selection.eligible && <p>Penugasan IAM akun ini tidak aktif pada lingkup formulir. Anda dapat mencabut aksesnya.</p>}
          <label>Akses kolaborasi
            <Select2 ref={roleInput} value={role} onChange={(event) => setRole(event.target.value)}>
              {Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}
                disabled={!selection.eligible && value !== 'NONE' && value !== selection.access_role}>{label}</option>)}
            </Select2>
          </label>
          <label className="checkbox-label"><input type="checkbox" checked={grader}
            disabled={!selection.eligible && !selection.grader}
            onChange={(event) => setGrader(event.target.checked)} />Penilai</label>
          <div className="draft-actions">
            <button type="submit" disabled={role === selection.access_role && grader === selection.grader}>Simpan akses</button>
            <button type="button" className="secondary" onClick={() => {
              setSelection(null);
              setProblem('');
              searchInput.current?.focus();
            }}>Batal</button>
          </div>
        </fieldset>
      </form>}
      <h4>Akses yang diberikan</h4>
      {!grants && !problem && <p role="status">Memuat akses…</p>}
      {grants?.items.length === 0 && <p>Belum ada akses yang diberikan.</p>}
      <ul className="draft-list">{grants?.items.map((item) => <li key={item.id}>
        <button type="button" className="secondary" disabled={busy} onClick={() => select(item)}>
          Kelola {item.email || 'akun ' + item.id}
          <small>{roleNames[item.access_role]}{item.grader && ' · Penilai'}{!item.eligible && ' · Penugasan IAM tidak aktif'}</small>
        </button>
      </li>)}</ul>
      <div className="draft-actions">
        {after && <button type="button" className="secondary" disabled={busy} onClick={() => setAfter('')}>Akses halaman awal</button>}
        {grants?.next_cursor && <button type="button" className="secondary" disabled={busy}
          onClick={() => setAfter(grants.next_cursor)}>Akses berikutnya</button>}
        <button type="button" className="secondary" disabled={busy}
          onClick={() => { setProblem(''); setRefresh((value) => value + 1); }}>Perbarui daftar akses</button>
      </div>
    </section>
  </details>;
}
