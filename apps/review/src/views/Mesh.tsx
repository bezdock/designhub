import { type RefObject, useEffect, useRef } from 'react';
import { usePageDark } from '../lib/theme';

type Box = { x: number; y: number; w: number; h: number };
type Node = { x: number; y: number; vx: number; vy: number; z: number; pin?: [number, number] };
type Paint = { line: string; accent: string; ground: string; dark: boolean };

const GAP = 56;
const SETTLE = 1.1;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ease = (t: number) => 1 - (1 - t) ** 3;
const hit = (b: Box, x: number, y: number, pad = 0) => x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad;

/** Points around a box's edge, about GAP apart, clockwise from the top left. */
function outline(b: Box) {
  const pts: [number, number][] = [];
  const side = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / GAP));
    for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  };
  side(b.x, b.y, b.x + b.w, b.y);
  side(b.x + b.w, b.y, b.x + b.w, b.y + b.h);
  side(b.x + b.w, b.y + b.h, b.x, b.y + b.h);
  side(b.x, b.y + b.h, b.x, b.y);
  return pts;
}

/**
 * The hero's background: a slow field of dots joined by thin lines. On each step some dots move onto the
 * outline of the pane that step is about, and one accent line runs from the field to a ring on that pane.
 * The field sits behind the panes; the outline and the accent line sit on top, outside the panes' text.
 */
export function Mesh({ step, panes, avoid }: { step: number; panes: RefObject<(HTMLElement | null)[]>; avoid: RefObject<HTMLElement | null> }) {
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const dark = usePageDark();
  const live = useRef({ step, kick: () => {} });
  live.current.step = step;

  useEffect(() => {
    const bc = back.current, fc = front.current;
    if (!bc || !fc) return;
    const bx = bc.getContext('2d'), fx = fc.getContext('2d');
    if (!bx || !fx) return;
    const still = reduced();
    const paint: Paint = { line: getComputedStyle(bc).color, accent: getComputedStyle(fc).color, ground: getComputedStyle(document.documentElement).backgroundColor, dark };
    let W = 0, H = 0, D = 100, nodes: Node[] = [], boxes: Box[] = [], skip: Box | null = null;
    let shown = -1, since = 0, ring: [number, number] = [0, 0], from = -1, path: number[] = [], closed: Box | null = null;
    let raf = 0, last = 0, onScreen = true;

    const rel = (el: Element): Box => {
      const r = el.getBoundingClientRect(), o = bc.getBoundingClientRect();
      return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height };
    };
    const layout = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      W = bc.clientWidth; H = bc.clientHeight;
      for (const c of [bc, fc]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0); }
      D = W >= 1024 ? 120 : 88;
      const rnd = seeded(7), n = Math.max(40, Math.min(170, Math.round((W * H) / 6400)));
      const cols = Math.max(1, Math.round(Math.sqrt((n * W) / H))), rows = Math.ceil(n / cols);
      nodes = [];
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2, v = 4 + rnd() * 8;
        nodes.push({ x: ((i % cols) + 0.15 + rnd() * 0.7) * (W / cols), y: (Math.floor(i / cols) + 0.15 + rnd() * 0.7) * (H / rows), vx: Math.cos(a) * v, vy: Math.sin(a) * v, z: 0.5 + rnd() * 0.5 });
      }
      boxes = (panes.current ?? []).map((el) => (el ? rel(el) : null)).filter((b): b is Box => !!b);
      skip = avoid.current ? rel(avoid.current) : null;
      shown = -1;
    };

    /** Moves field dots onto the active pane's outline, and picks where the accent line starts and ends. */
    const focus = (i: number) => {
      const el = panes.current?.[i];
      if (!el) return;
      const b = rel(el);
      closed = b; since = 0; shown = i;
      for (const n of nodes) n.pin = undefined;
      path = outline(b).map(([x, y]) => {
        let best = -1, bd = Infinity;
        nodes.forEach((n, k) => { if (n.pin) return; const d = (n.x - x) ** 2 + (n.y - y) ** 2; if (d < bd) { bd = d; best = k; } });
        if (best >= 0) nodes[best]!.pin = [x, y];
        return best;
      });
      // the line starts in open space off one corner of the pane, the side with the fewest panes in the way
      const corners: [number, number, number, number][] = [[b.x, b.y, -1, -1], [b.x + b.w, b.y, 1, -1], [b.x + b.w, b.y + b.h, 1, 1], [b.x, b.y + b.h, -1, 1]];
      const off = Math.min(48, D * 0.45);
      const start = ([x, y, sx, sy]: [number, number, number, number]): [number, number] => {
        const px = x + sx * off;
        if (px >= 8 && px <= W - 8) return [px, y + sy * off];
        // a pane as wide as the screen (phones) leaves no room off its corners, so start in the side margin,
        // halfway into the gap above or below the pane, where the line stays clear of the next pane
        const gaps = [...boxes, ...(skip ? [skip] : [])].map((o) => (sy < 0 ? y - (o.y + o.h) : o.y - y)).filter((d) => d >= 0);
        return [Math.min(W - 8, Math.max(8, px)), y + sy * Math.min(off, Math.min(sy < 0 ? y : H - y, ...gaps) / 2)];
      };
      const score = (k: [number, number, number, number]) => {
        const [px, py] = start(k);
        if (py < 8 || py > H - 8) return 9;
        return boxes.filter((o) => hit(o, px, py, 8)).length + (skip && hit(skip, px, py, 12) ? 2 : 0);
      };
      const c = corners.reduce((a, k) => (score(k) < score(a) ? k : a));
      const [sx, sy] = start(c);
      ring = [c[0] - c[2] * Math.min(28, b.w * 0.2), c[1]];
      from = -1;
      let bd = Infinity;
      nodes.forEach((n, k) => { if (n.pin) return; const d = (n.x - sx) ** 2 + (n.y - sy) ** 2; if (d < bd) { bd = d; from = k; } });
      if (from >= 0) nodes[from]!.pin = [sx, sy];
      if (still) for (const n of nodes) if (n.pin) [n.x, n.y] = n.pin;
    };

    const fade = (x: number, y: number) => {
      if (!skip || !hit(skip, x, y, 18)) return 1;
      return hit(skip, x, y) ? 0.15 : 0.5;
    };

    const draw = (dt: number) => {
      if (shown !== live.current.step) focus(live.current.step);
      since += dt;
      const k = Math.min(1, dt * 2.4);
      for (const n of nodes) {
        if (n.pin) { n.x += (n.pin[0] - n.x) * k; n.y += (n.pin[1] - n.y) * k; continue; }
        n.x += n.vx * dt; n.y += n.vy * dt;
        if (n.x < -20) n.x += W + 40; else if (n.x > W + 20) n.x -= W + 40;
        if (n.y < -20) n.y += H + 40; else if (n.y > H + 20) n.y -= H + 40;
      }
      // field: lines batched by strength so each bucket is one stroke
      bx.clearRect(0, 0, W, H);
      const levels = paint.dark ? [0.07, 0.13, 0.2, 0.28] : [0.06, 0.11, 0.17, 0.24];
      const buckets: number[][] = levels.map(() => []);
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]!;
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]!, dx = a.x - b.x, dy = a.y - b.y;
          if (dx > D || dx < -D || dy > D || dy < -D) continue;
          const d = Math.hypot(dx, dy);
          if (d >= D) continue;
          const s = (1 - d / D) * Math.min(a.z, b.z) * Math.min(fade(a.x, a.y), fade(b.x, b.y));
          const q = Math.min(3, Math.floor(s * 4));
          if (s > 0.08) buckets[q]!.push(a.x, a.y, b.x, b.y);
        }
      }
      bx.strokeStyle = paint.line; bx.lineWidth = 0.75;
      buckets.forEach((seg, q) => {
        if (!seg.length) return;
        bx.globalAlpha = levels[q]!; bx.beginPath();
        for (let i = 0; i < seg.length; i += 4) { bx.moveTo(seg[i]!, seg[i + 1]!); bx.lineTo(seg[i + 2]!, seg[i + 3]!); }
        bx.stroke();
      });
      bx.fillStyle = paint.line;
      nodes.forEach((n, i) => {
        const r = 0.8 + n.z * 0.7;
        bx.globalAlpha = (paint.dark ? 0.75 : 0.6) * n.z * fade(n.x, n.y);
        if (i % 11 === 4) { bx.fillStyle = paint.accent; bx.globalAlpha = 0.9 * fade(n.x, n.y); }
        bx.fillRect(n.x - r, n.y - r, r * 2, r * 2);
        bx.fillStyle = paint.line;
      });
      bx.globalAlpha = 1;

      // on top: the pane's outline, star to star, then the accent line and its ring
      fx.clearRect(0, 0, W, H);
      if (!closed) return;
      const grow = still ? 1 : Math.min(1, since / SETTLE);
      const lit = still ? 0.3 : 0.55 - 0.3 * Math.max(0, Math.min(1, (since - SETTLE) / 1.2));
      fx.strokeStyle = paint.line; fx.lineWidth = 0.75; fx.globalAlpha = lit * grow;
      fx.beginPath();
      path.forEach((k, i) => { const n = nodes[k]; if (!n) return; if (i === 0) fx.moveTo(n.x, n.y); else fx.lineTo(n.x, n.y); });
      const first = nodes[path[0] ?? -1];
      if (first) fx.lineTo(first.x, first.y);
      fx.stroke();
      fx.fillStyle = paint.line;
      path.forEach((k, i) => {
        const n = nodes[k]; if (!n) return;
        const acc = i % 6 === 1;
        fx.fillStyle = acc ? paint.accent : paint.line; fx.globalAlpha = grow * (acc ? 1 : 0.8);
        const r = acc ? 1.8 : 1.3;
        fx.fillRect(n.x - r, n.y - r, r * 2, r * 2);
      });
      const src = nodes[from];
      const t = still ? 1 : Math.max(0, Math.min(1, (since - 0.35) / 0.8));
      if (src && t > 0) {
        const q = ease(t), ex = src.x + (ring[0] - src.x) * q, ey = src.y + (ring[1] - src.y) * q;
        fx.globalAlpha = 0.95; fx.strokeStyle = paint.accent; fx.lineWidth = 1.25;
        fx.beginPath(); fx.moveTo(src.x, src.y); fx.lineTo(ex, ey); fx.stroke();
        fx.fillStyle = paint.accent; fx.fillRect(src.x - 2.5, src.y - 2.5, 5, 5);
        if (t > 0.7) {
          const r = 5.5 * Math.min(1, (t - 0.7) / 0.3);
          fx.globalAlpha = 1; fx.fillStyle = paint.ground;
          fx.beginPath(); fx.arc(ring[0], ring[1], r, 0, Math.PI * 2); fx.fill();
          fx.globalAlpha = 0.95; fx.stroke();
        }
      }
      fx.globalAlpha = 1;
    };

    const run = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      draw(dt);
      raf = onScreen && !document.hidden ? requestAnimationFrame(run) : 0;
    };
    const kick = () => {
      if (still) { draw(0); return; }
      if (!raf && onScreen && !document.hidden) { last = 0; raf = requestAnimationFrame(run); }
    };
    live.current.kick = kick;

    layout();
    kick();
    const ro = new ResizeObserver(() => { layout(); if (still) draw(0); });
    ro.observe(bc);
    const io = new IntersectionObserver(([e]) => { onScreen = !!e?.isIntersecting; kick(); });
    io.observe(bc);
    const vis = () => kick();
    document.addEventListener('visibilitychange', vis);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', vis); };
  }, [dark, panes, avoid]);

  useEffect(() => live.current.kick(), [step]);

  const pos = 'pointer-events-none absolute -top-10 -left-4.5 h-[calc(100%+var(--spacing)*20)] w-[calc(100%+var(--spacing)*9)] md:-left-14 md:w-[calc(100%+var(--spacing)*28)]';
  return (
    <>
      <canvas ref={back} aria-hidden className={`${pos} -z-10 text-ink-faint`} />
      <canvas ref={front} aria-hidden className={`${pos} z-10 text-accent`} />
    </>
  );
}
