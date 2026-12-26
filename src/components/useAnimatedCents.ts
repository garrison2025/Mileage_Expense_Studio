import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly interpolates integer cents over ~180ms with cubic ease-out so live
 * calculator & slider adjustments glide like a precision financial instrument.
 * Honors prefers-reduced-motion and snaps immediately when target is null.
 */
export function useAnimatedCents(target: number | null, durationMs = 180): number | null {
  const [display, setDisplay] = useState<number | null>(target);
  const currentRef = useRef<number | null>(target);

  useEffect(() => {
    if (target === null) {
      currentRef.current = null;
      setDisplay(null);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const from = currentRef.current;
    if (prefersReduced || from === null || from === target) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    let rafId = 0;
    let settled = false;
    const start = performance.now();
    const diff = target - from;

    const finalize = () => {
      if (settled) return;
      settled = true;
      cancelAnimationFrame(rafId);
      currentRef.current = target;
      setDisplay(target);
    };

    const tick = (now: number) => {
      if (settled) return;
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(from + diff * eased);
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        finalize();
      }
    };

    rafId = requestAnimationFrame(tick);
    const settleTimer = window.setTimeout(finalize, durationMs + 40);
    return () => {
      settled = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
    };
  }, [target, durationMs]);

  return target === null ? null : (display ?? target);
}
