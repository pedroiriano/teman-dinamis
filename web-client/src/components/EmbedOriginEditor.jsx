import React, { useEffect, useRef, useState } from 'react';

function originValue(text) {
  const value = text.trim();
  try {
    const url = new URL(value.includes('://') ? value : 'https://' + value);
    if (url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password && ['http:', 'https:'].includes(url.protocol)) return url.origin;
  } catch { /* Nilai yang belum lengkap tetap dapat dikoreksi sebelum disimpan. */ }
  return value;
}
export function EmbedOriginEditor({ origins = [], onChange }) {
  const source = origins.join('\n'), parsed = useRef(source);
  const [text, setText] = useState(source);
  useEffect(() => { if (source !== parsed.current) { parsed.current = source; setText(source); } }, [source]);
  function update(raw) {
    setText(raw);
    const next = [...new Set(raw.split(/[\n,]+/).map(originValue).filter(Boolean))];
    parsed.current = next.join('\n'); onChange(next);
  }
  return <fieldset className="embed-origin-editor"><legend>Situs yang diizinkan menampilkan embed</legend>
    <p>Kelola per formulir. Situs asal aplikasi selalu diizinkan untuk formulir publik. Tambahkan paling banyak 10 origin HTTPS tanpa jalur atau wildcard.</p>
    <label htmlFor="embed-origins">Daftar domain embed<textarea id="embed-origins" rows={4} maxLength={3100} value={text}
      placeholder={'https://layanan.example.go.id\nhttps://portal.example.go.id'} onChange={(event) => update(event.target.value)} /></label>
    <small>Masukkan satu situs per baris. Domain tanpa protokol otomatis memakai HTTPS. HTTP localhost/127.0.0.1 hanya untuk pengujian lokal.</small>
    {origins.length > 0 && <ul>{origins.map((origin) => <li key={origin}><code>{origin}</code><button type="button" className="secondary" aria-label={'Hapus domain ' + origin}
      onClick={() => update(origins.filter((item) => item !== origin).join('\n'))}>Hapus</button></li>)}</ul>}
    <p className="muted">Daftar ini berlaku pada versi yang diterbitkan setelah konfirmasi mesin penerimaan. Menghapus domain membatasi pemuatan embed berikutnya.</p>
  </fieldset>;
}
