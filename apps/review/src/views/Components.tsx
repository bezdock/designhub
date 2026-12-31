import { Fragment, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ScreenInfo } from '../lib/core';
import { type Edge, edgesOf } from '../lib/journey';
import { boundsOf, useMoved } from '../lib/layout';
import { type Contract, type Design, resolveCss, themeSets, type TokenSet } from '../lib/model';
import { componentMatrix, type Use } from '../lib/preview';
import { paintOf } from '../lib/paint';
import { fillOf, shapeOf } from '../lib/shape';
import { textOf, type Tree } from '../lib/twin';
import { Board, Chrome, Hint, type Rect, ResetLayout, SideList, Tag, type Tool, Tools, useCamera, useItemDrag, useWires, Wires } from '../ui/Board';
import { card, chip, mono, Seg } from '../ui/Desk';
import { Fitted, Specimen, useFit } from '../ui/Specimen';
import { type Box, Live, useScreenHtml } from './Live';
import { screenData } from './Twin';

type Snap = { files: Record<string, string>; css: string };
type Theme = 'light' | 'dark';
export type CompMode = 'words' | 'file' | 'off';
const MODES: { id: CompMode; label: string }[] = [{ id: 'words', label: 'Plain words' }, { id: 'file', label: 'File' }, { id: 'off', label: 'Canvas only' }];
const CW = 1180;
const CH = 620;
const CARD = { w: CW, h: CH, title: 130 };
type Part = 'matrix' | 'edges' | 'uses' | 'rules';
const CASES: { id: Part; name: string; when: string }[] = [
  { id: 'matrix', name: 'Every variant and state', when: 'Each variant in every state the contract lists, side by side.' },
  { id: 'edges', name: 'Errors and edge cases', when: 'What it does when something goes wrong, or a label gets long.' },
  { id: 'uses', name: 'Where it is used', when: 'Every place a screen uses it, read from the screen files.' },
  { id: 'rules', name: 'Rules and tokens', when: 'The rules in the contract, and which part reads which token.' },
];
const PROP: Record<string, string> = { bg: 'Fill', fg: 'Label', color: 'Label', border: 'Border', radius: 'Radius', height: 'Height', 'padding-x': 'Padding', padding: 'Padding', type: 'Type', duration: 'Motion', shadow: 'Shadow', gap: 'Gap', size: 'Size' };
const statusWord = (s: string) => ({ approved: 'Approved', in_review: 'In review', draft: 'Draft', deprecated: 'Deprecated' })[s] ?? s;

interface Comp { c: Contract; path: string; screens: string[]; label: string | undefined; status: string }

/** Components in the order a person meets them on the screens, each with the words it shows there. */
function useComps(design: Design, trees: Record<string, Tree>, order: string[], files: Record<string, string>) {
  return useMemo(() => {
    const list = design.contracts.filter((x) => x.data && !x.inherited).map((x): Comp => {
      const c = x.data!;
      const screens = order.filter((id) => trees[id]?.nodes.some((n) => n.kind === c.name));
      const node = screens.flatMap((id) => (trees[id]?.nodes ?? []).filter((n) => n.kind === c.name).map((n) => ({ n, id }))).find(({ n }) => n.args.some((a) => a.startsWith('"') || a.startsWith('{')));
      // a row in a list reads its words from the list's first item
      const data = node ? screenData(files, node.id) : {};
      const list = node && node.n.parent !== null ? trees[node.id]!.nodes[node.n.parent] : undefined;
      const each = list?.args.find((a) => a.startsWith('each='))?.slice(5);
      const row = each && Array.isArray(data[each]) ? (data[each] as Record<string, unknown>[])[0] : undefined;
      const said = node ? textOf(node.n, row ?? data) : undefined;
      return { c, path: x.path, screens, label: said && !said.startsWith('the ') ? said : c.name === 'input' ? 'Amount' : c.a11y?.role === 'button' && shapeOf(c) === 'inline' ? 'Save' : undefined, status: c.$extensions.designhub.status };
    });
    const at = (x: Comp) => { const i = order.indexOf(x.screens[0] ?? ''); return i < 0 ? 1e9 : i; };
    return list.toSorted((a, b) => at(a) - at(b) || a.c.name.localeCompare(b.c.name));
  }, [design, trees, order, files]);
}

/** One component next to the next one a person meets, with the tap that gets them there. */
function flowOf(comps: Comp[], edges: Edge[]) {
  const out: { from: string; to: string; label: string }[] = [];
  const used = comps.filter((x) => x.screens.length);
  for (let i = 1; i < used.length; i++) {
    const a = used[i - 1]!, b = used[i]!;
    const tap = edges.find((e) => a.screens.includes(e.from) && b.screens.includes(e.to));
    out.push({ from: a.c.name, to: b.c.name, label: tap ? tap.label : a.screens.some((s) => b.screens.includes(s)) ? `Also on ${b.screens.find((s) => a.screens.includes(s))}` : `Then on ${b.screens[0]}` });
  }
  return out;
}

interface Props {
  /** which repo this is, to keep where its cards were put */
  repo: string;
  design: Design; files: Record<string, string>; head: Snap;
  trees: Record<string, Tree>; screens: ScreenInfo[]; order: string[];
  name?: string | undefined; onFocus: (name?: string) => void; onScreen: (id: string) => void;
  phone: boolean; top: ReactNode;
  onApprove: () => void; onAsk: () => void; can: boolean; queuedNames: Set<string>;
  mode: CompMode; onMode: (m: CompMode) => void;
}

/** Components on the board, in the order the screens use them. Open one and its cases spread out in light and dark. */
export function ComponentsBoard(p: Props) {
  const view = useRef<HTMLDivElement>(null);
  const camera = useCamera(view);
  const [tool, setTool] = useState<Tool>('select');
  const [listOpen, setListOpen] = useState(!p.phone);
  const comps = useComps(p.design, p.trees, p.order, p.files);
  const sets = useMemo(() => themeSets(p.design), [p.design]);
  const cur = p.name ? comps.find((x) => x.c.name === p.name) : undefined;
  const shared = { ...p, comps, sets, camera, view, tool, setTool, listOpen, setListOpen };
  return (
    <div className="dh-desk relative h-dvh overflow-hidden bg-desk-bg text-body-sm text-desk-ink">
      {cur ? <Focus key={cur.c.name} {...shared} cur={cur} /> : <Overview key={`${p.repo} ${p.phone}`} {...shared} />}
    </div>
  );
}

type Shared = Props & { comps: Comp[]; sets: { theme: string; set: TokenSet }[]; camera: ReturnType<typeof useCamera>; view: RefObject<HTMLDivElement | null>; tool: Tool; setTool: (t: Tool) => void; listOpen: boolean; setListOpen: (o: boolean) => void };
const setOf = (sets: Shared['sets'], theme: Theme) => (sets.find((s) => s.theme === theme) ?? sets[0]!).set;

function Overview({ repo, comps, sets, design, trees, screens, head, camera, view, tool, setTool, listOpen, setListOpen, phone, top, onFocus, queuedNames }: Shared) {
  const edges = useMemo(() => edgesOf(trees, screens), [trees, screens]);
  const flow = useMemo(() => flowOf(comps, edges), [comps, edges]);
  const per = phone ? 1 : 3;
  const COL = CW + 520, ROW = CH + 520;
  const { moved, move, reset } = useMoved(`${repo}:components${phone ? ':phone' : ''}`);
  const auto = useMemo(() => new Map(comps.map((x, i) => [x.c.name, { x: (i % per) * COL, y: Math.floor(i / per) * ROW }])), [comps, per, COL, ROW]);
  const spots = useMemo(() => new Map([...auto].map(([name, p]) => [name, moved[name] ?? p])), [auto, moved]);
  const bounds = useMemo<Rect>(() => boundsOf(spots.values(), CW, CH), [spots]);
  const fitAll = useCallback((smooth = true) => camera.fit(bounds, phone ? { l: 20, r: 20, t: 120, b: 110 } : { l: listOpen ? 300 : 60, r: 40, t: 120, b: 80 }, 0.6, smooth), [camera, bounds, phone, listOpen]);
  const shape = useMemo(() => JSON.stringify([...auto]), [auto]);
  const fitted = useRef('');
  useEffect(() => { if (comps.length && fitted.current !== shape) { fitAll(fitted.current !== ''); fitted.current = shape; } }, [comps.length, shape, fitAll]);
  const k = camera.cam.k;
  const changedLayout = Object.keys(moved).length > 0;
  const [active, setActive] = useState<string>();
  const links = useMemo(() => flow.map((e) => ({ key: `${e.from}>${e.to}`, from: e.from, to: e.to, text: e.label })), [flow]);
  const { lines, own, labels } = useWires(links, spots, CARD, k, active);
  const light = setOf(sets, 'light');
  return (
    <>
      <Board camera={camera} view={view} tool={tool} label="Components board" gutter={!phone} onPaper={() => setActive(undefined)}>
        <Wires lines={lines} own={own} k={k} />
        {comps.map((x, i) => {
          const at = spots.get(x.c.name)!;
          return (
            <CompCard key={x.c.name} at={at} k={k} delay={i} tool={tool} bg={paintOf(design, light).paper.css} label={x.c.name} sub={queuedNames.has(x.c.name) ? 'queued' : statusWord(x.status).toLowerCase()}
              onOpen={() => onFocus(x.c.name)} onMove={(dx, dy) => move(x.c.name, at, dx, dy)}
              onPick={(on) => setActive((c) => (on ? x.c.name : c === x.c.name ? undefined : c))}>
              <CaseBody part="matrix" x={x} set={light} design={design} head={head} trees={trees} theme="light" />
            </CompCard>
          );
        })}
        {!phone && labels.map((t) => <Tag key={t.key} x={t.x} y={t.y} k={k} on={own.length > 0}>{t.text}</Tag>)}
      </Board>
      <Chrome top={top} phone={phone}><Hint text={phone ? 'Pinch to zoom, drag to move around. Tap one to open it.' : 'Tap a component to open every variant and state, light and dark.'} />{!phone && changedLayout && <ResetLayout onReset={reset} />}</Chrome>
      {!phone && (
        <div className="absolute top-31 bottom-24 left-12 z-20 flex flex-col">
          <SideList title="Components" open={listOpen} onOpen={setListOpen} onPick={(id) => onFocus(id)}
            items={comps.map((x) => ({ id: x.c.name, name: x.c.name, sub: queuedNames.has(x.c.name) ? 'Queued' : statusWord(x.status), n: CASES.length, tone: queuedNames.has(x.c.name) || x.status === 'approved' ? 'ok' : x.status === 'in_review' ? 'signal' : 'muted' }))} />
        </div>
      )}
      {phone && changedLayout && <div className="absolute bottom-6 left-3 z-20"><ResetLayout onReset={reset} /></div>}
      <div className={`absolute z-20 ${phone ? 'right-3 bottom-6' : 'right-4 bottom-4'}`}>
        <Tools tool={tool} onTool={setTool} k={k} onZoom={camera.zoomStep} onFit={() => fitAll()} phone={phone} />
      </div>
    </>
  );
}

function CompCard({ at, k, delay, tool, label, sub, onOpen, onMove, onPick, children, w = CW, h = CH, on = false, bg }: {
  at: { x: number; y: number }; k: number; delay: number; tool: Tool; label: string; sub: string; onOpen: () => void; onMove?: (dx: number, dy: number) => void; onPick?: (on: boolean) => void;
  children: ReactNode; w?: number; h?: number; on?: boolean; bg?: string | undefined;
}) {
  const drag = useItemDrag(k, onMove ?? (() => undefined), onOpen, onPick);
  return (
    <div data-item className="dh-rise absolute" style={{ left: at.x, top: at.y, width: w, height: h, animationDelay: `${0.04 * delay}s` }} {...(tool === 'hand' ? {} : drag)}>
      <div className="pointer-events-none absolute bottom-full left-0 flex origin-bottom-left items-baseline gap-1.5 pb-2 whitespace-nowrap" style={{ transform: `scale(${1 / k})` }}>
        <span className="font-semibold">{label}</span><span className="text-desk-muted">{sub}</span>
      </div>
      <div className="relative size-full overflow-hidden rounded-2xl shadow-float" style={{ background: bg, outline: on ? `${Math.max(3, 3 / k)}px solid var(--color-desk-signal)` : undefined, outlineOffset: Math.max(6, 6 / k) }}>
        <div className="pointer-events-none absolute inset-0">{children}</div>
      </div>
    </div>
  );
}

/** The variant that shows most of a ring or bar: part full, so its track, fill and end all show. */
const leadOf = (variants: (string | undefined)[]) => variants.find((v) => v && fillOf(v) > 0.5 && fillOf(v) < 1) ?? variants[0];

/** Every variant in every state, all at one scale. A ring or a sheet, too big for a grid at its real size, is also shown whole. */
function Matrix({ x, set, design, title, muted }: { x: Comp; set: TokenSet; design: Design; title: (t: string, s: string) => ReactNode; muted: string }) {
  const m = componentMatrix(x.c, set);
  const variants = m.variants.length ? m.variants : [undefined];
  const shape = shapeOf(x.c), drawn = shape === 'ring' || shape === 'bar';
  const one = variants.length * m.states.length === 1;
  const hero = shape === 'ring' && !one;
  const lead = shape === 'ring' || shape === 'bar' ? leadOf(variants) : variants[0];
  const w = Math.floor((1100 - (hero ? 340 : 0) - 110) / m.states.length - 12), h = Math.floor((drawn ? 448 : 488) / variants.length - 36);
  const { box, k, high } = useFit(w - 16, h, one ? 1.6 : 1);
  const at = (variant: string | undefined, state: string, bare = false) => <Specimen c={x.c} set={set} design={design} variant={variant} state={state} label={x.label} room={m.states.length > 1 ? 240 : 320} bare={bare} />;
  const look = (variant: string | undefined, state: string) => { const { root, parts, loading } = m.cell(variant, state); return JSON.stringify([root, parts, loading]); };
  const plain = (variant: string | undefined, state: string) => state !== 'default' && look(variant, state) === look(variant, 'default');
  const key = drawn ? m.uses(lead, 'default').filter((u) => u.part !== 'root' || u.prop === 'bg').filter((u) => ['bg', 'color', 'fg', 'fill', 'stroke'].includes(u.prop)) : [];
  return (
    <>
      <div className="flex items-baseline justify-between">{title('Every variant and state', x.c.description ?? '')}{k !== 1 && <span className="font-mono text-code" style={{ color: muted }}>{hero ? 'left at full size, the rest at' : 'drawn at'} {Math.round(k * 100)}%</span>}</div>
      <div className="flex items-center gap-10">
        {hero && <div className="flex w-[300px] shrink-0 justify-center">{at(lead, 'default')}</div>}
        <div ref={box} className="grid min-w-0 flex-1 items-center gap-x-3 gap-y-1" style={{ gridTemplateColumns: `110px repeat(${m.states.length}, ${w}px)` }}>
          <span />
          {m.states.map((s) => <span key={s} className="text-center font-mono text-code" style={{ color: muted }}>{s}</span>)}
          {variants.map((v) => (
            <Fragment key={v ?? 'base'}>
              <span className="font-mono text-code" style={{ color: muted }}>{v ?? x.c.name}</span>
              {m.states.map((s) => (
                <span key={s} data-cell={`${v ?? ''}@${s}`} className="flex flex-col items-center">
                  <Fitted k={k} w={w} h={high + 16}>{at(v, s, hero)}</Fitted>
                  <span className="h-4 font-mono text-micro" style={{ color: muted }}>{plain(v, s) ? 'same as default' : ''}</span>
                </span>
              ))}
            </Fragment>
          ))}
        </div>
      </div>
      {key.length > 0 && <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 font-mono text-code" style={{ color: muted }}>
        {key.map((u) => <span key={u.key} className="flex items-center gap-2"><i aria-hidden className="size-2.5 rounded-full" style={{ background: resolveCss(set, u.ref)?.css, boxShadow: '0 0 0 1px color-mix(in oklch, currentColor 40%, transparent)' }} /><span style={{ color: paintOf(design, set).ink.css }}>{u.part === 'root' ? 'track' : u.part}</span>{u.ref}</span>)}
      </div>}
    </>
  );
}

/** What one case of a component shows, drawn in the app's own colours for one theme. */
function CaseBody({ part, x, set, design, head, trees, theme }: { part: Part; x: Comp; set: TokenSet; design: Design; head: Snap; trees: Record<string, Tree>; theme: Theme }) {
  const m = componentMatrix(x.c, set);
  const variants = m.variants.length ? m.variants : [undefined];
  const { box, k } = useFit(300, 200, 1);
  // the case is drawn in the app's own colours and type, not the desk's
  const { body, small, ...role } = paintOf(design, set);
  const paper = role.paper.css, ink = role.ink.css, muted = role.muted.css;
  const head1 = (t: string, s: string) => <div className="mb-5 flex items-baseline gap-3"><span style={{ color: ink, font: body, fontWeight: 600 }}>{t}</span><span style={{ color: muted, font: small }}>{s}</span></div>;
  const frame = (children: ReactNode) => <div className="flex size-full flex-col justify-center px-10 py-8" style={{ background: paper, color: ink }}>{children}</div>;
  if (part === 'matrix') return frame(<Matrix x={x} set={set} design={design} title={head1} muted={muted} />);
  if (part === 'edges') {
    const odd = m.states.filter((s) => /invalid|error|loading|disabled/.test(s));
    const words = x.c.anatomy.some((a) => /^(label|title|name|text|option)\??$/.test(a)) && x.c.name !== 'input';
    const long = !words ? undefined : x.label && x.screens.length ? `${x.label} for everyone in the group this month` : 'A longer label, to see where it wraps or gets cut';
    const cell = (state: string, text?: string) => <Fitted k={k} w={320} h={210}><Specimen c={x.c} set={set} design={design} variant={/ring|bar/.test(shapeOf(x.c)) ? leadOf(variants) : variants[0]} state={state} label={x.label} room={280} {...(text ? { text, wide: true } : {})} /></Fitted>;
    return frame(<>
      {head1('Errors and edge cases', 'What it does when things go wrong, or get long.')}
      <div ref={box} className="grid grid-cols-3 gap-4">
        {odd.map((s) => (
          <div key={s} className="flex flex-col gap-3 rounded-2xl border p-5" style={{ borderColor: `color-mix(in oklch, ${ink} 12%, transparent)` }}>
            {cell(s)}
            <span className="font-mono text-code" style={{ color: muted }}>{s}</span>
          </div>
        ))}
        {long && (
          <div className="flex flex-col gap-3 rounded-2xl border p-5" style={{ borderColor: `color-mix(in oklch, ${ink} 12%, transparent)` }}>
            {cell('default', long)}
            <span className="font-mono text-code" style={{ color: muted }}>a long label wraps</span>
          </div>
        )}
        {!odd.length && !long && <span style={{ color: muted }}>The contract lists no error or loading state.</span>}
      </div>
    </>);
  }
  if (part === 'uses') {
    return frame(<>
      {head1('Where it is used', x.screens.length ? `On ${x.screens.length} ${x.screens.length === 1 ? 'screen' : 'screens'}, outlined where it sits.` : 'No screen uses it yet.')}
      <div className="flex items-start gap-6">
        {x.screens.slice(0, 5).map((id) => <UseShot key={id} id={id} name={x.c.name} head={head} theme={theme} trees={trees} muted={muted} />)}
      </div>
    </>);
  }
  const uses = m.uses(variants[0], m.states.includes('default') ? 'default' : m.states[0]!);
  return frame(<>
    {head1('Rules and tokens', `${x.c.rules?.length ?? 0} rules, ${uses.length} tokens`)}
    <div className="grid grid-cols-2 gap-10">
      <div className="flex flex-col gap-3" style={{ font: body }}>
        {(x.c.rules ?? []).map((r) => <span key={r} className="flex gap-2.5"><span aria-hidden className="mt-2.5 size-1 shrink-0 rounded-full" style={{ background: muted }} />{r.endsWith('.') ? r : `${r}.`}</span>)}
        {x.c.a11y?.focusRing && <span className="flex gap-2.5"><span aria-hidden className="mt-2.5 size-1 shrink-0 rounded-full" style={{ background: muted }} />Focus ring uses {x.c.a11y.focusRing.slice(1, -1)}.</span>}
      </div>
      <div className="grid grid-cols-[90px_1fr] content-start gap-x-3 gap-y-2.5 font-mono text-code">
        {uses.map((u) => <Fragment key={u.key}><span style={{ color: muted }}>{PROP[u.prop] ?? u.prop}</span><span>{u.ref}{/^(\d|-)/.test(u.text) ? `, ${u.text}` : ''}</span></Fragment>)}
      </div>
    </div>
  </>);
}

function UseShot({ id, name, head, theme, trees, muted }: { id: string; name: string; head: Snap; theme: Theme; trees: Record<string, Tree>; muted: string }) {
  const { html } = useScreenHtml(head, id, { theme });
  const paths = useMemo(() => (trees[id]?.nodes ?? []).filter((n) => n.kind === name).map((n) => n.path), [trees, id, name]);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const onBoxes = useCallback((b: Record<string, Box>) => setBoxes(b), []);
  const s = 0.42;
  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-hidden rounded-xl shadow-float">
        <Live html={html} title={`${id}, where ${name} sits`} scale={s} screen={id} paths={paths} onBoxes={onBoxes} />
        {paths.map((pt) => { const b = boxes[pt]; return b ? <span key={pt} aria-hidden className="absolute rounded-md border-2 border-desk-signal" style={{ left: b.x * s - 3, top: b.y * s - 3, width: b.w * s + 6, height: b.h * s + 6 }} /> : null; })}
      </div>
      <span className="font-mono text-code" style={{ color: muted }}>{id}</span>
    </div>
  );
}

function Focus(p: Shared & { cur: Comp }) {
  const { cur, comps, sets, design, files, head, trees, camera, view, tool, setTool, listOpen, setListOpen, phone, top, onFocus, mode, onMode } = p;
  const [sel, setSel] = useState<{ c: Part; theme: Theme }>({ c: 'matrix', theme: 'light' });
  const [panel, setPanel] = useState(true);
  const GAP_X = 120, GAP_Y = 200;
  const rowY = (i: number) => i * (CH + GAP_Y);
  const fitRow = useCallback((i: number, smooth = true) => camera.fit({ x: 0, y: i * (CH + GAP_Y), w: CW, h: CH }, phone ? { l: 20, r: 20, t: 150, b: 330 } : { l: listOpen ? 300 : 60, r: panel && mode !== 'off' ? 400 : 60, t: 150, b: 40 }, 0.63, smooth), [camera, phone, listOpen, panel, mode]);
  const did = useRef(false);
  useEffect(() => { if (!did.current) { did.current = true; fitRow(0, false); } }, [fitRow]);
  const pick = (c: Part) => { setSel((s) => ({ ...s, c })); fitRow(CASES.findIndex((x) => x.id === c)); };
  const at = comps.findIndex((x) => x === cur);
  const step = (d: number) => { const n = comps[(at + d + comps.length) % comps.length]; if (n) onFocus(n.c.name); };
  const k = camera.cam.k;
  const caseNow = CASES.find((c) => c.id === sel.c)!;

  const bar = (
    <div className={`flex flex-wrap items-center gap-1.5 p-1.5 ${card.replace('rounded-row', 'rounded-xl')}`}>
      <button type="button" onClick={() => onFocus(undefined)} className="flex h-9 items-center gap-1.5 rounded-tab bg-desk-raise px-2.5 font-medium"><Chev d="M15 6l-6 6 6 6" />{phone ? 'All' : 'All components'}</button>
      <button type="button" aria-label="Previous component" onClick={() => step(-1)} className="flex size-9 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink"><Chev d="M15 6l-6 6 6 6" /></button>
      <label className="relative flex h-9 items-center gap-1.5 rounded-tab px-2 font-semibold hover:bg-desk-raise">
        {cur.c.name}<Chev d="M6 9l6 6 6-6" />
        <select aria-label="Component" value={cur.c.name} onChange={(e) => onFocus(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0">{comps.map((x) => <option key={x.c.name} value={x.c.name}>{x.c.name}</option>)}</select>
      </label>
      <button type="button" aria-label="Next component" onClick={() => step(1)} className="flex size-9 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink"><Chev d="M9 6l6 6-6 6" /></button>
      {!phone && <span className="px-1.5 text-desk-muted">{CASES.length} cases, light and dark</span>}
      <button type="button" onClick={p.onApprove} disabled={!p.can} aria-label="Approve" title="Approve (a)" className="flex h-9 items-center gap-1.5 rounded-tab border border-desk-rule px-2.5 font-medium text-desk-ok disabled:opacity-45">
        <Chev d="M5 12l5 5 9-11" />{!phone && (p.queuedNames.has(cur.c.name) ? 'Approved' : 'Approve')}
      </button>
      <button type="button" onClick={p.onAsk} disabled={!p.can} aria-label="Ask for changes" title="Ask for changes (r)" className="flex h-9 items-center gap-1.5 rounded-tab border border-desk-rule px-2.5 font-medium text-desk-signal-text disabled:opacity-45">
        <Chev d="M4 20h4l11-11-4-4L4 16z" />{!phone && 'Ask for changes'}
      </button>
    </div>
  );

  const body = (
    <>
      <Seg label="Beside the component" size="lg" items={phone ? MODES.filter((m) => m.id !== 'off') : MODES} value={mode} onChange={onMode} className="mx-4 mb-3" />
      {mode === 'words' && (
        <section aria-label="In plain words" className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto border-t border-desk-rule px-4 pt-3.5 pb-4">
          <div className="flex flex-col gap-1"><span className="text-caption text-desk-muted">Used for</span><span>{cur.c.description}</span></div>
          <div className="flex flex-col gap-1"><span className="text-caption text-desk-muted">This case</span><span>{caseNow.when}</span></div>
          {!!cur.c.rules?.length && <div className="flex flex-col gap-1"><span className="text-caption text-desk-muted">Rules</span><span>{cur.c.rules.map((r) => (r.endsWith('.') ? r : `${r}.`)).join(' ')}</span></div>}
          <div className="flex flex-col gap-1.5"><span className="text-caption text-desk-muted">{cur.screens.length ? `Used on ${cur.screens.length} ${cur.screens.length === 1 ? 'screen' : 'screens'}` : 'Not used on a screen yet'}</span>
            {cur.screens.length > 0 && <div className="flex flex-wrap gap-1.5">{cur.screens.map((id) => <button key={id} type="button" onClick={() => p.onScreen(id)} className={chip}>{id}</button>)}</div>}
            {cur.c.impl && <span className="text-caption text-desk-muted">Built as <span className="font-mono">{cur.c.impl}</span></span>}
          </div>
          <span className="mt-auto border-t border-desk-rule pt-3 text-caption text-desk-muted">{phone ? 'Swipe sideways for light and dark, up or down for the other cases.' : 'Pick any case on the canvas. All components, at the top left, goes back.'}</span>
        </section>
      )}
      {mode === 'file' && <ContractFile path={cur.path} text={files[cur.path] ?? ''} uses={componentMatrix(cur.c, setOf(sets, sel.theme)).uses(undefined, 'default')} />}
    </>
  );

  return (
    <>
      <Board camera={camera} view={view} tool={tool} label={`${cur.c.name}, its cases`} gutter={!phone}>
        {CASES.map((c, i) => (['light', 'dark'] as const).map((theme) => {
          const set = setOf(sets, theme);
          return (
            <CompCard key={`${c.id}-${theme}`} at={{ x: theme === 'light' ? 0 : CW + GAP_X, y: rowY(i) }} k={k} delay={i} tool={tool} label={theme === 'light' ? c.name : ''} sub={theme} bg={paintOf(design, set).paper.css}
              on={sel.c === c.id && sel.theme === theme} onOpen={() => { setSel({ c: c.id, theme }); if (sel.c !== c.id) fitRow(i); }}>
              <CaseBody part={c.id} x={cur} set={set} design={design} head={head} trees={trees} theme={theme} />
            </CompCard>
          );
        }))}
      </Board>
      <Chrome top={top} phone={phone}>{bar}</Chrome>
      {!phone && (
        <div className="absolute top-31 bottom-24 left-12 z-20 flex flex-col">
          <SideList title="Cases" open={listOpen} onOpen={setListOpen} value={sel.c} onPick={(id) => pick(id)} items={CASES.map((c, i) => ({ id: c.id, name: c.name, sub: c.when, n: i + 1, tone: i === 0 ? 'signal' : 'muted' }))} />
        </div>
      )}
      {!phone && (
        <aside aria-label="About this case" className={`absolute top-31 right-4 z-20 flex max-h-[calc(100%-210px)] flex-col overflow-hidden ${panel ? 'w-[360px]' : 'w-auto'} ${card.replace('rounded-row', 'rounded-xl')}`}>
          <div className="flex h-12 shrink-0 items-center gap-2 pr-2 pl-4">
            {panel && <><span className="truncate font-semibold">{cur.c.name}, {caseNow.name.toLowerCase()}</span><span className="text-desk-muted capitalize">{sel.theme}</span></>}
            <button type="button" aria-expanded={panel} aria-label={panel ? 'Fold the panel' : 'Show the panel'} onClick={() => setPanel(!panel)} className="ml-auto flex size-8 items-center justify-center rounded-tab text-desk-muted hover:text-desk-ink"><Chev d={panel ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></button>
          </div>
          {panel && body}
        </aside>
      )}
      {phone && (
        <aside aria-label="About this case" className="absolute inset-x-0 bottom-0 z-20 flex h-[310px] flex-col rounded-t-2xl border-t border-desk-rule bg-desk-panel pt-2 shadow-float">
          <span aria-hidden className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-desk-rule" />
          <div className="mb-3 flex items-center gap-2 px-4"><span className="font-semibold">{cur.c.name}, {caseNow.name.toLowerCase()}</span><span className="text-desk-muted">{sel.theme}</span>
            <span aria-hidden className="ml-auto flex gap-1">{CASES.map((c) => <i key={c.id} className={`block h-1.5 rounded-full ${c.id === sel.c ? 'w-4.5 bg-desk-signal' : 'w-1.5 bg-desk-rule'}`} />)}</span>
          </div>
          {body}
        </aside>
      )}
      {!phone && (
        <div className="absolute right-4 bottom-4 z-20">
          <Tools tool={tool} onTool={setTool} k={k} onZoom={camera.zoomStep} onFit={() => fitRow(CASES.findIndex((c) => c.id === sel.c))} />
        </div>
      )}
    </>
  );
}

/** The contract as the agent wrote it, with the lines that style the default cell lit. */
function ContractFile({ path, text, uses }: { path: string; text: string; uses: Use[] }) {
  const keys = new Set(uses.map((u) => `"${u.key}"`));
  const lines = text.replace(/\n$/, '').split('\n');
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { box.current?.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest' }); }, [text, uses]);
  return (
    <section aria-label="The file" className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-desk-rule">
      <div className={`px-4 pt-3 pb-1 text-desk-muted ${mono}`}>{path}</div>
      <div ref={box} className="overflow-auto py-2">
        {lines.map((l, i) => {
          const on = [...keys].some((key) => l.trimStart().startsWith(key));
          return <div key={i} data-on={on || undefined} className={`flex h-5.5 min-w-max items-center ${on ? 'bg-desk-raise shadow-[inset_2px_0_0_var(--color-desk-signal)]' : ''}`}>
            <span className={`w-9 shrink-0 pr-2.5 text-right text-desk-muted ${mono}`}>{i + 1}</span>
            <span className={`whitespace-pre ${mono}`}>{l}</span>
          </div>;
        })}
      </div>
    </section>
  );
}

const Chev = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
