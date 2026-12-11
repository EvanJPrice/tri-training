import { useEffect, useRef, useState } from 'react';

const COMMIT = 56; // px of sideways travel that counts as a swipe
const EDGE = 24; // px from the screen edge left to the browser's own back/forward swipe

/** A scrollable box the touch started in that could scroll sideways itself (a wide table). */
function scrollsSideways(from: Element | null, stop: Element): boolean {
  for (let el = from; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/**
 * Swipe sideways on an element: `onSwipe(1)` for the next one (swiping left), `onSwipe(-1)` for the previous.
 * The element follows your finger and slides in from the side it came from; it springs back when `onSwipe`
 * returns false (nothing further that way). Nested swipe areas (`data-swipe`) handle their own touches.
 * Never put a Drawer inside the element: it moves (transform) while you swipe.
 */
export function useSwipe<T extends HTMLElement>(onSwipe: (dir: 1 | -1) => boolean | void) {
  const [el, setEl] = useState<T | null>(null);
  const cb = useRef(onSwipe);
  cb.current = onSwipe;

  useEffect(() => {
    if (!el) return;
    el.dataset.swipe = '';
    let x0 = 0;
    let y0 = 0;
    let dx = 0;
    let lock: 'x' | 'y' | null = null;
    let on = false;
    const move = (x: number, animate: boolean) => {
      el.style.transition = animate ? 'transform 0.18s ease-out, opacity 0.18s ease-out' : 'none';
      el.style.transform = x ? `translateX(${x}px)` : '';
    };
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      const target = e.target as Element;
      on =
        e.touches.length === 1 &&
        !!t &&
        t.clientX > EDGE &&
        t.clientX < window.innerWidth - EDGE &&
        target.closest('[data-swipe]') === el &&
        !target.closest('input, select, textarea, .drawer-backdrop') &&
        !scrollsSideways(target, el);
      if (!on || !t) return;
      x0 = t.clientX;
      y0 = t.clientY;
      dx = 0;
      lock = null;
    };
    const drag = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!on || !t) return;
      dx = t.clientX - x0;
      const dy = t.clientY - y0;
      if (!lock && Math.hypot(dx, dy) > 10) lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      if (lock !== 'x') return;
      e.preventDefault(); // sideways: don't scroll the page
      move(dx * 0.4, false);
    };
    const end = () => {
      if (!on) return;
      on = false;
      if (lock !== 'x' || Math.abs(dx) < COMMIT) return move(0, true);
      const dir = dx < 0 ? 1 : -1;
      if (cb.current(dir) === false) return move(0, true);
      // Slide the new content in from the side the swipe came from.
      el.style.transition = 'none';
      el.style.transform = `translateX(${dir * 48}px)`;
      el.style.opacity = '0.4';
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          move(0, true);
          el.style.opacity = '';
        }),
      );
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', drag, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', drag);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [el]);

  /** Pass as the element's `ref`. */
  return setEl;
}
