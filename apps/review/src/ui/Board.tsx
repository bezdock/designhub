import { createContext, memo, type PointerEvent as RPointerEvent, type ReactNode, type RefObject, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Camera, DRIFT, type Rect, useZoomPercent } from '../lib/camera';
import { type CardSize, type Line, type Link, pathOf, placeLabels, type Pt, routeLines } from '../lib/wires';
import { bar, card } from './Desk';

export type Tool = 'select' | 'hand' | 'comment';

/** One ruled line of the paper, in world units; every fifth is darker and numbered. */
const LINE = 48;
/** True while two fingers are on a board, so the item under one finger does not move with them. */
let pinching = false;

/** The layer above the cards, drawn at screen size, and the camera that moves it. */
const Top = createContext<{ layer: HTMLElement | null; camera: Camera } | null>(null);

/** A length in world units, for a style inside a scaled OnTop. */
export const world = (n: number) => `calc(${n}px * var(--k))`;
/** How far outside the board, in screen px, something on top is still kept in place. Wider than any name. */
const MARGIN = 500;

/**
 * Something that keeps its size whatever the zoom: a name, a label, an outline. It is pinned to a world point, on a layer of
 * its own above the cards, so following the zoom does not redraw them. `scaled` also gives it the zoom as --k, for `world`.
 */
export function OnTop({ x, y, w = 0, h = 0, scaled = false, children }: { x: number; y: number; w?: number; h?: number; scaled?: boolean; children: ReactNode }) {
  const { layer, camera } = useContext(Top)!;
  const pin = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = pin.current;
    if (!el || !layer) return;
    let at = NaN, shown: boolean | undefined;
    const draw = () => {
      const near = camera.sees(x, y, w, h, MARGIN);
      if (near !== shown) { shown = near; el.style.visibility = near ? '' : 'hidden'; }
      if (!near || at === camera.now.k) return;
      at = camera.now.k;
      el.style.transform = `translate(${x * at}px, ${y * at}px)`;
      if (scaled) el.style.setProperty('--k', String(at));
    };
    draw();
    return camera.watch(draw);
  }, [camera, layer, x, y, w, h, scaled]);
  return layer && createPortal(<div ref={pin} className="absolute top-0 left-0">{children}</div>, layer);
}

/**
 * What a card shows, left undrawn while the card is more than a board's width away. The card itself stays, so Tab still reaches it.
 */
export function InView({ camera, x, y, w, h, children }: Rect & { camera: Camera; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let shown: boolean | undefined;
    const draw = () => {
      const near = camera.sees(x, y, w, h, Math.max(camera.size.w, camera.size.h));
      if (near !== shown) { shown = near; box.current!.style.visibility = near ? '' : 'hidden'; }
    };
    draw();
    return camera.watch(draw);
  }, [camera, x, y, w, h]);
  return <div ref={box} className="size-full">{children}</div>;
}

/**
 * The board: ruled paper with line numbers in the margin, the world drawn on top. Drag the paper to move, scroll or pinch to zoom.
 * Items handle their own presses; a press that lands on the paper pans.
 */
export function Board({ camera, view, tool, children, onPaper, label, gutter = true }: {
  camera: Camera; view: RefObject<HTMLDivElement | null>; tool: Tool; children: ReactNode; onPaper?: () => void; label: string; gutter?: boolean;
}) {
  const { zoomAt, panBy } = camera;
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const pinch = useRef(0);
  const paper = useRef<SVGSVGElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const top = useMemo(() => ({ layer, camera }), [layer, camera]);

  // paper, cards and labels are layers of their own: a pan slides them, and only what comes into view is drawn
  useLayoutEffect(() => {
    const off = camera.attach(view.current!);
    const dot = devicePixelRatio, snap = (n: number) => Math.round(n * dot) / dot;
    let last = NaN, ruled = '';
    const draw = () => {
      const { now: { x, y, k }, drawn, size } = camera;
      const block = LINE * 5 * k;
      const to = `translate3d(${snap(x)}px, ${snap(y)}px, 0)`;
      // the paper starts on the last numbered line above the board
      paper.current!.style.transform = `translate3d(0, ${snap((y % block) - (y > 0 ? block : 0))}px, 0) scaleY(${k / drawn})`;
      const lines = `${drawn} ${size.w} ${size.h}`;
      if (lines !== ruled) { ruled = lines; rule(paper.current!, LINE * drawn, size); }
      cards.current!.style.transform = `${to} scale(${k})`;
      // while it moves, the browser slides and stretches what it has drawn; at rest, and once a zoom has stretched it too far, it draws the board sharp
      const hint = camera.moving && (k !== drawn || drawn === last) ? 'transform' : '';
      last = drawn;
      paper.current!.style.willChange = cards.current!.style.willChange = hint;
      if (layer) { layer.style.transform = to; layer.style.willChange = camera.moving ? 'transform' : ''; }
    };
    draw();
    const unwatch = camera.watch(draw);
    return () => { unwatch(); off(); };
  }, [camera, view, layer]);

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

  return (
    <div ref={view} role="application" aria-label={label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      className="dh-board absolute inset-0 overflow-hidden select-none" data-tool={tool} style={{ touchAction: 'none' }}>
      <svg ref={paper} aria-hidden className="pointer-events-none absolute top-0 left-0 origin-top fill-desk-ink"><path fillOpacity={0.035} /><path fillOpacity={0.07} /></svg>
      {gutter && <Gutter camera={camera} />}
      <div ref={cards} className="absolute top-0 left-0 origin-top-left"><Top value={top}>{children}</Top></div>
      <div ref={setLayer} className="pointer-events-none absolute top-0 left-0" />
    </div>
  );
}

/**
 * Rules the paper: every line on the first path, every fifth again on the second. Tall enough that its foot stays out of sight when
 * the paper starts a block above the board or is stretched mid-zoom. Two paths and not a CSS gradient: they redraw 20 times faster.
 */
function rule(paper: SVGSVGElement, step: number, { w, h }: { w: number; h: number }) {
  const high = h * DRIFT + step * 5 * DRIFT;
  paper.setAttribute('width', String(w));
  paper.setAttribute('height', String(high));
  const every = (gap: number) => Array.from({ length: Math.ceil(high / gap) }, (_, i) => `M0 ${i * gap}h${w}v1H0z`).join('');
  paper.children[0]!.setAttribute('d', every(step));
  paper.children[1]!.setAttribute('d', every(step * 5));
}

/** The line numbers in the margin. */
function Gutter({ camera }: { camera: Camera }) {
  const [{ first, block, count }, setAt] = useState({ first: 0, block: 0, count: 0 });
  const slide = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const draw = () => {
      const { now: { y, k }, size } = camera;
      const at = { block: LINE * 5 * k, first: Math.ceil(-y / (LINE * 5 * k)), count: Math.ceil(size.h / (LINE * 5 * k)) + 1 };
      slide.current!.style.transform = `translate3d(0, ${y}px, 0)`;
      slide.current!.style.willChange = camera.moving ? 'transform' : '';
      setAt((a) => (a.first === at.first && a.block === at.block && a.count === at.count ? a : at));
    };
    draw();
    return camera.watch(draw);
  }, [camera]);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-9.5 border-r border-desk-rule">
      <div ref={slide} className="absolute inset-x-0 top-0">
        {Array.from({ length: count }, (_, i) => {
          const n = first + i;
          // numbered like lines of a file: the board's origin sits some way down the page, so the numbers stay positive
          return n + 12 > 0 ? <span key={n} className="absolute right-2.5 font-mono text-micro text-desk-muted" style={{ top: n * block - 6 }}>{(n + 12) * 5 + 1}</span> : null;
        })}
      </div>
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

const HOLD = 400;
/** A press on a board item: a click opens it, a drag moves it (in world units), unless the hand tool is on. Pointing at it, or holding it on a touch screen, picks it. */
export function useItemDrag(camera: Camera, onMove: (dx: number, dy: number) => void, onTap: (e: RPointerEvent) => void, onPick?: (on: boolean) => void) {
  const s = useRef<{ x: number; y: number; d: number; held: boolean } | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    onPointerDown: (e: RPointerEvent) => { if (e.button) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); s.current = { x: e.clientX, y: e.clientY, d: 0, held: false };
      clearTimeout(timer.current);
      if (e.pointerType === 'touch' && onPick) timer.current = window.setTimeout(() => { const p = s.current; if (p && p.d <= 4 && !pinching) { p.held = true; onPick(true); } }, HOLD);
    },
    onPointerEnter: (e: RPointerEvent) => { if (e.pointerType !== 'touch') onPick?.(true); },
    onPointerLeave: (e: RPointerEvent) => { if (e.pointerType !== 'touch') onPick?.(false); },
    onPointerMove: (e: RPointerEvent) => {
      const p = s.current;
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.d += Math.abs(dx) + Math.abs(dy);
      p.x = e.clientX; p.y = e.clientY;
      if (p.d > 4 && !pinching) onMove(dx / camera.now.k, dy / camera.now.k);
    },
    onPointerUp: (e: RPointerEvent) => { const p = s.current; s.current = null; clearTimeout(timer.current); if (p && !p.held && p.d <= 4 && !pinching) onTap(e); },
    onPointerCancel: () => { s.current = null; clearTimeout(timer.current); },
    onContextMenu: (e: { preventDefault: () => void }) => { if (s.current) e.preventDefault(); },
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
export function Tools({ tool, onTool, camera, onFit, phone = false }: { tool: Tool; onTool: (t: Tool) => void; camera: Camera; onFit: () => void; phone?: boolean }) {
  const percent = useZoomPercent(camera);
  const b = 'flex size-9 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink';
  const names: Record<Tool, string> = { select: 'Select', hand: 'Move around', comment: 'Comment' };
  return (
    <div role="toolbar" aria-label="Board" className={`flex items-center gap-1 p-1 ${card.replace('rounded-row', 'rounded-lg')}`}>
      {!phone && (['select', 'hand', 'comment'] as const).map((t) => (
        <button key={t} type="button" aria-pressed={tool === t} title={names[t]} aria-label={names[t]} onClick={() => onTool(t)}
          className={`${b} ${tool === t ? 'bg-desk-signal/14 text-desk-signal-text' : ''}`}><Svg d={ICON[t]} /></button>
      ))}
      {!phone && <span aria-hidden className="mx-1 h-6 w-px bg-desk-rule" />}
      <button type="button" aria-label="Zoom out" onClick={() => camera.zoomStep(1 / 1.25)} className={b}><Svg d={<path d="M6 12h12" />} /></button>
      <span className="w-11 text-center font-mono text-code" aria-live="polite">{percent}%</span>
      <button type="button" aria-label="Zoom in" onClick={() => camera.zoomStep(1.25)} className={b}><Svg d={<path d="M6 12h12M12 6v12" />} /></button>
      <button type="button" onClick={onFit} className={`${b} w-auto px-2.5 font-medium`}>Fit</button>
      {!phone && <span aria-hidden className="mx-1 h-6 w-px bg-desk-rule" />}
      {!phone && <button type="button" aria-label="Full view" title="Full view" className={b}
        onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => undefined); }}><Svg d={ICON.full} /></button>}
    </div>
  );
}

/** A list beside the board: screens or cases, folding to a single row when the reviewer wants the whole board. */
function List<T extends string>({ title, items, value, onPick, open, onOpen }: {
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

/** Drawn again only when its own rows change, not with every zoom of the board beside it. */
export const SideList = memo(List) as typeof List;

/** A short line on how to use the board. */
export function Hint({ text }: { text: ReactNode }) {
  return <div className={`px-3.5 py-2 text-desk-muted ${bar}`}>{text}</div>;
}

/** Puts every moved card back where the board lays it out. Shown only once something was moved. */
export function ResetLayout({ onReset }: { onReset: () => void }) {
  return <button type="button" onClick={onReset} className={`px-3.5 py-2 font-medium ${bar}`}>Reset layout</button>;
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

/**
 * The lines between cards and their labels. At rest the lines are quiet and a label shows only where it has room;
 * pick a card and its own lines and labels stand out while the rest step back.
 */
export function useWires(links: Link[], at: Map<string, Pt>, size: CardSize, k: number, active?: string) {
  // a card being dragged moves at once, and so does the board in a zoom; lines and labels follow as fast as they can be worked out
  const spots = useDeferredValue(at);
  const zoom = useDeferredValue(k);
  const lines = useMemo(() => routeLines(links, spots, size), [links, spots, size]);
  const own = useMemo(() => (active ? lines.filter((l) => l.from === active || l.to === active) : []), [lines, active]);
  const labels = useMemo(() => (own.length ? placeLabels(own, spots, size, zoom, true) : placeLabels(lines, spots, size, zoom)), [own, lines, spots, size, zoom]);
  return { lines, own, labels };
}

/** The lines drawn. When `faint`, as on a small board, only the straight ones show fully until a card is picked. */
export const Wires = memo(function Wires({ lines, own, k, faint = false }: { lines: Line[]; own: Line[]; k: number; faint?: boolean }) {
  const paths = useMemo(() => lines.map((l) => pathOf(l.pts)), [lines]);
  // far out, the arrow stays shorter than the last stretch of its line
  const s = Math.min(7 / k, 26);
  return (
    // transform-gpu: one layer for all the lines. Left to itself the browser makes one per line and compares each with every card on every step
    <svg aria-hidden className="pointer-events-none absolute top-0 left-0 overflow-visible transform-gpu" width="1" height="1">
      {lines.map((l, i) => {
        const { d, tip, angle } = paths[i]!;
        const arm = (t: number) => `${tip.x - s * Math.cos(angle + t)} ${tip.y - s * Math.sin(angle + t)}`;
        const on = own.includes(l);
        return (
          <g key={l.key} data-wire={l.key} data-on={on || undefined} fill="none" strokeWidth={(on ? 1.8 : 1.2) / k} strokeLinecap="round" strokeLinejoin="round"
            className={`transition-opacity duration-(--motion-duration-base) ${on ? 'stroke-desk-ink' : 'stroke-desk-wire'} ${own.length && !on ? 'opacity-30' : !own.length && faint && l.pts.length > 2 ? 'opacity-45' : ''}`}>
            <path className="dh-edge" pathLength={1} d={d} /><path d={`M${arm(-0.6)} L${tip.x} ${tip.y} L${arm(0.6)}`} />
          </g>
        );
      })}
    </svg>
  );
});

/** What a line's tap is, on the board at the same size whatever the zoom. */
export function Tag({ x, y, on, children }: { x: number; y: number; on: boolean; children: ReactNode }) {
  return <OnTop x={x} y={y}><span data-tag className={`absolute -translate-1/2 rounded-tab bg-desk-bg px-1 text-caption leading-tight whitespace-nowrap ${on ? 'font-medium text-desk-ink' : 'text-desk-muted'}`}>{children}</span></OnTop>;
}

/** What a card is called, above its top left corner. */
export function Name({ x, y, delay = 0, children }: { x: number; y: number; delay?: number; children: ReactNode }) {
  return <OnTop x={x} y={y}><div className="dh-rise absolute bottom-0 left-0 flex items-baseline gap-1.5 pb-2 whitespace-nowrap" style={{ animationDelay: `${0.04 * delay}s` }}>{children}</div></OnTop>;
}

/** The outline of the card in hand. */
export function Picked({ x, y, w, h, radius }: Rect & { radius: string }) {
  return <OnTop x={x} y={y} w={w} h={h} scaled><div aria-hidden className="outline-solid outline-desk-signal" style={{ width: world(w), height: world(h), borderRadius: `calc(var(${radius}) * var(--k))`, outlineWidth: `max(3px, ${world(3)})`, outlineOffset: `max(6px, ${world(6)})` }} /></OnTop>;
}
