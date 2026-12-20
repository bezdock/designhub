import { type MouseEvent, type PointerEvent, useRef, useState } from 'react';

type Dir = 'left' | 'right' | 'up' | 'down';

/**
 * Swipes on touch and pen (and a mouse drag), for carousels and sheets. `drag` is the live offset along the axis,
 * so the content can follow the finger. A move under 40px, or a tap, stays a tap.
 */
export function useSwipe(axis: 'x' | 'y', on: Partial<Record<Dir, () => void>>) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);
  const [drag, setDrag] = useState(0);
  const end = (e: PointerEvent, cancel: boolean) => {
    const s = start.current;
    start.current = null;
    setDrag(0);
    if (!s || cancel) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    const d = axis === 'x' ? dx : dy;
    if (Math.abs(d) < 40 || Math.abs(axis === 'x' ? dy : dx) > Math.abs(d)) return;
    const dir: Dir = axis === 'x' ? (d < 0 ? 'left' : 'right') : (d < 0 ? 'up' : 'down');
    on[dir]?.();
  };
  return {
    drag,
    props: {
      style: { touchAction: axis === 'x' ? 'pan-y' : 'none' } as const,
      onPointerDown: (e: PointerEvent) => { start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; moved.current = false; },
      onPointerMove: (e: PointerEvent) => {
        const s = start.current;
        if (!s || s.id !== e.pointerId) return;
        const d = axis === 'x' ? e.clientX - s.x : e.clientY - s.y;
        if (Math.abs(d) > 8) moved.current = true;
        setDrag(d);
      },
      onPointerUp: (e: PointerEvent) => end(e, false),
      onPointerCancel: (e: PointerEvent) => end(e, true),
      // a swipe that ends on a button must not also press it
      onClickCapture: (e: MouseEvent) => { if (moved.current) { e.preventDefault(); e.stopPropagation(); moved.current = false; } },
    },
  };
}
