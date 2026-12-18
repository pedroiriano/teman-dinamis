import { Select2 } from './Select2';
import React from 'react';
import { defaultTheme, themeAttributes, themeOptions } from '../fields/theme';
import { EditorImageUpload } from './LayoutMedia';
import { ThemeHeader, headerArts } from './ThemeHeader';

export function ThemeEditor({ theme = defaultTheme, onChange, disabled }) {
  const patch = (values) => onChange({ ...theme, ...values });
  return <fieldset className="draft-fields theme-editor" disabled={disabled}>
    <p className="muted">Beri identitas yang konsisten. Pengaturan ini ikut tersimpan bersama versi formulir.</p>
    <div className="theme-swatches" role="group" aria-label="Pilihan palet">
      {Object.entries(themeOptions.palette).map(([value, label]) => <button type="button" key={value}
        className={'theme-swatch palette-' + value.toLowerCase()} aria-pressed={theme.palette === value && !theme.accent && !theme.background}
        onClick={() => patch({ palette: value, accent: '', background: '' })}><span aria-hidden="true" />{label}</button>)}
    </div>
    <div className="config-grid">
      <div><label htmlFor="theme-palette">Palet tema</label><Select2 id="theme-palette" value={theme.palette} onChange={(event) => patch({ palette: event.target.value, accent: '', background: '' })}>
        {Object.entries(themeOptions.palette).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select2></div>
      <div><label htmlFor="theme-font">Huruf formulir</label><Select2 id="theme-font" value={theme.font} onChange={(event) => patch({ font: event.target.value })}>
        {Object.entries(themeOptions.font).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select2></div>
      <div><label htmlFor="theme-header">Gaya header</label><Select2 id="theme-header" value={theme.header} onChange={(event) => patch({ header: event.target.value })}>
        {Object.entries(themeOptions.header).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select2></div>
      <label>Warna aksen khusus<input type="color" value={theme.accent || '#755696'} onChange={(event) => patch({ accent: event.target.value })} /></label>
      <label>Warna latar khusus<input type="color" value={theme.background || '#f1eaf9'} onChange={(event) => patch({ background: event.target.value })} /></label>
    </div>
    <h3>Gambar header</h3><p className="muted">Pilih ilustrasi bawaan, unggah gambar, atau gunakan URL Wikimedia.</p>
    <div className="header-art-options" role="group" aria-label="Pilihan gambar header">
      <button type="button" className="secondary" aria-pressed={!theme.header_art && !theme.header_image && !theme.header_asset_id} onClick={() => patch({ header_art: '', header_image: '', header_asset_id: '' })}>Tanpa gambar</button>
      {Object.entries(headerArts).map(([value, label]) => <button type="button" key={value} aria-pressed={theme.header_art === value}
        onClick={() => patch({ header_art: value, header_image: '', header_asset_id: '' })}><img src={'/brand/header-' + value.toLowerCase() + '.svg'} alt="" width="240" height="60" /><span>{label}</span></button>)}
    </div>
    <label>URL gambar header Wikimedia<input type="url" maxLength={600} value={theme.header_image || ''}
      placeholder="https://upload.wikimedia.org/wikipedia/commons/.../gambar.png"
      onChange={(event) => patch({ header_image: event.target.value, header_art: '', header_asset_id: '' })} /></label>
    <EditorImageUpload label="Unggah gambar header" onUploaded={(id) => patch({ header_asset_id: id, header_image: '', header_art: '' })} />
    <div className="theme-live-sample" {...themeAttributes(theme)}><ThemeHeader theme={theme} /><h3 className="form-theme-header">Contoh tampilan formulir</h3><p>Judul, petunjuk dan pertanyaan tetap mudah dibaca.</p></div>
  </fieldset>;
}
