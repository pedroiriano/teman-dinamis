import React, { useRef, useState } from 'react';
import { WorkspaceDialog } from './WorkspaceDialog';

const palettes = [
  { id: 'botani', name: 'Botani Ceria' },
  { id: 'langit', name: 'Langit Pagi' },
  { id: 'persik', name: 'Persik Hangat' },
  { id: 'mint', name: 'Mint Segar' },
  { id: 'lavender', name: 'Lavender Senja' },
];
const storageKey = 'td-aura-theme';

// Terapkan pada ruang kerja sebelum React merender. Rute responden memakai tema terbitnya sendiri.
export function initializeAuraTheme() {
  let saved;
  try {
    saved = window.localStorage.getItem(storageKey);
  } catch {
    // Peramban dapat memblokir penyimpanan walaupun aplikasi tetap dapat digunakan.
  }
  document.documentElement.dataset.aura = palettes.find(({ id }) => id === saved)?.id ?? palettes[0].id;
}

export function AuraTheme({ onClose }) {
  const [selected, setSelected] = useState(() => document.documentElement.dataset.aura);
  const selectedOption = useRef(null);
  const [storageUnavailable, setStorageUnavailable] = useState(false);

  function choose(id) {
    document.documentElement.dataset.aura = id;
    setSelected(id);
    try {
      window.localStorage.setItem(storageKey, id);
      setStorageUnavailable(false);
    } catch {
      setStorageUnavailable(true);
    }
  }

  return <WorkspaceDialog title="Tema Suasana Aura" onClose={onClose} className="aura-dialog" initialFocus={selectedOption}>
    <p className="muted aura-intro">Pilih warna ruang kerja. Tema langsung diterapkan dan disimpan di peramban ini.</p>
    <fieldset className="aura-options">
      <legend>Pilihan suasana</legend>
      <div className="aura-grid">
        {palettes.map(({ id, name }) => <label className="aura-option" key={id}>
          <span className="aura-swatch" data-aura={id} aria-hidden="true"><i /><i /><i /></span>
          <span className="aura-option-label">
            <input type="radio" name="aura" value={id} checked={selected === id}
              ref={selected === id ? selectedOption : undefined} onChange={() => choose(id)} />
            <span>{name}</span>
          </span>
        </label>)}
      </div>
    </fieldset>
    {storageUnavailable && <p role="status" className="muted">Peramban memblokir penyimpanan. Tema berlaku hingga halaman dimuat ulang.</p>}
  </WorkspaceDialog>;
}
