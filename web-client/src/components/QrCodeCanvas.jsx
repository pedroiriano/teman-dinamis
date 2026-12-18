import React, { useEffect, useRef, useState } from 'react';

// Generator QR lokal berbasis qrcode-generator tanpa panggilan jaringan eksternal,
// aman digunakan baik untuk tautan peserta maupun URI otpauth:// MFA.
export function QrCodeCanvas({ value, label = 'Kode QR', cell = 5, className = 'participant-qr' }) {
  const canvas = useRef(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    if (!value) return;
    let alive = true;
    setStatus('loading');
    import('qrcode-generator').then(({ default: qrcode }) => {
      if (!alive || !canvas.current) return;
      const qr = qrcode(0, 'M');
      qr.addData(value);
      qr.make();
      const count = qr.getModuleCount();
      const margin = 4;
      const surface = canvas.current;
      surface.width = surface.height = (count + margin * 2) * cell;
      const ctx = surface.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, surface.width, surface.height);
      ctx.fillStyle = '#1f2333';
      for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
          if (qr.isDark(row, col)) ctx.fillRect((col + margin) * cell, (row + margin) * cell, cell, cell);
        }
      }
      setStatus('ready');
    }).catch(() => { if (alive) setStatus('error'); });
    return () => { alive = false; };
  }, [value, cell]);

  return (
    <div className="qr-canvas-wrap">
      <canvas ref={canvas} role="img" aria-label={label} hidden={status !== 'ready'} className={className} />
      {status === 'loading' && <p role="status">Menyiapkan kode QR…</p>}
      {status === 'error' && <p role="alert" className="error">Kode QR belum dapat dibuat.</p>}
    </div>
  );
}
