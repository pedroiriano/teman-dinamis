import React, { useEffect, useState } from 'react';
import { WorkspaceDialog } from './WorkspaceDialog';

export function showToast(message, kind = 'success') {
  if (!message) return;
  window.dispatchEvent(new CustomEvent('td:toast', { detail: { id: Date.now() + Math.random(), message, kind } }));
}

export function ToastHost() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    function onToast(event) {
      const detail = event.detail;
      if (!detail?.message) return;
      setItems((prev) => [...prev.slice(-2), detail]);
      setTimeout(() => {
        setItems((prev) => prev.filter((item) => item.id !== detail.id));
      }, 4500);
    }
    window.addEventListener('td:toast', onToast);
    return () => window.removeEventListener('td:toast', onToast);
  }, []);

  if (items.length === 0) return null;
  return (
    <div className="td-toast-stack" aria-live="polite" aria-atomic="false">
      {items.map((item) => (
        <div key={item.id} role={item.kind === 'error' ? 'alert' : 'status'} className={'td-toast td-toast-' + item.kind}>
          <span>{item.message}</span>
          <button type="button" className="quiet-button td-toast-close" aria-label="Tutup pemberitahuan"
            onClick={() => setItems((prev) => prev.filter((it) => it.id !== item.id))}>×</button>
        </div>
      ))}
    </div>
  );
}

export function ConfirmDialog({
  title,
  message,
  detail = '',
  confirmLabel = 'Lanjutkan',
  cancelLabel = 'Batal',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  return (
    <WorkspaceDialog title={title} className="confirm-dialog" onClose={() => { if (!busy) onCancel(); }}>
      <div className="confirm-dialog-body">
        <p>{message}</p>
        {detail && <p className="confirm-dialog-detail">{detail}</p>}
        <div className="confirm-dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>{cancelLabel}</button>
          <button type="button" className={danger ? 'danger-action' : ''} disabled={busy} onClick={onConfirm}>
            {busy ? 'Memproses…' : confirmLabel}
          </button>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
