import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { core, type ScreenInfo } from '../lib/core';
import { colorsOf, edgesOf, layout } from '../lib/journey';
import { resolveCss, themeSets } from '../lib/model';
import type { Loaded } from '../lib/model';
import { commentsOf, type Part, shortDate, type Tree } from '../lib/twin';
import { card, mono, Pin, Sky, Status } from '../ui/Desk';
import { type Box, Live, useDesignFiles, useScreenHtml } from './Live';
import { useTwin } from './Twin';

type Snap = { files: Record<string, string>; css: string };

/** Every screen's node tree, for edges, x-ray and captions. */
export function useTrees(files: Record<string, string> | undefined, ids: string[]) {
  const [trees, setTrees] = useState<Record<string, Tree>>({});
  const want = ids.join(',');
  useEffect(() => {
    if (!files) return;
    let live = true;
    void Promise.all(want.split(',').filter(Boolean).map((id) => core<Tree>({ cmd: 'tree', files, id }).then((t) => [id, t] as const, () => undefined)))
      .then((r) => { if (live) setTrees(Object.fromEntries(r.filter((x): x is readonly [string, Tree] => !!x))); });
    return () => { live = false; };
  }, [files, want]);
  return trees;
}

/** brief.md goals by id: the one-line caption under each screen. */
const goalsOf = (files: Record<string, string>) => new Map([...(files['design/brief.md'] ?? '').matchAll(/^- (g\d+): (.+)$/gm)].map((m) => [m[1]!, m[2]!.trim()]));

const W = 1440;
const SLOTS = [{ x: 70, y: 250 }, { x: 290, y: 210 }];
const SMALL = { w: 125, h: 270 };
const TINY = { w: 94, h: 203 };
const BIG = { w: 172, h: 371 };
const FOCUS = { x: 540, y: 170 };
const AFTER = { x: 1110, y: 230 };
const LABEL = 26; // label line above a card

interface Props {
  loaded: Loaded;
  screens: ScreenInfo[];
  focus: string;
  queued: Set<string>;
  login?: string | undefined;
  onOpen: (id: string) => void;
  onAnswer: (q: string, pick: number) => void;
  answered: Record<string, number>;
  /** queue a comment as resolved, once the change answers it */
  onResolve: (id: string) => void;
  resolving: Set<string>;
}

/** Scale the 1440 board to the window. */
function useStage() {
  const [s, setS] = useState(1);
  useEffect(() => { const f = () => setS(Math.min(1, innerWidth / W)); f(); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return s;
}

export function Journey({ loaded, screens, focus, queued, login, onOpen, onAnswer, answered, onResolve, resolving }: Props) {
  // the app's screens in its own light theme, whatever the desk's theme, as on the canvas
  const theme = 'light';
  const head = useDesignFiles(loaded.head.files);
  const base = useDesignFiles(loaded.base?.files);
  const app = useMemo(() => screens.filter((s) => s.kind === 'screen' && !s.variant_of), [screens]);
  const trees = useTrees(head?.files, app.map((s) => s.id));
  const edges = useMemo(() => edgesOf(trees, app), [trees, app]);
  const lay = useMemo(() => (app.some((s) => s.id === focus) ? layout(app, edges, focus) : undefined), [app, edges, focus]);
  const info = (id: string) => app.find((s) => s.id === id)!;
  const goals = useMemo(() => goalsOf(loaded.head.files), [loaded.head.files]);
  const focusInfo = lay ? info(lay.focus) : undefined;
  const twin = useTwin(head, base, focus, focusInfo?.platforms ?? [], login);
  const part = twin?.twin.parts.find((p) => p.change) ?? twin?.twin.parts[0];
  const stage = useStage();
  const [boxes, setBoxes] = useState<Record<string, Record<string, Box>>>({});
  const [xray, setXray] = useState<string>();

  // where each card sits on the board
  const pos = useMemo(() => {
    const m = new Map<string, { x: number; y: number; w: number; h: number; label: 'above' | 'below' }>();
    if (!lay) return m;
    const slots = SLOTS.slice(SLOTS.length - lay.before.length);
    lay.before.forEach((id, i) => m.set(id, { ...slots[i]!, y: slots[i]!.y + LABEL, ...SMALL, label: 'above' }));
    m.set(lay.focus, { ...FOCUS, y: FOCUS.y + LABEL, ...BIG, label: 'above' });
    if (lay.after) m.set(lay.after, { ...AFTER, y: AFTER.y + LABEL, ...SMALL, label: 'above' });
    lay.branches.forEach((b, j) => { const s = m.get(b.from)!; m.set(b.to, { x: s.x + 10 + j * 130, y: 580, ...TINY, label: 'below' }); });
    return m;
  }, [lay]);

  // tokens worth x-raying: the two color roles painted on the most screens
  const contracts = useMemo(() => Object.fromEntries(loaded.design.contracts.flatMap((c) => (c.data ? [[c.name, c.data as { tokens?: Record<string, string> }]] : []))), [loaded.design]);
  const uses = useMemo(() => {
    const m = new Map<string, Map<string, string>>();
    for (const [id, t] of Object.entries(trees)) {
      if (!pos.has(id)) continue;
      for (const n of t.nodes) for (const c of colorsOf(n, contracts)) {
        if (!m.has(c)) m.set(c, new Map());
        if (!m.get(c)!.has(id)) m.get(c)!.set(id, n.path);
      }
    }
    return m;
  }, [trees, pos, contracts]);
  const chips = useMemo(() => [...uses.entries()].filter(([c]) => !/surface|border/.test(c)).sort((a, b) => b[1].size - a[1].size).slice(0, 2).map(([c]) => c), [uses]);
  const sets = useMemo(() => themeSets(loaded.design), [loaded.design]);
  const set = (sets.find((s) => s.theme === theme) ?? sets[0])?.set;

  const measure = useCallback((id: string) => (b: Record<string, Box>) => setBoxes((x) => ({ ...x, [id]: b })), []);
  const want = (id: string) => {
    const t = trees[id];
    const out = new Set<string>();
    for (const e of edges.filter((x) => x.from === id)) {
      const n = t?.nodes.find((x) => x.handlers.some((h) => (h.target ?? '').endsWith(e.to)));
      if (n) out.add(n.path);
    }
    for (const c of chips) { const p = uses.get(c)?.get(id); if (p) out.add(p); }
    if (id === focus && part) out.add(part.path);
    return [...out];
  };
  const at = (id: string, path: string | undefined) => {
    const p = pos.get(id);
    const b = path ? boxes[id]?.[path] : undefined;
    if (!p) return undefined;
    const s = p.w / 390;
    return b ? { x: p.x + (b.x + b.w / 2) * s, y: p.y + (b.y + b.h / 2) * s, b, s } : undefined;
  };
  const edgeY = (from: string, to: string) => {
    const t = trees[from];
    const n = t?.nodes.find((x) => x.handlers.some((h) => (h.target ?? '').endsWith(to)));
    return at(from, n?.path)?.y;
  };
  const chipRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const xrayCount = xray ? uses.get(xray)?.size ?? 0 : 0;
  const comment = part && commentsOf(loaded.head.files).find((c) => c.on === `${focus}${part.ref.startsWith('#') ? part.ref : `#${part.ref}`}` && c.status !== 'resolved');
  const question = useMemo(() => openQuestion(loaded.head.files), [loaded.head.files]);
  const resolveBtn = comment && (resolving.has(comment.id)
    ? <span className="text-desk-muted">Resolved when you submit</span>
    : <button type="button" onClick={() => onResolve(comment.id)} className="text-desk-muted underline-offset-2 hover:text-desk-ink hover:underline">Resolve comment</button>);

  if (!lay) return <div className="p-6 pt-24 text-desk-muted">No screens yet.</div>;
  const fp = pos.get(lay.focus)!;
  const tag = (id: string) => (queued.has(id) ? 'Queued' : info(id).states.length > 1 ? `${info(id).states.length} states` : '');

  return (
    <div className="relative h-[900px] min-h-dvh overflow-hidden" style={{ height: 900 * stage }}>
      <div className="absolute top-0 left-1/2 h-[900px] w-[1440px] origin-top" style={{ transform: `translateX(-50%) scale(${stage})` }}>
        <Sky />
        <svg aria-hidden width={W} height="900" viewBox="0 0 1440 900" fill="none" className="absolute inset-0">
          {lay.before.map((id, i) => {
            const to = lay.before[i + 1] ?? lay.focus;
            const a = pos.get(id)!;
            const b = pos.get(to)!;
            const y0 = edgeY(id, to) ?? a.y + a.h / 2;
            const y1 = to === lay.focus ? y0 : Math.min(b.y + b.h - 20, Math.max(b.y + 20, y0 - 40));
            const x0 = a.x + a.w;
            const hot = to === lay.focus;
            return <g key={id}>
              <path className={`dh-edge ${hot ? 'stroke-desk-signal' : 'stroke-desk-wire'}`} strokeWidth={hot ? 2 : 1.5} d={`M${x0} ${y0} C ${x0 + 45} ${y0}, ${b.x - 45} ${y1}, ${b.x} ${y1}`} />
              {hot && <circle cx={b.x} cy={y1} r="4" className="fill-desk-signal" />}
            </g>;
          })}
          {lay.after && (() => { const a = pos.get(lay.after)!; return <path className="dh-edge stroke-desk-wire" strokeWidth="1.5" d={`M${fp.x + fp.w} ${fp.y + 34} C 800 80, 1050 80, ${a.x} ${a.y + 44}`} />; })()}
          {lay.branches.map((br, j) => {
            const s = pos.get(br.from)!;
            const t = pos.get(br.to)!;
            const x0 = s.x + 40 + j * 60;
            return <path key={br.to} className="dh-edge stroke-desk-wire" strokeWidth="1.5" d={`M${x0} ${s.y + s.h} C ${x0} ${s.y + s.h + 36}, ${t.x + t.w / 2} ${t.y - 40}, ${t.x + t.w / 2} ${t.y}`} />;
          })}
        </svg>

        {/* edge labels: what the person taps */}
        {lay.before.map((id, i) => {
          const to = lay.before[i + 1] ?? lay.focus;
          const e = edges.find((x) => x.from === id && x.to === to);
          const a = pos.get(id)!;
          const b = pos.get(to)!;
          const y = (edgeY(id, to) ?? a.y + a.h / 2) - (to === lay.focus ? 30 : 30);
          return e && <EdgeLabel key={id} text={e.label} hot={to === lay.focus} x={(a.x + a.w + b.x) / 2} y={y} />;
        })}
        {lay.after && (() => { const e = edges.find((x) => x.from === lay.focus && x.to === lay.after); return e && <EdgeLabel text={e.label} x={922} y={104} />; })()}
        {lay.branches.map((br) => { const e = edges.find((x) => x.from === br.from && x.to === br.to); const t = pos.get(br.to)!; return e && <EdgeLabel key={br.to} text={e.label} x={t.x + t.w / 2 - 40} y={530} />; })}

        {[...pos.entries()].map(([id, p], i) => {
          const s = info(id);
          const focusCard = id === lay.focus;
          const name = <span className="font-mono text-desk-ink">{id}</span>;
          const caption = goals.get(s.goal ?? '') ?? s.title;
          return (
            <div key={id} className="dh-rise absolute flex flex-col gap-2 transition-transform duration-(--motion-duration-base) hover:-translate-y-0.75" style={{ left: p.x, top: p.y - (p.label === 'above' ? LABEL : 0), animationDelay: `${0.05 * (i + 1)}s` }}>
              {p.label === 'above' && <div className="flex h-4.5 items-center gap-1.5 text-caption text-desk-muted">{name}{focusCard ? <Status status={s.status} /> : tag(id)}</div>}
              <button type="button" onClick={() => onOpen(id)} aria-label={`Open the ${id} screen`} title={caption}
                className={`relative block overflow-hidden text-left shadow-float ${focusCard ? 'rounded-xl ring-2 ring-desk-signal' : p.w === TINY.w ? 'rounded-lg' : 'rounded-row'}`} style={{ width: p.w, height: p.h }}>
                <Card snap={head} id={id} theme={theme} w={p.w} paths={want(id)} onBoxes={measure(id)} />
                {focusCard && part && boxes[id]?.[part.path] && (() => { const b = boxes[id]![part.path]!; const sc = p.w / 390; return <>
                  <span aria-hidden className="absolute rounded-sm border-[1.5px] border-desk-signal" style={{ left: b.x * sc, top: b.y * sc, width: b.w * sc, height: b.h * sc }} />
                  {part.change && <span className="absolute" style={{ left: (b.x + b.w) * sc - 8, top: b.y * sc - 11 }}><Pin n={1} /></span>}
                </>; })()}
              </button>
              {p.label === 'below' && <span className="text-caption text-desk-muted">{name}{tag(id) ? ` ${tag(id)}` : ''}</span>}
              {caption && <span className="max-w-full truncate text-caption text-desk-muted" style={{ width: p.w }}>{caption}</span>}
            </div>
          );
        })}

        {part && (
          <div className="dh-rise absolute flex w-[300px] flex-col gap-2.5" style={{ left: 740, top: 194, animationDelay: '.3s' }}>
            <div className={`flex flex-col gap-2.5 p-3.5 ${card}`}>
              <div className="flex items-center gap-2">{part.change && <Pin n={1} />}<span className="font-medium">{focus}{part.ref.startsWith('#') ? part.ref : `#${part.ref}`}</span>
                {comment && <span className="ml-auto text-caption text-desk-muted">{comment.by === login ? 'You' : comment.by}, {shortDate(comment.at)}</span>}</div>
              {comment ? <p className="m-0 leading-(--text-body-sm--line-height)">{comment.text.split(/(?<=\.)\s/).filter((x) => !/^like /i.test(x)).join(' ').replace(/, like "[^"]+",/, '')}</p> : <p className="m-0 leading-(--text-body-sm--line-height) text-desk-muted">{part.words}</p>}
              {part.change && <div className="flex flex-col gap-1 border-t border-desk-rule pt-2.5"><span className="flex text-caption text-desk-muted">Agent, in this pull request{comment && <span className="ml-auto">{resolveBtn}</span>}</span><span className="leading-(--text-body-sm--line-height)">{part.change}.</span></div>}
              {comment && !part.change && <span className="text-caption">{resolveBtn}</span>}
            </div>
            <Inspect part={part} tree={trees[focus]} onOpen={() => onOpen(focus)} />
          </div>
        )}

        {question && (
          <div className={`dh-rise absolute flex w-[300px] flex-col gap-2.5 p-3.5 ${card}`} style={{ left: 1110, top: 580, animationDelay: '.4s' }}>
            <span className="text-caption text-desk-muted">The agent asks, about {question.topic}</span>
            <span className="font-medium leading-(--text-body-sm--line-height)">{question.text}</span>
            <div className="flex flex-col gap-1.5">
              {question.options.map((o, i) => {
                const picked = answered[question.id] === i;
                return <button key={o} type="button" aria-pressed={picked} onClick={() => onAnswer(question.id, i)}
                  className={`flex justify-between gap-2 rounded-tab border px-2.5 py-2 text-left ${picked || (answered[question.id] === undefined && i === question.recommended) ? 'border-desk-signal' : 'border-desk-rule'} ${picked ? 'bg-desk-raise' : ''}`}>
                  {o}{i === question.recommended && <span className="shrink-0 text-caption text-desk-signal-text">{picked ? 'Queued' : 'Suggested'}</span>}{picked && i !== question.recommended && <span className="text-caption text-desk-muted">Queued</span>}
                </button>;
              })}
            </div>
          </div>
        )}

        {lay.rest.length > 0 && (
          <div className="absolute right-4 top-16 flex items-center gap-1.5 text-caption text-desk-muted">
            Also{lay.rest.map((id) => <button key={id} type="button" onClick={() => onOpen(id)} className="rounded-tab px-1.5 py-0.5 font-mono text-desk-ink hover:bg-desk-raise">{id}</button>)}
          </div>
        )}

        {chips.length > 0 && set && (
          <div className="absolute flex items-center gap-1.5 rounded-row border border-desk-rule bg-desk-panel p-1.5" style={{ left: 16, top: 836 }}>
            <span className="px-1.5 text-caption text-desk-muted">X-ray</span>
            {chips.map((c) => (
              <button key={c} ref={(el) => { chipRefs.current[c] = el; }} type="button" onMouseEnter={() => setXray(c)} onMouseLeave={() => setXray(undefined)} onFocus={() => setXray(c)} onBlur={() => setXray(undefined)} onClick={() => setXray(c)}
                className={`flex items-center gap-1.5 rounded-tab border bg-desk-raise px-2.5 py-1.5 ${mono} ${xray === c ? 'border-desk-signal' : 'border-desk-rule'}`}>
                <span aria-hidden className="size-2.5 rounded-sm" style={{ background: resolveCss(set, `color.${c}`)?.css }} />{c}
              </button>
            ))}
            <span className="px-1.5 text-caption whitespace-nowrap text-desk-muted">{xray ? `On ${xrayCount} ${xrayCount === 1 ? 'screen' : 'screens'}` : 'Hover a token'}</span>
          </div>
        )}
        {xray && (
          <svg aria-hidden width={W} height="900" viewBox="0 0 1440 900" fill="none" className="pointer-events-none absolute inset-0">
            {[...(uses.get(xray) ?? [])].map(([id, path]) => {
              const el = chipRefs.current[xray];
              const t = at(id, path);
              if (!el || !t) return null;
              const x0 = 16 + el.offsetLeft + el.offsetWidth / 2;
              return <g key={id}>
                <path className="dh-ray stroke-desk-signal" strokeWidth="1.2" d={`M${x0} 836 C ${x0} 700, ${t.x} ${t.y + 120}, ${t.x} ${t.y}`} />
                <circle className="dh-pop fill-desk-bg stroke-desk-signal" strokeWidth="1.5" cx={t.x} cy={t.y} r="6" />
              </g>;
            })}
          </svg>
        )}
      </div>
    </div>
  );
}

function Card({ snap, id, theme, w, paths, onBoxes }: { snap: Snap | undefined; id: string; theme: 'light' | 'dark'; w: number; paths: string[]; onBoxes: (b: Record<string, Box>) => void }) {
  const { html } = useScreenHtml(snap, id, { theme });
  return <Live html={html} title={id} scale={w / 390} screen={id} paths={paths} onBoxes={onBoxes} />;
}

function EdgeLabel({ text, x, y, hot = false }: { text: string; x: number; y: number; hot?: boolean }) {
  return <span className={`absolute -translate-x-1/2 rounded-full border bg-desk-panel px-2 py-0.75 text-caption whitespace-nowrap ${hot ? 'border-desk-signal text-desk-ink' : 'border-desk-rule text-desk-muted'}`} style={{ left: x, top: y }}>{text}</span>;
}

/** The tokens a part is built from, by what they do. */
function Inspect({ part, tree, onOpen }: { part: Part; tree?: Tree | undefined; onOpen: () => void }) {
  const rows: [string, string][] = [];
  const sub = tree?.nodes.filter((n) => n.path === part.path || n.path.startsWith(`${part.path}/`)) ?? [];
  for (const n of sub) {
    const type = n.args.find((a) => a.startsWith('type.'));
    if (type) rows.push([/heading|display/.test(type) ? 'Figure' : /body\.sm|label/.test(type) ? 'Label' : 'Text', type]);
  }
  const color = [...new Set(sub.flatMap((n) => n.args.filter((a) => a.startsWith('color.'))))].at(-1);
  if (color) rows.push(['Colour', color]);
  const pad = sub[0]?.args.find((a) => a.startsWith('pad='))?.slice(4);
  if (pad) rows.push(['Padding', pad]);
  return (
    <div className={`flex flex-col gap-2 p-3.5 ${card}`}>
      <span className="text-caption text-desk-muted">Inspect {part.ref}</span>
      {rows.length > 0 && <div className="grid grid-cols-[74px_1fr] gap-y-1.5 text-caption">{rows.map(([k, v], i) => <><span key={`k${i}`} className="text-desk-muted">{k}</span><span key={`v${i}`} className={mono}>{v}</span></>)}</div>}
      <button type="button" onClick={onOpen} className="self-start pt-1 font-medium text-desk-signal-text">Open states and widths</button>
    </div>
  );
}

export interface Question { id: string; topic: string; text: string; options: string[]; recommended: number }
/** The first open design/questions/*.md: what the agent waits on. */
function openQuestion(files: Record<string, string>): Question | undefined {
  for (const [p, t] of Object.entries(files).sort()) {
    if (!/^design\/questions\/[^/]+\.md$/.test(p) || !/^status:[ \t]*open[ \t]*$/m.test(t)) continue;
    const body = t.replace(/^---[\s\S]*?---\n/, '').trim().split('\n');
    return {
      id: p.split('/').pop()!.replace(/\.md$/, ''),
      topic: /^topic: (.+)$/m.exec(t)?.[1]?.trim() ?? 'the design',
      text: body[0] ?? '',
      options: body.filter((l) => l.startsWith('- ')).map((l) => l.slice(2)),
      recommended: Number(/^recommended: (\d+)$/m.exec(t)?.[1] ?? -1),
    };
  }
  return undefined;
}
