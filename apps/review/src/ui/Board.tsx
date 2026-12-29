import { type PointerEvent as RPointerEvent, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { bar, card } from './Desk';

/** Where the board looks: world point (0,0) sits at screen (x,y), drawn k times its size. */
export interface Cam { x: number; y: number; k: number }
export interface Rect { x: number; y: number; w: number; h: number }
export type Tool = 'select' | 'hand' | 'comment';

const MIN = 0.08;
const MAX = 2;
/** One ruled line of the paper, in world units; every fifth is darker and numbered. */
const LINE = 48;
const clamp = (k: number) => Math.min(MAX, Math.max(MIN, k));
/** True while two fingers are on a board, so the item under one finger does not move with them. */
let pinching = false;

/** Pan and zoom for a board, with a smooth move to any rect. */
export function useCamera(view: RefObject<HTMLElement | null>) {
  const [cam, setCam] = useState<Cam>({ x: 0, y: 0, k: 0.34 });
  const [glide, setGlide] = useState(false);
  const zoomAt = useCallback((px: number, py: number, f: number) => {
    setGlide(false);
    setCam((c) => { const k = clamp(c.k * f); return { k, x: px - ((px - c.x) * k) / c.k, y: py - ((py - c.y) * k) / c.k }; });
  }, []);
  const panBy = useCallback((dx: number, dy: number) => { setGlide(false); setCam((c) => ({ ...c, x: c.x + dx, y: c.y + dy })); }, []);
  /** Fit a world rect into the visible area, leaving room for panels at the edges. */
  const fit = useCallback((r: Rect, pad: { l?: number; r?: number; t?: number; b?: number } = {}, cap = 1, smooth = true) => {
    const el = view.current;
    if (!el || !r.w || !r.h) return;
    const l = pad.l ?? 40, rr = pad.r ?? 40, t = pad.t ?? 120, b = pad.b ?? 90;
    const w = el.clientWidth - l - rr, h = el.clientHeight - t - b;
    const k = clamp(Math.min(cap, w / r.w, h / r.h));
    setGlide(smooth);
    setCam({ k, x: l + (w - r.w * k) / 2 - r.x * k, y: t + (h - r.h * k) / 2 - r.y * k });
  }, [view]);
  const zoomStep = useCallback((f: number) => { const el = view.current; if (el) zoomAt(el.clientWidth / 2, el.clientHeight / 2, f); }, [view, zoomAt]);
  return { cam, setCam, glide, zoomAt, panBy, fit, zoomStep };
}

type Camera = ReturnType<typeof useCamera>;

/**
 * The board: ruled paper with line numbers in the margin, the world drawn on top. Drag the paper to move, scroll or pinch to zoom.
 * Items handle their own presses; a press that lands on the paper pans.
 */
export function Board({ camera, view, tool, children, overlay, onPaper, label, gutter = true }: {
  camera: Camera; view: RefObject<HTMLDivElement | null>; tool: Tool; children: ReactNode; overlay?: ReactNode; onPaper?: () => void; label: string; gutter?: boolean;
}) {
  const { cam, glide, zoomAt, panBy } = camera;
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const pinch = useRef(0);

  // wheel needs passive: false to keep the page from zooming, so it is bound here and not through React
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      // a two-finger pan on a trackpad moves; a wheel or a pinch (sent with ctrl) zooms
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.5 && e.deltaMode === 0 && Math.abs(e.deltaY) < 40) panBy(-e.deltaX, -e.deltaY);
      else zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [view, zoomAt, panBy]);

  const pans = useRef(false);
  const down = (e: RPointerEvent) => {
    // every finger counts toward a pinch; a press that starts on an item is the item's, unless the hand tool is on
    const onItem = !!(e.target as HTMLElement).closest('[data-item]') && tool !== 'hand';
    if (!pts.current.size) { pans.current = !onItem; moved.current = 0; }
    if (!onItem) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) { pinch.current = spread(pts.current); pinching = true; }
  };
  const move = (e: RPointerEvent) => {
    const p = pts.current.get(e.pointerId);
    if (!p) return;
    const r = view.current!.getBoundingClientRect();
    if (pts.current.size === 2) {
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const d = spread(pts.current);
      const c = mid(pts.current);
      if (pinch.current) zoomAt(c.x - r.left, c.y - r.top, d / pinch.current);
      pinch.current = d;
      moved.current = 99;
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    moved.current += Math.abs(dx) + Math.abs(dy);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pans.current) panBy(dx, dy);
  };
  const up = (e: RPointerEvent) => {
    const had = pts.current.delete(e.pointerId);
    if (pts.current.size < 2) pinch.current = 0;
    if (!pts.current.size) pinching = false;
    if (had && pans.current && moved.current < 4 && !pts.current.size) onPaper?.();
  };

  const step = LINE * cam.k;
  const major = step * 5;
  const first = Math.ceil(-cam.y / major);
  const count = view.current ? Math.ceil(view.current.clientHeight / major) + 1 : 12;
  return (
    <div ref={view} role="application" aria-label={label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      className="dh-paper absolute inset-0 overflow-hidden select-none" data-tool={tool}
      style={{ touchAction: 'none', backgroundSize: `100% ${major}px, 100% ${step}px`, backgroundPosition: `0 ${cam.y}px, 0 ${cam.y}px` }}>
      {gutter && <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-9.5 border-r border-desk-rule">
        {Array.from({ length: count }, (_, i) => {
          const n = first + i;
          // numbered like lines of a file: the board's origin sits some way down the page, so the numbers stay positive
          return n + 12 > 0 ? <span key={n} className="absolute right-2.5 font-mono text-micro text-desk-muted" style={{ top: cam.y + n * major - 6 }}>{(n + 12) * 5 + 1}</span> : null;
        })}
      </div>}
      <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`, transition: glide ? 'transform var(--motion-duration-slow) var(--motion-ease-out)' : undefined }}>
        {children}
      </div>
      {overlay}
    </div>
  );
}

function spread(m: Map<number, { x: number; y: number }>) {
  const [a, b] = [...m.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}
function mid(m: Map<number, { x: number; y: number }>) {
  const [a, b] = [...m.values()];
  return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { x: 0, y: 0 };
}

/** A press on a board item: a click opens it, a drag moves it (in world units), unless the hand tool is on. */
export function useItemDrag(k: number, onMove: (dx: number, dy: number) => void, onTap: (e: RPointerEvent) => void) {
  const s = useRef<{ x: number; y: number; d: number } | null>(null);
  return {
    onPointerDown: (e: RPointerEvent) => { if (e.button) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); s.current = { x: e.clientX, y: e.clientY, d: 0 }; },
    onPointerMove: (e: RPointerEvent) => {
      const p = s.current;
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.d += Math.abs(dx) + Math.abs(dy);
      p.x = e.clientX; p.y = e.clientY;
      if (p.d > 4 && !pinching) onMove(dx / k, dy / k);
    },
    onPointerUp: (e: RPointerEvent) => { const p = s.current; s.current = null; if (p && p.d <= 4 && !pinching) onTap(e); },
    onPointerCancel: () => { s.current = null; },
  };
}

const ICON: Record<Tool | 'full', ReactNode> = {
  select: <path d="M5 3l14 8-6 2-3 6z" />,
  hand: <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12m0-7a1.5 1.5 0 0 1 3 0v7m0-5.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L3.6 15a1.5 1.5 0 0 1 2.4-1.8L8 15" />,
  comment: <path d="M4 5h16v11H9l-5 4z" />,
  full: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
};
const Svg = ({ d }: { d: ReactNode }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>;

/** The board's tools: pick, move, comment; zoom out, the zoom, zoom in, Fit; full view. */
export function Tools({ tool, onTool, k, onZoom, onFit, phone = false }: { tool: Tool; onTool: (t: Tool) => void; k: number; onZoom: (f: number) => void; onFit: () => void; phone?: boolean }) {
  const b = 'flex size-9 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink';
  const names: Record<Tool, string> = { select: 'Select', hand: 'Move around', comment: 'Comment' };
  return (
    <div role="toolbar" aria-label="Board" className={`flex items-center gap-1 p-1 ${card.replace('rounded-row', 'rounded-lg')}`}>
      {!phone && (['select', 'hand', 'comment'] as const).map((t) => (
        <button key={t} type="button" aria-pressed={tool === t} title={names[t]} aria-label={names[t]} onClick={() => onTool(t)}
          className={`${b} ${tool === t ? 'bg-desk-signal/14 text-desk-signal-text' : ''}`}><Svg d={ICON[t]} /></button>
      ))}
      {!phone && <span aria-hidden className="mx-1 h-6 w-px bg-desk-rule" />}
      <button type="button" aria-label="Zoom out" onClick={() => onZoom(1 / 1.25)} className={b}><Svg d={<path d="M6 12h12" />} /></button>
      <span className="w-11 text-center font-mono text-code" aria-live="polite">{Math.round(k * 100)}%</span>
      <button type="button" aria-label="Zoom in" onClick={() => onZoom(1.25)} className={b}><Svg d={<path d="M6 12h12M12 6v12" />} /></button>
      <button type="button" onClick={onFit} className={`${b} w-auto px-2.5 font-medium`}>Fit</button>
      {!phone && <span aria-hidden className="mx-1 h-6 w-px bg-desk-rule" />}
      {!phone && <button type="button" aria-label="Full view" title="Full view" className={b}
        onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => undefined); }}><Svg d={ICON.full} /></button>}
    </div>
  );
}

/** A list beside the board: screens or cases, folding to a single row when the reviewer wants the whole board. */
export function SideList<T extends string>({ title, items, value, onPick, open, onOpen }: {
  title: string; open: boolean; onOpen: (o: boolean) => void; value?: T | undefined; onPick: (id: T) => void;
  items: { id: T; name: string; sub: string; n?: number | string | undefined; tone: 'signal' | 'ok' | 'muted' | 'no' }[];
}) {
  const dot = { signal: 'bg-desk-signal', ok: 'bg-desk-ok', muted: 'bg-desk-wire', no: 'bg-desk-no' };
  return (
    <nav aria-label={title} className={`flex max-h-full w-[218px] flex-col overflow-hidden ${card.replace('rounded-row', 'rounded-xl')}`}>
      <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4">
        <span className="font-mono text-micro tracking-[.14em] text-desk-muted uppercase">{title}</span>
        <span className="ml-auto font-mono text-code text-desk-muted">{items.length}</span>
        <button type="button" aria-expanded={open} aria-label={open ? `Fold ${title.toLowerCase()}` : `Show ${title.toLowerCase()}`} onClick={() => onOpen(!open)}
          className="flex size-7 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className={`transition-transform duration-(--motion-duration-base) ${open ? '' : '-rotate-90'}`}><path d="M15 6l-6 6 6 6" /></svg>
        </button>
      </div>
      {open && (
        <div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto px-2 pb-2">
          {items.map((it) => (
            <button key={it.id} type="button" onClick={() => onPick(it.id)} aria-current={value === it.id || undefined}
              className={`flex items-start gap-2.5 rounded-tab px-2.5 py-2 text-left ${value === it.id ? 'bg-desk-raise' : 'hover:bg-desk-raise'}`}>
              <span aria-hidden className={`mt-1.5 size-1.5 shrink-0 rounded-full ${dot[it.tone]}`} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="font-medium">{it.name}</span><span className="text-caption text-desk-muted">{it.sub}</span></span>
              {it.n !== undefined && <span className="mt-0.5 font-mono text-code text-desk-muted">{it.n}</span>}
            </button>
          ))}
        </div>
      )}
    </nav>
  );
}

/** A short line on how to use the board. */
export function Hint({ text }: { text: string }) {
  return <div className={`px-3.5 py-2 text-desk-muted ${bar}`}>{text}</div>;
}

/** The header row and anything that hangs under it, above the board. */
export function Chrome({ top, children, phone }: { top: ReactNode; children?: ReactNode; phone: boolean }) {
  return (
    <div className={`pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col gap-2.5 ${phone ? 'p-3' : 'py-3.5 pr-4 pl-12'} [&>*]:pointer-events-auto`}>
      {top}
      {children && <div className="flex flex-wrap items-center gap-2.5 [&>*]:pointer-events-auto">{children}</div>}
    </div>
  );
}

/** Where a wire leaves one card and meets the next: side to side on one row, bottom to top across rows. */
export function ends(a: { x: number; y: number }, b: { x: number; y: number }, W: number, H: number) {
  if (Math.abs(a.y - b.y) < H / 2) {
    const right = b.x > a.x;
    return [{ x: right ? a.x + W + 14 : a.x - 14, y: a.y + H / 2 }, { x: right ? b.x - 14 : b.x + W + 14, y: b.y + H / 2 }] as const;
  }
  const down = b.y > a.y;
  const dx = Math.max(-W / 3, Math.min(W / 3, (b.x - a.x) / 3));
  return [{ x: a.x + W / 2 + dx, y: down ? a.y + H + 14 : a.y - 70 }, { x: b.x + W / 2 - dx, y: down ? b.y - 70 : b.y + H + 14 }] as const;
}

export function Wire({ p, q, k }: { p: { x: number; y: number }; q: { x: number; y: number }; k: number }) {
  const ang = Math.atan2(q.y - p.y, q.x - p.x);
  const s = 9 / k;
  const head = `M${q.x - s * Math.cos(ang - 0.6)} ${q.y - s * Math.sin(ang - 0.6)} L${q.x} ${q.y} L${q.x - s * Math.cos(ang + 0.6)} ${q.y - s * Math.sin(ang + 0.6)}`;
  return <g className="stroke-desk-wire" fill="none" strokeWidth={1.4 / k} strokeLinecap="round" strokeLinejoin="round"><path className="dh-edge" pathLength={1} d={`M${p.x} ${p.y} L${q.x} ${q.y}`} /><path d={head} /></g>;
}

/** A label on the board that keeps its size whatever the zoom. */
export function Tag({ x, y, k, children }: { x: number; y: number; k: number; children: ReactNode }) {
  return <span className="pointer-events-none absolute rounded-full border border-desk-rule bg-desk-bg px-2 py-0.75 text-caption whitespace-nowrap text-desk-muted" style={{ left: x, top: y, transform: `translate(-50%, -50%) scale(${1 / k})` }}>{children}</span>;
}

/** Labels for wires that keep clear of each other: one that would land on another slides along its own wire. */
export function placeTags(wires: { key: string; text: string; p: { x: number; y: number }; q: { x: number; y: number } }[], k: number) {
  const out: { key: string; x: number; y: number; w: number; text: string }[] = [];
  const h = 28 / k;
  for (const e of wires) {
    const w = (e.text.length * 7.4 + 24) / k;
    const clash = (c: { x: number; y: number }) => out.reduce((n, o) => n + Math.max(0, (o.w + w) / 2 - Math.abs(o.x - c.x)) * Math.max(0, h - Math.abs(o.y - c.y)), 0);
    const spot = [0.5, 0.35, 0.65, 0.22, 0.78, 0.12, 0.88].map((t) => ({ x: e.p.x + (e.q.x - e.p.x) * t, y: e.p.y + (e.q.y - e.p.y) * t }))
      .reduce((best, c) => (clash(c) < clash(best) ? c : best));
    out.push({ key: e.key, ...spot, w, text: e.text });
  }
  return out;
}
