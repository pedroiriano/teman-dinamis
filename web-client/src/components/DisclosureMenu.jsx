import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useAnchoredPopup } from './useAnchoredPopup';

export function DisclosureMenu({ ref, summary, panelClassName, panelLabel, children, onKeyDown, ...props }) {
  const menu = useRef(null);
  const anchor = useRef(null);
  const panel = useRef(null);
  const [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => menu.current);
  useAnchoredPopup(open, anchor, panel);
  useEffect(() => {
    if (!open) return;
    const current = menu.current;
    const dismiss = (event) => {
      if (current.open && !current.contains(event.target)) current.open = false;
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  return <details {...props} ref={menu} onToggle={(event) => {
    if (event.target !== event.currentTarget) return;
    anchor.current = event.currentTarget.querySelector(':scope > summary');
    setOpen(event.currentTarget.open);
  }} onKeyDown={(event) => {
    onKeyDown?.(event);
    if (event.key !== 'Escape' || !menu.current.open) return;
    event.stopPropagation();
    event.preventDefault();
    menu.current.open = false;
    menu.current.querySelector('summary')?.focus();
  }}>
    {summary}
    {open && <div ref={panel} popover="manual" className={'anchored-popup ' + panelClassName}
      role={panelLabel ? 'group' : undefined} aria-label={panelLabel}>{children}</div>}
  </details>;
}
