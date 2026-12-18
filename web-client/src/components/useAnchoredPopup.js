import { useLayoutEffect } from 'react';

const edge = 8;
const gap = 6;
const clamp = (value, from, to) => Math.max(from, Math.min(value, Math.max(from, to)));

// Ukur pemicu dan viewport yang benar-benar terlihat, termasuk saat zoom.
// Top layer menjaga panel di luar clipping tabel dan rel toolbar yang bergulir.
export function useAnchoredPopup(open, anchorRef, panelRef, { align = 'end', side = 'below', matchWidth = false } = {}) {
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!open || !anchor || !panel) return;
    const viewport = window.visualViewport;
    let frame = 0;
    let anchorVisible = true;
    const set = (key, value) => panel.style.setProperty('--popup-' + key, Math.round(value) + 'px');

    panel.style.visibility = 'hidden';
    panel.showPopover?.();
    function place() {
      frame = 0;
      const target = anchor.getBoundingClientRect();
      const left = (viewport?.offsetLeft ?? 0) + edge;
      const top = (viewport?.offsetTop ?? 0) + edge;
      const right = left + Math.max(1, (viewport?.width ?? document.documentElement.clientWidth) - 2 * edge);
      const bottom = top + Math.max(1, (viewport?.height ?? document.documentElement.clientHeight) - 2 * edge);
      if (!anchorVisible || !target.width || !target.height || target.bottom <= top - edge || target.top >= bottom + edge ||
          target.right <= left - edge || target.left >= right + edge) {
        panel.style.visibility = 'hidden';
        return;
      }
      set('max-width', right - left);
      if (matchWidth) set('width', Math.min(target.width, right - left));
      const below = Math.max(0, bottom - target.bottom - gap);
      const above = Math.max(0, target.top - top - gap);
      const naturalHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
      const preferred = side === 'above' ? above : below;
      const alternative = side === 'above' ? below : above;
      const flip = naturalHeight > preferred && alternative > preferred;
      const opensAbove = side === 'above' ? !flip : flip;
      set('max-height', Math.max(1, opensAbove ? above : below));
      const box = panel.getBoundingClientRect();
      const x = align === 'start' ? target.left : align === 'center' ? target.left + (target.width - box.width) / 2 : target.right - box.width;
      const y = opensAbove ? target.top - gap - box.height : target.bottom + gap;
      set('left', clamp(x, left, right - box.width));
      set('top', clamp(y, top, bottom - box.height));
      panel.style.visibility = '';
    }
    function schedule(event) {
      if (event?.type === 'scroll' && event.target instanceof Node && panel.contains(event.target)) return;
      if (!frame) frame = requestAnimationFrame(place);
    }
    place();
    const resize = new ResizeObserver(schedule);
    resize.observe(anchor);
    resize.observe(panel);
    const intersection = new IntersectionObserver(([entry]) => {
      anchorVisible = entry.isIntersecting;
      schedule();
    });
    intersection.observe(anchor);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      intersection.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      panel.hidePopover?.();
    };
  }, [open, anchorRef, panelRef, align, side, matchWidth]);
}
