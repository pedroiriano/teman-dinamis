import React from 'react';

const tabs = { questions: 'Pertanyaan', responses: 'Respons', settings: 'Pengaturan' };
const ids = Object.keys(tabs);

export function initialEditorTab() {
  const requested = new URLSearchParams(location.hash.slice(1)).get('tab');
  return ids.includes(requested) ? requested : 'questions';
}

export function EditorTabs({ active, onSelect }) {
  return <div className="editor-tabs" role="tablist" aria-label="Bagian penyusun">
    {ids.map((id, index) => <button key={id} type="button" role="tab" id={'editor-tab-' + id}
      aria-controls={'editor-panel-' + id} aria-selected={active === id} tabIndex={active === id ? 0 : -1}
      onClick={() => onSelect(id)} onKeyDown={(event) => {
        let target;
        if (event.key === 'ArrowRight') target = ids[(index + 1) % ids.length];
        if (event.key === 'ArrowLeft') target = ids[(index + ids.length - 1) % ids.length];
        if (event.key === 'Home') target = ids[0];
        if (event.key === 'End') target = ids.at(-1);
        if (!target) return;
        event.preventDefault();
        onSelect(target);
        document.getElementById('editor-tab-' + target)?.focus();
      }}>{tabs[id]}</button>)}
  </div>;
}

export function EditorPanel({ name, active, children }) {
  return <section role="tabpanel" className="editor-tab-panel" id={'editor-panel-' + name}
    aria-labelledby={'editor-tab-' + name} hidden={name !== active}>{children}</section>;
}
