import React, { useRef, useState } from 'react';
import { useAnchoredPopup } from './useAnchoredPopup';

function ChartTooltip({ anchor, children }) {
  const panel = useRef(null);
  useAnchoredPopup(true, anchor, panel, { side: 'above' });
  return <span ref={panel} popover="manual" className="anchored-popup chart-tooltip" aria-hidden="true">{children}</span>;
}

export function InteractiveChart({ title, entries, onSelect, format }) {
  const [active, setActive] = useState(-1);
  const activeAnchor = useRef(null);
  const max = Math.max(1, ...entries.map((item) => item.count));
  const count = new Intl.NumberFormat('id-ID');
  return <div role="group" aria-label={title} className="interactive-chart">
    <div className="chart-axis" aria-hidden="true"><span>0</span><span>{count.format(max)} jawaban</span></div>
    {entries.map((item, index) => {
      const label = format(item.answer);
      const enter = (event) => { activeAnchor.current = event.currentTarget; setActive(index); };
      return <button key={index} type="button" className="chart-bar" onClick={() => onSelect(item.answer)}
        onPointerEnter={enter} onPointerLeave={() => setActive(-1)} onFocus={enter} onBlur={() => setActive(-1)}
        aria-label={label + ', ' + count.format(item.count) + ' jawaban. Lihat respons terkait.'}>
        <span className="chart-category" title={label}>{label}</span>
        <span className="chart-rail" aria-hidden="true"><span className="chart-fill" style={{ '--bar-length': item.count / max * 100 + '%' }} /></span>
        <strong>{count.format(item.count)}</strong>
        {active === index && <ChartTooltip anchor={activeAnchor}>{label} · {count.format(item.count)} jawaban</ChartTooltip>}
      </button>;
    })}
  </div>;
}
