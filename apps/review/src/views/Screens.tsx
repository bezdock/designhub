import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScreenInfo } from '../lib/core';
import { boardSpots, type Edge, edgesOf, phoneSpots } from '../lib/journey';
import type { Loaded } from '../lib/model';
import { commentsOf, shortDate, type Tree } from '../lib/twin';
import { Board, Hint, type Rect, SideList, type Tool, Tools, useCamera, useItemDrag } from '../ui/Board';
import { card, Seg } from '../ui/Desk';
import { type Box, Live, Proto, useScreenHtml } from './Live';
import { FileRows, MODES, PartText, type TwinMode, useTwin } from './Twin';

type Snap = { files: Record<string, string>; css: string };
type Theme = 'light' | 'dark';
const W = 390;
const H = 844;
const WIDTHS = [{ id: 390, name: 'Phone', h: 844 }, { id: 768, name: 'Tablet', h: 1024 }, { id: 1280, name: 'Desktop', h: 800 }] as const;
type Width = (typeof WIDTHS)[number]['id'];

export interface Question { id: string; topic: string; text: string; options: string[]; recommended: number }
/** Open design/questions/*.md: what the agent waits on. */
function openQuestions(files: Record<string, string>): Question[] {
  const out: Question[] = [];
  for (const [p, t] of Object.entries(files).sort()) {
    if (!/^design\/questions\/[^/]+\.md$/.test(p) || !/^status:[ \t]*open[ \t]*$/m.test(t)) continue;
    const body = t.replace(/^---[\s\S]*?---\n/, '').trim().split('\n');
    out.push({
      id: p.split('/').pop()!.replace(/\.md$/, ''),
      topic: /^topic: (.+)$/m.exec(t)?.[1]?.trim() ?? 'the design',
      text: body[0] ?? '',
      options: body.filter((l) => l.startsWith('- ')).map((l) => l.slice(2)),
      recommended: Number(/^recommended: (\d+)$/m.exec(t)?.[1] ?? -1),
    });
  }
  return out;
}

/** One case of a screen: a state of its own, or a sheet or menu it opens. */
interface Case { id: string; name: string; when: string; screen: string; state: string }
const STATE_WHEN: Record<string, string> = { default: 'As it usually looks, with its sample data.', empty: 'Nothing has been added yet.', loading: 'While it loads.', error: 'When something goes wrong.', saving: 'While it saves.' };
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ');

function casesOf(info: ScreenInfo, screens: ScreenInfo[], edges: Edge[]): Case[] {
  const states: Case[] = (info.states.length ? info.states : ['default']).map((s) => ({ id: s, name: title(s), when: STATE_WHEN[s] ?? `In its ${s.replace(/-/g, ' ')} state.`, screen: info.id, state: s }));
  const opens = edges.filter((e) => e.from === info.id && (e.sheet || e.menu)).map((e) => {
    const to = screens.find((s) => s.id === e.to);
    return { id: `open:${e.to}`, name: to?.title ?? title(e.to), when: `Opens on: ${e.label}.`, screen: e.to, state: 'default' };
  });
  return [...states, ...opens];
}

const statusWords = (s: ScreenInfo, changed: number, queued: boolean) =>
  queued ? 'Queued' : `${{ in_review: 'In review', approved: 'Approved', draft: 'Draft', deprecated: 'Deprecated' }[s.status] ?? s.status}${changed ? `, ${changed} ${changed === 1 ? 'change' : 'changes'}` : ''}`;
const tone = (s: ScreenInfo, queued: boolean) => (queued ? 'ok' : s.status === 'in_review' ? 'signal' : s.status === 'approved' ? 'ok' : 'muted') as 'ok' | 'signal' | 'muted';

interface Props {
  loaded: Loaded;
  head: Snap; base?: Snap | undefined;
  screens: ScreenInfo[];
  trees: Record<string, Tree>;
  focus?: string | undefined;
  onFocus: (id?: string) => void;
  queuedNames: Set<string>;
  login?: string | undefined;
  phone: boolean;
  /** the header: repo pill, spaces, the review count */
  top: ReactNode;
  onApprove: () => void; onAsk: () => void; can: boolean;
  onComment: (on: string, text: string) => void;
  onResolve: (id: string) => void; resolving: Set<string>;
  onAnswer: (q: string, pick: number) => void; answered: Record<string, number>;
  mode: TwinMode; onMode: (m: TwinMode) => void;
  versions?: { ids: string[]; onOpen: (id: string) => void } | undefined;
}

/** Screens: every screen of the app on one board, laid out by its own taps. Open one and its cases spread out in light and dark. */
export function ScreensBoard(p: Props) {
  const view = useRef<HTMLDivElement>(null);
  const camera = useCamera(view);
  const [tool, setTool] = useState<Tool>('select');
  const [listOpen, setListOpen] = useState(!p.phone);
  const edges = useMemo(() => edgesOf(p.trees, p.screens), [p.trees, p.screens]);
  const info = p.focus ? p.screens.find((s) => s.id === p.focus) : undefined;
  const panelW = listOpen && !p.phone ? 290 : 40;

  return (
    <div className="dh-desk relative h-dvh overflow-hidden bg-desk-bg text-body-sm text-desk-ink">
      {info
        ? <Focus key={info.id} {...p} info={info} edges={edges} camera={camera} view={view} tool={tool} setTool={setTool} listOpen={listOpen} setListOpen={setListOpen} />
        : <Overview {...p} edges={edges} camera={camera} view={view} tool={tool} setTool={setTool} listOpen={listOpen} setListOpen={setListOpen} panelW={panelW} />}
    </div>
  );
}

type Shared = Props & { edges: Edge[]; camera: ReturnType<typeof useCamera>; view: RefObject<HTMLDivElement | null>; tool: Tool; setTool: (t: Tool) => void; listOpen: boolean; setListOpen: (o: boolean) => void };

function Overview({ screens, edges, head, base, loaded, queuedNames, login, onFocus, camera, view, tool, setTool, listOpen, setListOpen, panelW, phone, top }: Shared & { panelW: number }) {
  const spots = useMemo(() => (phone ? phoneSpots(screens, edges) : boardSpots(screens, edges)), [phone, screens, edges]);
  const COL = phone ? 500 : 790;
  const ROW = phone ? 1120 : 1140;
  const order = useCallback((e: Edge) => { const s = spots.get(e.from); return s ? s.row * 100 + s.col : 1e9; }, [spots]);
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const pos = useCallback((id: string) => { const s = spots.get(id); const m = moved[id]; return s ? { x: s.col * COL + (m?.x ?? 0), y: s.row * ROW + (m?.y ?? 0) } : undefined; }, [spots, moved, COL, ROW]);
  const bounds = useMemo<Rect>(() => {
    const ps = [...spots.values()];
    if (!ps.length) return { x: 0, y: 0, w: W, h: H };
    const x0 = Math.min(...ps.map((s) => s.col * COL)), y0 = Math.min(...ps.map((s) => s.row * ROW));
    return { x: x0, y: y0 - 60, w: Math.max(...ps.map((s) => s.col * COL)) - x0 + W, h: Math.max(...ps.map((s) => s.row * ROW)) - y0 + H + 60 };
  }, [spots, COL, ROW]);
  const fitAll = useCallback((smooth = true) => camera.fit(bounds, phone ? { l: 30, r: 14, t: 120, b: 110 } : { l: panelW + 40, r: 40, t: 120, b: 80 }, 0.6, smooth), [camera, bounds, panelW, phone]);
  // fit once the taps are known, and again if they change the layout, so the first look shows every screen
  const fitted = useRef('');
  const shape = JSON.stringify(bounds);
  useEffect(() => { if (spots.size && fitted.current !== shape) { fitAll(fitted.current !== ''); fitted.current = shape; } }, [spots, shape, fitAll]);
  // a tap back to where the person came from (a tab bar's way home) is already drawn the other way
  const wires = useMemo(() => edges.filter((e) => !edges.some((x) => x.from === e.to && x.to === e.from && order(x) < order(e))), [edges, order]);
  const [changes, setChanges] = useState<Record<string, number>>({});
  const onChanged = useCallback((id: string, n: number) => setChanges((c) => (c[id] === n ? c : { ...c, [id]: n })), []);
  const k = camera.cam.k;
  // labels keep clear of each other: one that would land on another slides along its own wire
  const tags = useMemo(() => {
    const out: { key: string; x: number; y: number; w: number; text: string }[] = [];
    for (const e of wires) {
      const a = pos(e.from), b = pos(e.to);
      if (!a || !b) continue;
      const [p, q] = ends(a, b);
      const w = (e.label.length * 7.4 + 24) / k, h = 28 / k;
      const clash = (c: { x: number; y: number }) => out.reduce((n, o) => n + Math.max(0, (o.w + w) / 2 - Math.abs(o.x - c.x)) * Math.max(0, h - Math.abs(o.y - c.y)), 0);
      const spot = [0.5, 0.35, 0.65, 0.22, 0.78, 0.12, 0.88].map((t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }))
        .reduce((best, c) => (clash(c) < clash(best) ? c : best));
      out.push({ key: `${e.from}>${e.to}`, ...spot, w, text: e.label });
    }
    return out;
  }, [wires, pos, k]);
  const list = useMemo(() => screens.filter((s) => spots.has(s.id)).toSorted((a, b) => { const x = spots.get(a.id)!, y = spots.get(b.id)!; return x.row - y.row || x.col - y.col; }), [screens, spots]);

  return (
    <>
      <Board camera={camera} view={view} tool={tool} label="Screens board" gutter={!phone}>
        <svg aria-hidden className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1">
          {wires.map((e) => { const a = pos(e.from), b = pos(e.to); return a && b ? <Wire key={`${e.from}>${e.to}`} a={a} b={b} k={k} /> : null; })}
        </svg>
        {screens.map((s, i) => {
          const at = pos(s.id);
          if (!at) return null;
          return <ScreenCard key={s.id} info={s} at={at} k={k} head={head} base={base} loaded={loaded} login={login} delay={i} n={casesOf(s, screens, edges).length} queued={queuedNames.has(s.id)}
            onChanged={onChanged} onOpen={() => onFocus(s.id)} onMove={(dx, dy) => setMoved((m) => ({ ...m, [s.id]: { x: (m[s.id]?.x ?? 0) + dx, y: (m[s.id]?.y ?? 0) + dy } }))} tool={tool} />;
        })}
        {!phone && tags.map((t) => <Tag key={t.key} x={t.x} y={t.y} k={k}>{t.text}</Tag>)}
      </Board>
      <Chrome top={top} phone={phone}>
        {!phone && <Hint text="Drag to move around, scroll to zoom, drag a screen to move it. Tap a screen to open its cases." />}
        {phone && <Hint text="Pinch to zoom, drag to move around. Tap one to open it." />}
      </Chrome>
      {!phone && (
        <div className="absolute top-[124px] bottom-24 left-12 z-20 flex flex-col">
          <SideList title="Screens" open={listOpen} onOpen={setListOpen} onPick={(id) => onFocus(id)}
            items={list.map((s) => ({ id: s.id, name: s.id, sub: statusWords(s, changes[s.id] ?? 0, queuedNames.has(s.id)), n: casesOf(s, screens, edges).length, tone: tone(s, queuedNames.has(s.id)) }))} />
        </div>
      )}
      <div className={`absolute z-20 ${phone ? 'right-3 bottom-24' : 'right-4 bottom-4'}`}>
        <Tools tool={tool} onTool={setTool} k={k} onZoom={camera.zoomStep} onFit={() => fitAll()} phone={phone} />
      </div>
    </>
  );
}

/** The header row and anything that hangs under it, above the board. */
function Chrome({ top, children, phone }: { top: ReactNode; children?: ReactNode; phone: boolean }) {
  return (
    <div className={`pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col gap-2.5 ${phone ? 'p-3' : 'py-3.5 pr-4 pl-12'} [&>*]:pointer-events-auto`}>
      {top}
      {children && <div className="flex flex-wrap items-center gap-2.5 [&>*]:pointer-events-auto">{children}</div>}
    </div>
  );
}

/** Where a wire leaves one card and meets the next: side to side on one row, bottom to top across rows. */
function ends(a: { x: number; y: number }, b: { x: number; y: number }) {
  if (Math.abs(a.y - b.y) < H / 2) {
    const right = b.x > a.x;
    return [{ x: right ? a.x + W + 14 : a.x - 14, y: a.y + H / 2 }, { x: right ? b.x - 14 : b.x + W + 14, y: b.y + H / 2 }] as const;
  }
  const down = b.y > a.y;
  const dx = Math.max(-W / 3, Math.min(W / 3, (b.x - a.x) / 3));
  return [{ x: a.x + W / 2 + dx, y: down ? a.y + H + 14 : a.y - 70 }, { x: b.x + W / 2 - dx, y: down ? b.y - 70 : b.y + H + 14 }] as const;
}

function Wire({ a, b, k }: { a: { x: number; y: number }; b: { x: number; y: number }; k: number }) {
  const [p, q] = ends(a, b);
  const ang = Math.atan2(q.y - p.y, q.x - p.x);
  const s = 9 / k;
  const head = `M${q.x - s * Math.cos(ang - 0.6)} ${q.y - s * Math.sin(ang - 0.6)} L${q.x} ${q.y} L${q.x - s * Math.cos(ang + 0.6)} ${q.y - s * Math.sin(ang + 0.6)}`;
  return <g className="stroke-desk-wire" fill="none" strokeWidth={1.4 / k} strokeLinecap="round" strokeLinejoin="round"><path className="dh-edge" d={`M${p.x} ${p.y} L${q.x} ${q.y}`} /><path d={head} /></g>;
}

/** A label on the board that keeps its size whatever the zoom. */
function Tag({ x, y, k, children }: { x: number; y: number; k: number; children: ReactNode }) {
  return <span className="pointer-events-none absolute rounded-full border border-desk-rule bg-desk-bg px-2 py-0.75 text-caption whitespace-nowrap text-desk-muted" style={{ left: x, top: y, transform: `translate(-50%, -50%) scale(${1 / k})` }}>{children}</span>;
}

/** Changed parts of a screen: the outline and its tag, drawn over the render. */
function Marks({ boxes, parts, comments, k, scale = 1 }: { boxes: Record<string, Box>; parts: string[]; comments: number; k: number; scale?: number }) {
  return <>{parts.map((path, i) => {
    const b = boxes[path];
    if (!b) return null;
    return (
      <span key={path} aria-hidden className="pointer-events-none absolute" style={{ left: b.x * scale - 4, top: b.y * scale - 4, width: b.w * scale + 8, height: b.h * scale + 8 }}>
        <span className="dh-trace absolute inset-0 rounded-lg border-desk-signal" style={{ borderWidth: Math.max(2, 2 / k) }} />
        <span className="absolute right-0 bottom-full origin-bottom-right rounded-full bg-desk-signal px-2 py-0.5 text-caption font-semibold whitespace-nowrap text-desk-on-signal" style={{ transform: `translateY(50%) scale(${Math.max(1, 0.9 / k)})`, right: 34 / Math.max(1, k * 2) }}>Changed</span>
        {i === 0 && comments > 0 && <span className="dh-pin absolute top-0 left-full flex size-5.5 origin-left items-center justify-center rounded-[50%_50%_50%_4px] bg-desk-signal text-caption font-semibold text-desk-on-signal" style={{ transform: `translate(4px, -50%) scale(${Math.max(1, 0.9 / k)})` }}>{comments}</span>}
      </span>
    );
  })}</>;
}

function useChangedParts(head: Snap, base: Snap | undefined, info: ScreenInfo, login?: string) {
  const data = useTwin(head, base, info.id, info.platforms, login);
  const changed = useMemo(() => (data?.twin.parts ?? []).filter((x) => x.change).map((x) => x.path), [data]);
  return { data, changed };
}

function ScreenCard({ info, at, k, head, base, loaded, login, delay, n, queued, onChanged, onOpen, onMove, tool }: {
  info: ScreenInfo; at: { x: number; y: number }; k: number; head: Snap; base?: Snap | undefined; loaded: Loaded; login?: string | undefined; delay: number; n: number; queued: boolean;
  onChanged: (id: string, n: number) => void; onOpen: () => void; onMove: (dx: number, dy: number) => void; tool: Tool;
}) {
  const { html } = useScreenHtml(head, info.id, { theme: 'light' });
  const { changed } = useChangedParts(head, base, info, login);
  useEffect(() => { onChanged(info.id, changed.length); }, [info.id, changed.length, onChanged]);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const onBoxes = useCallback((b: Record<string, Box>) => setBoxes(b), []);
  const comments = useMemo(() => commentsOf(loaded.head.files).filter((c) => c.on.startsWith(`${info.id}#`) && c.status !== 'resolved').length, [loaded.head.files, info.id]);
  const drag = useItemDrag(k, onMove, onOpen);
  const sub = queued ? 'queued' : info.status === 'draft' ? 'draft' : n > 1 ? `${n} cases` : '';
  return (
    <div data-item className="dh-rise absolute" style={{ left: at.x, top: at.y, width: W, height: H, animationDelay: `${0.04 * delay}s`, cursor: tool === 'hand' ? 'grab' : 'pointer' }} {...(tool === 'hand' ? {} : drag)}>
      <div className="pointer-events-none absolute bottom-full left-0 flex origin-bottom-left items-baseline gap-1.5 pb-2 whitespace-nowrap" style={{ transform: `scale(${1 / k})` }}>
        <span className="font-semibold">{info.id}</span><span className={queued ? 'text-desk-ok' : 'text-desk-muted'}>{sub}</span>
      </div>
      <button type="button" aria-label={`Open the ${info.id} screen`} onClick={(e) => { if (e.detail === 0) onOpen(); }}
        className="relative block size-full overflow-hidden rounded-[28px] shadow-float">
        <Live html={html} title={info.id} scale={1} screen={info.id} paths={changed} onBoxes={onBoxes} />
      </button>
      <Marks boxes={boxes} parts={changed} comments={comments} k={k} />
    </div>
  );
}

function Focus(p: Shared & { info: ScreenInfo }) {
  const { info, screens, edges, head, base, loaded, login, camera, view, tool, setTool, listOpen, setListOpen, phone, top, onFocus, mode, onMode } = p;
  const cases = useMemo(() => casesOf(info, screens, edges), [info, screens, edges]);
  const [sel, setSel] = useState<{ c: string; theme: Theme }>({ c: cases[0]!.id, theme: 'light' });
  const cur = cases.find((c) => c.id === sel.c) ?? cases[0]!;
  const [width, setWidth] = useState<Width>(390);
  const wd = WIDTHS.find((w) => w.id === width)!;
  const [version, setVersion] = useState<'before' | 'after'>('after');
  const [panel, setPanel] = useState(true);
  const GAP_X = 90, GAP_Y = 200;
  const rowY = (i: number) => i * (wd.h + GAP_Y);
  const fitRow = useCallback((i: number, smooth = true) => camera.fit({ x: 0, y: rowY(i), w: phone ? wd.id : wd.id * 2 + GAP_X, h: wd.h }, phone ? { l: 70, r: 70, t: 150, b: 330 } : { l: listOpen ? 300 : 60, r: panel ? 400 : 60, t: 150, b: 40 }, phone ? 0.5 : 0.62, smooth),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [camera, wd, listOpen, panel, phone]);
  const did = useRef('');
  useEffect(() => { const key = `${info.id}|${width}`; if (did.current !== key) { fitRow(cases.indexOf(cur), did.current !== ''); did.current = key; } }, [info.id, width, fitRow, cases, cur]);
  const pick = (c: string, theme: Theme = sel.theme) => { setSel({ c, theme }); fitRow(cases.findIndex((x) => x.id === c)); };
  const at = screens.findIndex((s) => s.id === info.id);
  const step = (d: number) => { const n = screens[(at + d + screens.length) % screens.length]; if (n) onFocus(n.id); };
  const k = camera.cam.k;
  const { data, changed } = useChangedParts(head, version === 'before' ? undefined : base, info, login);
  const comments = useMemo(() => commentsOf(loaded.head.files).filter((c) => c.on.startsWith(`${info.id}#`) && c.status !== 'resolved'), [loaded.head.files, info.id]);
  const questions = useMemo(() => openQuestions(loaded.head.files).filter((q) => q.topic === info.id || q.topic === `${info.id}s` || `${q.topic}s` === info.id), [loaded.head.files, info.id]);
  const snap = version === 'before' && base ? base : head;
  const [part, setPart] = useState<string>();
  // swipe on a phone: sideways for light and dark, up and down for the other cases
  const swipeCase = (d: number) => { const i = cases.indexOf(cur) + d; if (cases[i]) pick(cases[i]!.id); };

  const bar = (
    <div className={`flex flex-wrap items-center gap-1.5 p-1.5 ${card.replace('rounded-row', 'rounded-xl')}`}>
      <button type="button" onClick={() => onFocus(undefined)} className="flex h-9 items-center gap-1.5 rounded-tab bg-desk-raise px-2.5 font-medium"><Chev d="M15 6l-6 6 6 6" />{phone ? 'All' : 'All screens'}</button>
      <button type="button" aria-label="Previous screen" onClick={() => step(-1)} className="flex size-9 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink"><Chev d="M15 6l-6 6 6 6" /></button>
      <label className="relative flex h-9 items-center gap-1.5 rounded-tab px-2 font-semibold hover:bg-desk-raise">
        {info.id}<Chev d="M6 9l6 6 6-6" />
        <select aria-label="Screen" value={info.id} onChange={(e) => onFocus(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0">{screens.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}</select>
      </label>
      <button type="button" aria-label="Next screen" onClick={() => step(1)} className="flex size-9 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink"><Chev d="M9 6l6 6-6 6" /></button>
      {!phone && <span className="px-1.5 text-desk-muted">{cases.length} {cases.length === 1 ? 'case' : 'cases'}, light and dark</span>}
      <button type="button" onClick={p.onApprove} disabled={!p.can} aria-label="Approve" title="Approve (a)" className="flex h-9 items-center gap-1.5 rounded-tab border border-desk-rule px-2.5 font-medium text-desk-ok disabled:opacity-45">
        <Chev d="M5 12l5 5 9-11" />{!phone && (p.queuedNames.has(info.id) ? 'Approved' : 'Approve')}
      </button>
      <button type="button" onClick={p.onAsk} disabled={!p.can} aria-label="Ask for changes" title="Ask for changes (r)" className="flex h-9 items-center gap-1.5 rounded-tab border border-desk-rule px-2.5 font-medium text-desk-signal-text disabled:opacity-45">
        <Chev d="M4 20h4l11-11-4-4L4 16z" />{!phone && 'Ask for changes'}
      </button>
      {!phone && base && <Seg label="Version" items={[{ id: 'before', label: 'Before' }, { id: 'after', label: 'After' }]} value={version} onChange={setVersion} />}
      {!phone && p.versions && p.versions.ids.length > 1 && <Seg label="Versions" items={p.versions.ids.map((id, i) => ({ id, label: `v${i + 1}` }))} value={info.id} onChange={p.versions.onOpen} />}
    </div>
  );

  const panelBody = (
    <>
      <Seg label="Beside the screen" size="lg" items={phone ? MODES.filter((m) => m.id !== 'off') : MODES} value={mode} onChange={onMode} className="mx-4 mb-3" />
      {mode === 'file' && data && (
        <section aria-label="The file" className="min-h-0 flex-1 overflow-auto border-t border-desk-rule">
          <div className="px-4 pt-3 font-mono text-code text-desk-muted">{data.path}</div>
          <FileRows rows={data.rows} sel={part} onSel={setPart} />
        </section>
      )}
      {mode === 'words' && (
        <section aria-label="In plain words" className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto border-t border-desk-rule px-4 pt-3.5 pb-4">
          <div className="flex flex-col gap-1"><span className="text-caption text-desk-muted">Shows when</span><span>{cur.when}</span></div>
          {cur.screen === info.id && data?.twin.parts.map((x) => (
            <div key={x.path} onMouseEnter={() => setPart(x.path)} onFocus={() => setPart(x.path)} tabIndex={0}
              className={`flex flex-col gap-1 rounded-lg px-3 py-2.5 outline-none ${part === x.path ? 'bg-desk-raise' : ''}`}>
              <PartText p={x} />
              {x.change && base && <button type="button" onClick={() => setVersion(version === 'after' ? 'before' : 'after')} className="mt-1 w-fit rounded-tab bg-desk-raise px-2.5 py-1.5 font-medium">{version === 'after' ? 'Show before the change' : 'Show after the change'}</button>}
              {part === x.path && <CommentBox target={`${info.id}${x.ref.startsWith('#') ? x.ref : `#${x.ref}`}`} name={x.title} onComment={p.onComment} />}
            </div>
          ))}
          {comments.map((c) => (
            <div key={c.id} className="flex gap-2.5 rounded-lg border border-desk-rule p-3">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-[50%_50%_50%_4px] bg-desk-signal text-caption font-semibold text-desk-on-signal">1</span>
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-desk-muted">{c.by === login ? 'You' : title(c.by)}, {shortDate(c.at)}: <span className="text-desk-ink">{c.text}</span></span>
                {p.resolving.has(c.id) ? <span className="text-caption text-desk-muted">Resolved when you submit</span>
                  : <button type="button" onClick={() => p.onResolve(c.id)} className="w-fit text-caption text-desk-muted underline-offset-2 hover:text-desk-ink hover:underline">Resolve comment</button>}
              </div>
            </div>
          ))}
          {questions.map((q) => (
            <div key={q.id} className="flex flex-col gap-2 rounded-lg border border-desk-rule p-3">
              <span className="text-caption text-desk-muted">The agent asks, about {q.topic}</span>
              <span className="font-medium">{q.text}</span>
              {q.options.map((o, i) => {
                const picked = p.answered[q.id] === i;
                return <button key={o} type="button" aria-pressed={picked} onClick={() => p.onAnswer(q.id, i)}
                  className={`flex justify-between gap-2 rounded-tab border px-2.5 py-2 text-left ${picked || (p.answered[q.id] === undefined && i === q.recommended) ? 'border-desk-signal' : 'border-desk-rule'} ${picked ? 'bg-desk-raise' : ''}`}>
                  {o}{picked ? <span className="text-caption text-desk-muted">Queued</span> : i === q.recommended && <span className="shrink-0 text-caption text-desk-signal-text">Suggested</span>}
                </button>;
              })}
            </div>
          ))}
          <span className="mt-auto border-t border-desk-rule pt-3 text-caption text-desk-muted">{phone ? 'Swipe sideways for light and dark, up or down for the other cases.' : 'Pick any case on the canvas. All screens, at the top left, goes back.'}</span>
        </section>
      )}
    </>
  );

  return (
    <>
      <Board camera={camera} view={view} tool={tool} label={`${info.id}, its cases`} gutter={!phone}>
        {cases.map((c, i) => (['light', 'dark'] as const).map((theme) => (
          <CaseCard key={`${c.id}-${theme}`} c={c} theme={theme} x={theme === 'light' ? 0 : wd.id + GAP_X} y={rowY(i)} w={wd.id} h={wd.h} k={k} snap={snap} label={theme === 'light' ? c.name : undefined}
            on={cur.id === c.id && sel.theme === theme} play={mode === 'off' && !phone && cur.id === c.id && sel.theme === theme}
            marks={c.screen === info.id && c.state === 'default' && version === 'after' ? changed : []} hot={part} comments={comments.length}
            onPick={() => { setSel({ c: c.id, theme }); if (cur.id !== c.id) fitRow(i); }}
            onSwipe={phone ? (d) => (d === 'x' ? setSel((s) => ({ ...s, theme: s.theme === 'light' ? 'dark' : 'light' })) : swipeCase(d)) : undefined} />
        )))}
      </Board>
      <Chrome top={top} phone={phone}>
        {bar}
        {!phone && <Seg label="Width" items={WIDTHS.map((w) => ({ id: String(w.id), label: <>{w.name} <span className="ml-1 font-mono text-code text-desk-muted">{w.id}</span></> }))} value={String(width)} onChange={(v) => setWidth(Number(v) as Width)} className="p-1.5" />}
      </Chrome>
      {!phone && (
        <div className="absolute top-[124px] bottom-24 left-12 z-20 flex flex-col">
          <SideList title="Cases" open={listOpen} onOpen={setListOpen} value={cur.id} onPick={(id) => pick(id)}
            items={cases.map((c, i) => ({ id: c.id, name: c.name, sub: c.when, n: i + 1, tone: c.screen === info.id && c.state === 'default' && changed.length ? 'signal' : 'muted' }))} />
        </div>
      )}
      {!phone && (
        <aside aria-label="About this case" className={`absolute top-[124px] right-4 z-20 flex max-h-[calc(100%-210px)] flex-col overflow-hidden ${panel ? 'w-[360px]' : 'w-auto'} ${card.replace('rounded-row', 'rounded-xl')}`}>
          <div className="flex h-12 shrink-0 items-center gap-2 pr-2 pl-4">
            {panel && <><span className="font-semibold">{cur.screen === info.id ? `${info.id}, ${cur.state}` : cur.name}</span><span className="text-desk-muted">{wd.name}, {sel.theme}</span></>}
            <button type="button" aria-expanded={panel} aria-label={panel ? 'Fold the panel' : 'Show the panel'} onClick={() => setPanel(!panel)} className="ml-auto flex size-8 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink"><Chev d={panel ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></button>
          </div>
          {panel && panelBody}
        </aside>
      )}
      {phone && (
        <aside aria-label="About this case" className="absolute inset-x-0 bottom-0 z-20 flex h-[310px] flex-col rounded-t-[20px] border-t border-desk-rule bg-desk-panel pt-2 shadow-float">
          <span aria-hidden className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-desk-rule" />
          <div className="mb-3 flex items-center gap-2 px-4"><span className="font-semibold">{cur.screen === info.id ? `${info.id}, ${cur.state}` : cur.name}</span><span className="text-desk-muted">{wd.name}, {sel.theme}</span>
            <span aria-hidden className="ml-auto flex gap-1">{cases.map((c) => <i key={c.id} className={`block h-1.5 rounded-full ${c.id === cur.id ? 'w-4.5 bg-desk-signal' : 'w-1.5 bg-desk-rule'}`} />)}</span>
          </div>
          {panelBody}
        </aside>
      )}
      {!phone && (
        <div className="absolute right-4 bottom-4 z-20">
          <Tools tool={tool} onTool={setTool} k={k} onZoom={camera.zoomStep} onFit={() => fitRow(cases.indexOf(cur))} />
        </div>
      )}
    </>
  );
}

/** A comment on one part, queued with the review. */
function CommentBox({ target, name, onComment }: { target: string; name: string; onComment: (on: string, text: string) => void }) {
  const [draft, setDraft] = useState<string>();
  if (draft === undefined) return <button type="button" onClick={() => setDraft('')} className="w-fit pt-1 text-caption text-desk-muted underline-offset-2 hover:text-desk-ink hover:underline">Comment on this part</button>;
  return (
    <form className="flex flex-col gap-2 pt-1" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { onComment(target, draft.trim()); setDraft(undefined); } }}>
      <input autoFocus aria-label={`Comment on ${name}`} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setDraft(undefined)}
        className="rounded-tab border border-desk-rule bg-desk-panel px-2.5 py-1.5 outline-none focus:border-desk-signal" placeholder="What should the agent change here?" />
      <button type="submit" disabled={!draft.trim()} className="w-fit rounded-tab bg-desk-ink px-3 py-1.5 font-medium text-desk-bg disabled:opacity-50">Queue</button>
    </form>
  );
}

function CaseCard({ c, theme, x, y, w, h, k, snap, label, on, play, marks, hot, comments, onPick, onSwipe }: {
  c: Case; theme: Theme; x: number; y: number; w: number; h: number; k: number; snap: Snap; label?: string | undefined; on: boolean; play: boolean;
  marks: string[]; hot?: string | undefined; comments: number; onPick: () => void; onSwipe?: ((d: 'x' | 1 | -1) => void) | undefined;
}) {
  const { html } = useScreenHtml(snap, c.screen, { state: c.state, theme, platform: w > 900 ? 'web' : undefined });
  const { html: proto } = useScreenHtml(play ? snap : undefined, c.screen, { state: c.state, theme, proto: true });
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const onBoxes = useCallback((b: Record<string, Box>) => setBoxes(b), []);
  const paths = useMemo(() => [...new Set([...marks, ...(hot ? [hot] : [])])], [marks, hot]);
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div data-item className="dh-rise absolute" style={{ left: x, top: y, width: w, height: h }}
      onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={(e) => {
        const s = start.current; start.current = null;
        if (!s) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (onSwipe && Math.max(Math.abs(dx), Math.abs(dy)) > 40) onSwipe(Math.abs(dx) > Math.abs(dy) ? 'x' : dy < 0 ? 1 : -1);
        else if (Math.abs(dx) + Math.abs(dy) < 6) onPick();
      }}>
      <div className="pointer-events-none absolute bottom-full left-0 flex origin-bottom-left items-baseline gap-1.5 pb-2 whitespace-nowrap" style={{ transform: `scale(${1 / k})` }}>
        {label && <span className="font-semibold">{label}</span>}<span className="text-desk-muted">{theme}</span>
      </div>
      <div className="relative size-full overflow-hidden rounded-[28px] shadow-float" style={{ outline: on ? `${Math.max(3, 3 / k)}px solid var(--color-desk-signal)` : undefined, outlineOffset: Math.max(6, 6 / k) }}>
        {play ? <Proto html={proto} title={`${c.screen} prototype`} width={w} height={h} scale={1} />
          : <Live html={html} title={`${c.screen}, ${c.state}, ${theme}`} width={w} height={h} scale={1} screen={c.screen} paths={paths} onBoxes={onBoxes} />}
        {!play && <Marks boxes={boxes} parts={marks} comments={theme === 'light' ? comments : 0} k={k} />}
        {!play && hot && boxes[hot] && !marks.includes(hot) && <span aria-hidden className="pointer-events-none absolute rounded-md border-desk-signal" style={{ left: boxes[hot]!.x - 3, top: boxes[hot]!.y - 3, width: boxes[hot]!.w + 6, height: boxes[hot]!.h + 6, borderWidth: Math.max(1.5, 1.5 / k) }} />}
      </div>
    </div>
  );
}

const Chev = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
