import { useEffect, useRef, useState } from 'react';

/** True when opened from the home screen rather than in a browser tab. */
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const TRIGGER = 64; // px of (damped) pull that triggers a refresh

/**
 * Pull down from the top of the page to refresh. Only in the home-screen app: a browser tab has its own.
 * Returns how far the page is pulled (for the indicator) and whether a refresh is running.
 */
export function usePullToRefresh(onRefresh: () => Promise<unknown>) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const cb = useRef(onRefresh);
  cb.current = onRefresh;

  useEffect(() => {
    if (!isStandalone()) return;
    let startY: number | null = null;
    let dist = 0;
    let running = false;
    const start = (e: TouchEvent) => {
      // Only from the very top, and not while a panel is open over the page.
      startY = !running && window.scrollY <= 0 && !document.querySelector('.drawer-backdrop') ? (e.touches[0]?.clientY ?? 0) : null;
      dist = 0;
    };
    const move = (e: TouchEvent) => {
      if (startY == null) return;
      dist = Math.max(0, ((e.touches[0]?.clientY ?? 0) - startY) * 0.5);
      setPull(Math.min(dist, TRIGGER * 1.4));
    };
    const end = async () => {
      if (startY == null) return;
      startY = null;
      setPull(0);
      if (dist < TRIGGER) return;
      running = true;
      setBusy(true);
      try {
        await cb.current();
      } finally {
        running = false;
        setBusy(false);
      }
    };
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    return () => {
      window.removeEventListener('touchstart', start);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
    };
  }, []);

  return { pull, busy, ready: pull >= TRIGGER };
}
