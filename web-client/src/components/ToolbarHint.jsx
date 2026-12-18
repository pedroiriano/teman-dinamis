import React, { useEffect, useRef, useState } from 'react';
import { useAnchoredPopup } from './useAnchoredPopup';

export function ToolbarHint({ label, children }) {
  const anchor = useRef(null);
  const panel = useRef(null);
  const timer = useRef(null);
  const [visible, setVisible] = useState(false);
  useAnchoredPopup(visible, anchor, panel, { align: 'center', side: 'above' });
  useEffect(() => () => clearTimeout(timer.current), []);

  function show(event) {
    if (event.pointerType === 'touch' || event.target.closest?.('.anchored-popup')) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisible(true), 240);
  }
  function hide() {
    clearTimeout(timer.current);
    setVisible(false);
  }
  return <div ref={anchor} className="toolbar-hint" onPointerEnter={show} onPointerLeave={hide}
    onFocus={show} onBlur={hide} onPointerDown={hide} onClick={hide} onKeyDown={hide}>
    {children}
    {visible && <span ref={panel} popover="manual" className="anchored-popup toolbar-tooltip" aria-hidden="true">{label}</span>}
  </div>;
}
