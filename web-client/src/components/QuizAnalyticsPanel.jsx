import React, { useEffect, useState } from 'react';
import { InteractiveChart } from './InteractiveChart';
import { DataTable } from './DataTable';
import { Icon } from './Icon';

const num = (v, digits = 2) => v === null || v === undefined ? '—' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: digits });
const bandLabel = {
  MUDAH: 'Mudah',
  SEDANG: 'Sedang',
  SUKAR: 'Sukar',
  SANGAT_BAIK: 'Sangat baik',
  BAIK: 'Baik',
  CUKUP: 'Cukup',
  PERLU_REVISI: 'Perlu revisi',
  BELUM_CUKUP_SAMPEL: 'Belum cukup sampel',
};

export function QuizAnalyticsPanel({ api, version, refreshKey }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api('quiz-analytics', { version: Number(version) || 0 }, { signal: controller.signal })
      .then((res) => { if (!controller.signal.aborted) setData(res); })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [api, version, refreshKey]);

  if (loading && !data) return <p role="status">Memuat analitik &amp; analisis butir…</p>;
  if (error) return <div className="response-error" role="alert"><p>{error}</p></div>;
  if (!data || !data.version) {
    return (
      <div className="responses-empty">
        <Icon name="chart" size={36} />
        <h3>Belum ada versi terbit untuk dianalisis</h3>
        <p>Terbitkan formulir dan kumpulkan respons agar tren harian dan analisis butir tersedia.</p>
      </div>
    );
  }

  const qs = data.quiz_stats;
  const trendEntries = (data.daily_trend || []).map((pt) => ({ answer: pt.day, count: pt.count }));
  const distEntries = (qs?.score_distribution || []).map((b) => ({ answer: b.range, count: b.count }));

  return (
    <section className="r6-analytics-panel" aria-label="Analitik formulir, tren dan analisis butir">
      <header className="r6-analytics-head">
        <div>
          <h3>Analitik Versi {data.version} · {data.title}</h3>
          <p className="muted">
            Mode {data.mode} · Total {data.total_responses} respons · Diperbarui{' '}
            {new Date(data.updated_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB
          </p>
        </div>
        <button type="button" className="secondary no-print" onClick={() => window.print()}>
          Cetak analitik
        </button>
      </header>

      <div className="r6-analytics-section">
        <h4>Tren respons harian (30 hari terakhir · UTC)</h4>
        {trendEntries.length > 0 ? (
          <InteractiveChart title="Tren penerimaan respons per hari" entries={trendEntries} format={(d) => d} />
        ) : (
          <p className="muted">Belum ada respons pada versi {data.version}.</p>
        )}
      </div>

      {data.mode === 'QUIZ' && qs && (
        <>
          <div className="r6-analytics-section">
            <h4>Statistik nilai kuis (Versi {data.version})</h4>
            {!qs.has_sufficient_sample ? (
              <p className="muted">
                Belum ada respons berstatus <strong>Selesai dinilai</strong> ({data.pending_manual_count} menunggu penilaian manual).
                Statistik tidak dihitung dari sampel kosong agar tidak menyesatkan.
              </p>
            ) : (
              <>
                <dl className="response-metrics">
                  <div><dt>Sampel selesai</dt><dd>{qs.sample_size}</dd></div>
                  <div><dt>Rata-rata</dt><dd>{num(qs.mean)} / {num(qs.maximum_points)}</dd></div>
                  <div><dt>Median</dt><dd>{num(qs.median)}</dd></div>
                  <div><dt>Rentang (Min–Maks)</dt><dd>{num(qs.min)} – {num(qs.max)}</dd></div>
                  <div><dt>Simpangan baku</dt><dd>{num(qs.std_dev)}</dd></div>
                  {qs.pass_threshold !== undefined && qs.pass_threshold !== null && (
                    <div>
                      <dt>Lulus (≥{num(qs.pass_threshold)}%)</dt>
                      <dd>{qs.passed_count}/{qs.sample_size} ({num(qs.pass_rate)}%)</dd>
                    </div>
                  )}
                </dl>
                {distEntries.some((d) => d.count > 0) && (
                  <InteractiveChart title="Distribusi persentase skor peserta" entries={distEntries} format={(r) => r} />
                )}
              </>
            )}
          </div>

          <div className="r6-analytics-section">
            <h4>Analisis butir soal (Versi {data.version})</h4>
            <p className="muted">{data.indicator_definition}</p>
            {data.item_analysis?.length > 0 ? (
              <DataTable
                label="Tabel analisis butir soal"
                caption="Analisis kesukaran dan daya pembeda tiap butir soal"
                rows={data.item_analysis}
                getKey={(row) => row.field_id}
                getRowLabel={(row) => row.label}
                defaultSort={{ key: 'difficulty_index', dir: 'ascending' }}
                searchable
                searchPlaceholder="Cari pertanyaan…"
                filters={[
                  {
                    key: 'strategy',
                    label: 'Cara penilaian',
                    searchPlaceholder: 'Cari cara…',
                    options: [
                      { value: '', label: 'Semua cara' },
                      { value: 'AUTO', label: 'Otomatis' },
                      { value: 'MANUAL', label: 'Manual' },
                    ],
                    match: (r, val) => (val === 'AUTO' ? r.strategy === 'AUTO' : r.strategy !== 'AUTO'),
                  },
                ]}
                exportable
                exportFilename={'analisis-butir-soal-v' + data.version}
                columnToggle
                columns={[
                  { key: 'label', label: 'Pertanyaan', header: true, sortValue: (r) => r.label, exportValue: (r) => r.label, render: (r) => r.label },
                  { key: 'strategy', label: 'Cara', sortValue: (r) => r.strategy, exportValue: (r) => r.strategy === 'AUTO' ? 'Otomatis' : 'Manual', render: (r) => r.strategy === 'AUTO' ? 'Otomatis' : 'Manual' },
                  { key: 'sample_size', label: 'Sampel', sortValue: (r) => r.sample_size, exportValue: (r) => `${r.sample_size}${r.pending_count ? ` (+${r.pending_count} tunda)` : ''}`, render: (r) => `${r.sample_size}${r.pending_count ? ` (+${r.pending_count} tunda)` : ''}` },
                  { key: 'breakdown', label: 'Benar / Parsial / Salah', sortValue: (r) => r.correct_count, exportValue: (r) => `${r.correct_count} / ${r.partial_count} / ${r.incorrect_count}`, render: (r) => `${r.correct_count} / ${r.partial_count} / ${r.incorrect_count}` },
                  { key: 'difficulty_index', label: 'Kesukaran (p)', sortValue: (r) => r.difficulty_index ?? -1, exportValue: (r) => r.difficulty_index === null || r.difficulty_index === undefined ? '—' : `${num(r.difficulty_index, 3)} (${bandLabel[r.difficulty_band] || r.difficulty_band})`, render: (r) => r.difficulty_index === null || r.difficulty_index === undefined ? '—' : `${num(r.difficulty_index, 3)} (${bandLabel[r.difficulty_band] || r.difficulty_band})` },
                  { key: 'discrimination_index', label: 'Daya pembeda (D)', sortValue: (r) => r.discrimination_index ?? -2, exportValue: (r) => r.discrimination_index === null || r.discrimination_index === undefined ? 'Belum cukup sampel' : `${num(r.discrimination_index, 3)} (${bandLabel[r.discrimination_band] || r.discrimination_band})`, render: (r) => r.discrimination_index === null || r.discrimination_index === undefined ? 'Belum cukup sampel' : `${num(r.discrimination_index, 3)} (${bandLabel[r.discrimination_band] || r.discrimination_band})` },
                ]}
              />
            ) : (
              <p className="muted">Tidak ada butir soal ternilai pada versi ini.</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
