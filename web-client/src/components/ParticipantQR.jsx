import React, { useEffect, useRef, useState } from 'react';

export function ParticipantQR({ url }) {
  const canvas = useRef(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (!open) return;
    let current = true;
    setStatus('');
    import('qrcode-generator').then(({ default: qrcode }) => {
      if (!current || !canvas.current) return;
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      const count = qr.getModuleCount(), cell = 5, margin = 4;
      const surface = canvas.current;
      surface.width = surface.height = (count + margin * 2) * cell;
      const context = surface.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, surface.width, surface.height);
      context.fillStyle = '#000';
      for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
          if (qr.isDark(row, col)) context.fillRect((col + margin) * cell, (row + margin) * cell, cell, cell);
        }
      }
      setStatus('ready');
    }).catch(() => { if (current) setStatus('error'); });
    return () => { current = false; };
  }, [open, url]);

  function download() {
    canvas.current.toBlob((blob) => {
      if (!blob) return;
      const href = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement('a'), { href, download: 'qr-teman-dinamis.png' });
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    });
  }
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Kode QR tautan peserta</summary>
    {open && <div><canvas ref={canvas} role="img" aria-label="Kode QR tautan peserta" hidden={status !== 'ready'} className="participant-qr" />
      {status === 'error' && <p role="alert">Kode QR belum dapat dibuat.</p>}
      {status === 'ready' && <button type="button" className="secondary" onClick={download}>Unduh kode QR</button>}
    </div>}
  </details>;
}
