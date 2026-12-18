import React, { useEffect, useId, useRef } from 'react';

export function WorkspaceDialog({ title, onClose, children, className = '', id, initialFocus }) {
  const dialog = useRef(null);
  const heading = useRef(null);
  const pressedOutside = useRef(false);
  const headingID = useId();
  useEffect(() => {
    const opener = document.activeElement;
    const element = dialog.current;
    element.showModal();
    (initialFocus?.current || heading.current)?.focus({ preventScroll: true });
    return () => {
      if (element.open) element.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  function outside(event) {
    if (event.target !== dialog.current) return false;
    const box = dialog.current.getBoundingClientRect();
    return event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom;
  }
  return <dialog id={id} ref={dialog} className={'workspace-dialog ' + className} aria-labelledby={headingID}
    onPointerDown={(event) => { pressedOutside.current = outside(event); }}
    onClick={(event) => { if (pressedOutside.current && outside(event)) onClose(); pressedOutside.current = false; }}
    onCancel={(event) => {
    event.preventDefault();
    onClose();
  }}>
    <div className="dialog-heading">
      <h2 id={headingID} ref={heading} tabIndex={-1}>{title}</h2>
      <button className="secondary" type="button" onClick={onClose}>Tutup</button>
    </div>
    {children}
  </dialog>;
}
