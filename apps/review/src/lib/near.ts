import { useEffect, useRef, useState } from 'react';

/** Thumbnails are scaled still frames: a scrollbar inside one shows as a white strip. */
export const NO_BARS = '<style>html{scrollbar-width:none}html::-webkit-scrollbar{display:none}</style>';

/** True once the element scrolls near the viewport, so the 500 KB core loads only for people who reach it. */
export function useNear<T extends Element>(margin = '400px') {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [margin]);
  return { ref, near };
}
