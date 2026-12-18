import React from 'react';
import { Icon } from './Icon';

export function RouteFallback({ label = 'Memuat tampilan…' }) {
  return (
    <div className="route-fallback" role="status" aria-live="polite">
      <span className="route-fallback-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/**
 * Penjaga galat React kanonis Teman Dinamis.
 * Mengisolasi kesalahan render pada sub-halaman/panel agar tidak menyebabkan layar kosong
 * dan mereset otomatis ketika konteks rute (resetKey) berubah.
 */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('Terjadi galat tak terduga.') };
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error) {
    // Catat ringkasan pesan saja tanpa mencetak state/payload sensitif ke konsol.
    console.error('[ErrorBoundary]', this.props.scope || 'aplikasi', error?.message || 'unknown');
  }

  retry = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.error) return this.props.children;
    const scope = this.props.scope || 'halaman ini';
    const message = this.state.error?.message || 'Komponen gagal dimuat dengan benar.';
    return (
      <section className="error-boundary-card" role="alert" aria-live="assertive">
        <div className="error-boundary-head">
          <span className="error-boundary-icon" aria-hidden="true"><Icon name="shield" size={22} /></span>
          <div>
            <h2>Terjadi kendala saat menampilkan {scope}</h2>
            <p className="muted">
              Data yang sudah tersimpan di server tetap aman. Anda dapat mencoba memuat ulang bagian ini atau kembali ke halaman sebelumnya.
            </p>
          </div>
        </div>
        <details className="error-boundary-detail">
          <summary>Detail teknis ringkas</summary>
          <p><code>{message}</code></p>
        </details>
        <div className="error-boundary-actions">
          <button type="button" onClick={this.retry}>Coba muat ulang bagian ini</button>
          {this.props.onBackHome && (
            <button type="button" className="secondary" onClick={() => { this.setState({ error: null }); this.props.onBackHome(); }}>
              Kembali ke Beranda
            </button>
          )}
          <button type="button" className="secondary" onClick={() => window.location.reload()}>
            Muat ulang halaman
          </button>
        </div>
      </section>
    );
  }
}
