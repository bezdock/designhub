import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScreenInfo } from '../lib/core';
import { commentsOf, type FileRow, lineDiff, type Part, shortDate, twinOf } from '../lib/twin';
import { usePageDark } from '../lib/theme';
import { card, Key, mono, Seg, Status, ThemeToggle } from '../ui/Desk';
import { type Box, Live, Proto, useScreenHtml, useTree } from './Live';

export type TwinMode = 'words' | 'file' | 'off';
export const MODES: { id: TwinMode; label: string }[] = [{ id: 'words', label: 'Plain words' }, { id: 'file', label: 'File' }, { id: 'off', label: 'Screen only' }];
const WIDTHS = [390, 768, 1280] as const;
type Snap = { files: Record<string, string>; css: string };

/** Fixture data a screen renders with, for one state. */
export function screenData(files: Record<string, string>, id: string, state = 'default'): Record<string, unknown> {
  const src = files[`design/screens/${id}.screen`] ?? '';
  const path = /^\s+data (\S+)/m.exec(src)?.[1];
  try { return (JSON.parse(files[`design/${path}`] ?? '{}') as Record<string, Record<string, unknown>>)[state] ?? {}; } catch { return {}; }
}

/** Everything Twin shows for one screen: parts, file rows, which rows each part owns. */
export function useTwin(head: Snap | undefined, base: Snap | undefined, id: string, platforms: string[], login?: string) {
  const tree = useTree(head?.files, id);
  const baseTree = useTree(base?.files, id);
  const path = `design/screens/${id}.screen`;
  return useMemo(() => {
    if (!head || !tree) return undefined;
    const twin = twinOf({ tree, ...(baseTree ? { base: baseTree } : {}), screen: id, platforms, data: screenData(head.files, id), ...(base ? { baseData: screenData(base.files, id) } : {}), comments: commentsOf(head.files), ...(login ? { login } : {}) });
    const rows = lineDiff(base?.files[path], head.files[path] ?? '');
    const owner = (l?: number) => (l === undefined ? undefined : twin.parts.find((p) => p.lines.includes(l))?.path);
    return { twin, rows: rows.map((r) => ({ ...r, part: r.kind === 'del' ? owner(rows[rows.indexOf(r) + 1]?.line) : owner(r.line) })), path };
  }, [head, base, tree, baseTree, id, platforms, login, path]);
}

/** Scale a fixed 1440 composition down to the window, as the canvas board does. */
function useStage(w = 1440) {
  const [s, setS] = useState(1);
  useEffect(() => {
    const f = () => setS(Math.min(1, innerWidth / w));
    f();
    addEventListener('resize', f);
    return () => removeEventListener('resize', f);
  }, [w]);
  return s;
}

const ROW = 22;
const PANEL = { x: 70, y: 96, w: 610, h: 640, head: 44 };

interface Props {
  info: ScreenInfo;
  head: Snap; base?: Snap | undefined;
  login?: string | undefined;
  mode: TwinMode; onMode: (m: TwinMode) => void;
  onBack: () => void;
  /** the review half of the dock: Ask for changes, Approve, queue, Submit */
  review: ReactNode;
  /** "src/screens/Ledger.tsx matches", when the repo's code was checked */
  code?: { path: string; ok: boolean } | undefined;
  /** queue a review comment on one part: `<screen>#<path>` */
  onComment: (on: string, note: string) => void;
  /** other versions of this screen, for the agent's variants */
  versions?: { ids: string[]; onOpen: (id: string) => void } | undefined;
}

/** Twin, desktop: the screen beside what it says, each part tied to its spot on the render. */
export function TwinBoard({ info, head, base, login, mode, onMode, onBack, review, code, onComment, versions }: Props) {
  const dark = usePageDark();
  const [state, setState] = useState('default');
  const [version, setVersion] = useState<'main' | 'proposed'>('proposed');
  const [width, setWidth] = useState<(typeof WIDTHS)[number]>(390);
  const snap = version === 'main' && base ? base : head;
  const data = useTwin(snap, version === 'main' ? undefined : base, info.id, info.platforms, login);
  const { html } = useScreenHtml(snap, info.id, { state, theme: dark ? 'dark' : 'light' });
  // Screen only plays the screen: taps, keys and sheets work
  const { html: proto } = useScreenHtml(mode === 'off' ? snap : undefined, info.id, { state, theme: dark ? 'dark' : 'light', proto: true });
  const [draft, setDraft] = useState<string>();
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const parts = data?.twin.parts ?? [];
  const first = parts.find((p) => p.change) ?? parts[0];
  const [sel, setSel] = useState<string>();
  const cur = parts.find((p) => p.path === sel) ?? first;
  const stage = useStage();
  const paths = useMemo(() => parts.map((p) => p.path), [parts]);
  const onBoxes = useCallback((b: Record<string, Box>) => setBoxes(b), []);

  // where the render sits: beside the panel, or alone in the middle when the panel hides
  const scale = Math.min(641 / 844, 360 / width);
  const rx = mode === 'off' ? 572 : 920;
  const ry = 130;
  const changed = data?.twin.changed ?? 0;
  const cards = useRef<Record<string, HTMLDivElement | null>>({});
  const [cardY, setCardY] = useState<Record<string, number>>({});
  useEffect(() => {
    const out: Record<string, number> = {};
    for (const p of parts) { const el = cards.current[p.path]; if (el) out[p.path] = PANEL.y + 56 + el.offsetTop + el.offsetHeight / 2; }
    setCardY(out);
  }, [parts, mode, draft]);
  const rowY = (p: Part) => {
    const i = data?.rows.findIndex((r) => r.part === p.path) ?? -1;
    return PANEL.y + PANEL.head + 10 + Math.max(0, i) * ROW + ROW / 2;
  };

  return (
    <div className="relative min-h-dvh overflow-hidden bg-desk-bg text-body-sm text-desk-ink">
      <header className="relative z-10 flex flex-wrap items-center gap-2.5 p-4">
        <button type="button" onClick={onBack} className={`flex items-center gap-2 px-3 py-2 ${card} shadow-none`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>All screens
        </button>
        <div className={`flex items-center gap-2.5 px-3.5 py-2 ${card} shadow-none`}>
          <span className="font-mono font-medium">{info.id}</span><Status status={info.status} />
          {versions && versions.ids.length > 1 && <Seg label="Versions" items={versions.ids.map((id, i) => ({ id, label: `v${i + 1}` }))} value={info.id} onChange={versions.onOpen} className="-my-1.5" />}
          <span className="text-caption text-desk-muted">{info.states.length} {info.states.length === 1 ? 'state' : 'states'}{info.platforms.some((p) => p !== 'web') ? ', phone first' : ''}</span>
        </div>
        <span className="hidden text-desk-muted xl:inline">Twin: every screen beside what it says, tied part to part</span>
        <div className="flex-1" />
        <Seg label="Beside the screen" items={MODES} value={mode} onChange={onMode} />
        <ThemeToggle />
      </header>

      <div className="absolute top-0 left-1/2 h-[900px] w-[1440px] origin-top" style={{ transform: `translateX(-50%) scale(${stage})` }}>
        {mode !== 'off' && data && (
          <section aria-label={mode === 'words' ? 'In plain words' : 'The file'} className={`dh-rise absolute flex flex-col overflow-hidden rounded-xl ${card.replace('rounded-row', '')}`} style={{ left: PANEL.x, top: PANEL.y, width: PANEL.w, height: PANEL.h }}>
            <div className="flex h-11 shrink-0 items-center gap-2.5 border-b border-desk-rule px-3.5">
              {mode === 'words'
                ? <><span className="font-medium">{title(info.id)} screen, in plain words</span><span className="ml-auto text-caption text-desk-muted">{changed ? `${changed} ${changed === 1 ? 'change' : 'changes'} from the agent` : 'No changes in this pull request'}</span></>
                : <><span className={mono}>{data.path}</span><span className="ml-auto text-caption text-desk-muted">{lineCount(data.rows)}</span></>}
            </div>
            {mode === 'words' ? (
              <div className="relative flex min-h-0 flex-1 flex-col p-4 pb-1.5">
                <div className="flex flex-col gap-3">
                  {parts.map((p, i) => (
                    <div key={p.path} ref={(el) => { cards.current[p.path] = el; }} onMouseEnter={() => setSel(p.path)} onFocus={() => setSel(p.path)} tabIndex={0}
                      className="dh-rise flex cursor-pointer flex-col gap-1 rounded-lg px-3.5 py-3 outline-none data-on:bg-desk-raise data-on:shadow-[inset_0_0_0_1.5px_var(--color-desk-signal)]" style={{ animationDelay: `${0.05 * i}s` }}
                      data-on={cur?.path === p.path || undefined}>
                      <PartText p={p} />
                      {cur?.path === p.path && (draft === undefined
                        ? <button type="button" onClick={() => setDraft('')} className="mt-1 w-fit text-caption text-desk-muted underline-offset-2 hover:text-desk-ink hover:underline">Comment on this part</button>
                        : (
                          <form className="mt-1.5 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { onComment(`${info.id}${p.ref.startsWith('#') ? p.ref : `#${p.ref}`}`, draft.trim()); setDraft(undefined); } }}>
                            <input autoFocus aria-label={`Comment on ${p.title}`} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setDraft(undefined)}
                              className="min-w-0 flex-1 rounded-tab border border-desk-rule bg-desk-panel px-2.5 py-1.5 outline-none focus:border-desk-signal" placeholder="What should the agent change here?" />
                            <button type="submit" disabled={!draft.trim()} className="rounded-tab bg-desk-ink px-3 font-medium text-desk-bg disabled:opacity-50">Queue</button>
                          </form>
                        ))}
                    </div>
                  ))}
                </div>
                <div className="mx-3.5 mt-auto flex flex-col gap-1.5 border-t border-desk-rule pt-3 text-desk-muted">{data.twin.notes.map((n) => <span key={n}>{n}</span>)}</div>
              </div>
            ) : (
              <FileRows rows={data.rows} sel={cur?.path} onSel={setSel} />
            )}
          </section>
        )}

        {mode === 'off' && cur && changed > 0 && (
          <div className={`dh-rise absolute flex w-[300px] flex-col gap-2 p-3.5 ${card}`} style={{ left: 900, top: 236 }}>
            <span className="font-medium text-desk-signal-text">{changed} {changed === 1 ? 'change' : 'changes'}</span>
            {parts.filter((p) => p.change).map((p) => <span key={p.path}>{p.change}.</span>)}
          </div>
        )}

        <svg aria-hidden width="1440" height="900" viewBox="0 0 1440 900" fill="none" className="pointer-events-none absolute inset-0">
          {mode !== 'off' && parts.map((p, i) => {
            const b = boxes[p.path];
            if (!b) return null;
            const y0 = mode === 'words' ? cardY[p.path] : rowY(p);
            if (y0 === undefined) return null;
            const x1 = rx + b.x * scale;
            const y1 = ry + (b.y + b.h / 2) * scale;
            const on = p.path === cur?.path;
            return <path key={p.path} className={`dh-tie ${on ? 'stroke-desk-signal' : 'stroke-desk-wire'}`} strokeWidth={on ? 2 : 1} pathLength={1} style={{ animationDelay: `${0.2 + i * 0.12}s` }}
              d={`M${PANEL.x + PANEL.w} ${y0} C 800 ${y0}, 800 ${y1}, ${x1} ${y1}`} />;
          })}
        </svg>

        <div className="dh-rise absolute overflow-hidden rounded-phone shadow-float transition-[left] duration-(--motion-duration-slow) ease-(--motion-ease-out)" style={{ left: rx, top: ry, animationDelay: '.15s' }}>
          {mode === 'off'
            ? <Proto html={proto} title={`${info.id} prototype`} width={width} scale={scale} />
            : <Live html={html} title={`${info.id}, ${state}`} width={width} scale={scale} screen={info.id} paths={paths} onBoxes={onBoxes} />}
          {mode !== 'off' && parts.map((p) => {
            const b = boxes[p.path];
            const on = p.path === cur?.path;
            return b ? <span key={p.path} aria-hidden className="absolute box-border rounded-xs border-[1.5px] border-desk-signal transition-opacity duration-(--motion-duration-base)" style={{ left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale, opacity: on ? 1 : 0 }} /> : null;
          })}
        </div>

        {mode !== 'off' && cur && (
          <aside className="dh-rise absolute flex w-[180px] flex-col gap-2.5" style={{ left: 1240, top: 130, animationDelay: '.3s' }}>
            <span className={`font-medium ${mode === 'file' ? 'font-mono' : ''}`}>{mode === 'file' ? cur.ref : cur.title}</span>
            <span className="text-desk-muted">{cur.change ? `${changed === 1 ? 'The only change. ' : ''}${cur.change}.` : cur.words}</span>
            <span className="border-t border-desk-rule pt-2.5 text-caption text-desk-muted">{mode === 'file' ? 'Point at any line of the file and the part of the screen it draws lights up.' : 'Point at any part on the left and it lights up on the screen.'}</span>
            {code && <span className={`flex items-center gap-1.5 text-caption ${code.ok ? 'text-desk-ok' : 'text-desk-no'}`}><span aria-hidden className={`size-1.5 rounded-full ${code.ok ? 'bg-desk-ok' : 'bg-desk-no'}`} />{code.path} {code.ok ? 'matches' : 'differs'}</span>}
          </aside>
        )}
      </div>

      <div role="region" aria-label="Review" className={`fixed bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-desk-rule bg-desk-panel p-2 whitespace-nowrap shadow-float`}>
        {info.states.length > 1 && <Seg label="State" items={info.states.map((s) => ({ id: s, label: <span className="font-mono text-code">{s}</span> }))} value={state} onChange={setState} />}
        {base && <Seg label="Version" items={[{ id: 'main', label: 'Main' }, { id: 'proposed', label: 'Proposed' }]} value={version} onChange={setVersion} />}
        <Seg label="Width" items={WIDTHS.map((w) => ({ id: String(w), label: w }))} value={String(width)} onChange={(v) => setWidth(Number(v) as (typeof WIDTHS)[number])} />
        <span aria-hidden className="h-6 w-px bg-desk-rule" />
        {review}
      </div>
    </div>
  );
}

const title = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ');
function lineCount(rows: FileRow[]) {
  const n = rows.filter((r) => r.kind === 'add').length;
  return n ? `The agent changed ${n} ${n === 1 ? 'line' : 'lines'}` : 'No lines changed';
}

/** One part in plain words, with what changed and the comment it answers. */
export function PartText({ p }: { p: Part }) {
  return (
    <>
      <span className="font-semibold">{p.title}</span>
      <span className="text-desk-muted">{p.words}</span>
      {p.change && (
        <span className="mt-1.5 rounded-md bg-desk-signal/12 px-2.5 py-2">
          <span className="font-medium text-desk-signal-text">Changed.</span> {p.change}{p.asked ? `, as the ${shortDate(p.asked.at)} comment asked.` : '.'}
        </span>
      )}
    </>
  );
}

/** The .screen file, the changed line struck and the new one added. Pointing at a line lights up its part. */
export function FileRows({ rows, sel, onSel }: { rows: (FileRow & { part?: string | undefined })[]; sel?: string | undefined; onSel: (p: string) => void }) {
  return (
    <div className="overflow-x-auto py-2.5">
      {rows.map((r, i) => (
        <div key={i} onMouseEnter={() => r.part && onSel(r.part)} onClick={() => r.part && onSel(r.part)}
          className={`flex h-5.5 min-w-max items-center transition-colors duration-(--motion-duration-fast) ${r.part ? 'cursor-pointer' : ''} ${r.kind === 'add' ? 'bg-desk-ok/12' : r.kind === 'del' ? 'bg-desk-no/10' : r.part && r.part === sel ? 'bg-desk-raise' : ''}`}>
          <span className={`w-9 shrink-0 pr-2.5 text-right text-desk-muted ${mono}`}>{r.n ?? ''}</span>
          <span className={`w-3.5 shrink-0 ${mono} ${r.kind === 'del' ? 'text-desk-no' : 'text-desk-ok'}`}>{r.kind === 'del' ? '-' : r.kind === 'add' ? '+' : ''}</span>
          <span className={`whitespace-pre ${mono} ${r.kind === 'del' ? 'text-desk-muted line-through' : 'text-desk-ink'} ${r.kind === 'add' ? 'dh-typed' : ''}`}>{r.text}</span>
        </div>
      ))}
    </div>
  );
}

/** The review half of the dock, shared by every space. */
export function ReviewDock({ name, position, onAsk, onApprove, queued, onSubmit, busy, can }: {
  name?: string | undefined; position?: string | undefined; onAsk: () => void; onApprove: () => void; queued: number; onSubmit: () => void; busy: boolean; can: boolean;
}) {
  const btn = 'flex h-9 items-center gap-2 rounded-button border border-desk-rule px-3 disabled:opacity-40';
  return (
    <>
      {name && <span className="px-2 text-desk-muted"><span className="font-medium text-desk-ink">{name}</span>{position ? ` ${position}` : ''}</span>}
      <button type="button" onClick={onAsk} disabled={!can} className={`${btn} text-desk-no`} title="Ask for changes (r)">Ask for changes<Key k="r" /></button>
      <button type="button" onClick={onApprove} disabled={!can} className={`${btn} text-desk-ok`} title="Approve (a)">Approve<Key k="a" /></button>
      <span aria-hidden className="h-6 w-px bg-desk-rule" />
      <span className="px-1 text-desk-muted">{queued} queued</span>
      <button type="button" onClick={onSubmit} disabled={!queued || busy} className="flex h-9 items-center gap-2 rounded-button bg-desk-ink px-3.5 font-medium text-desk-bg disabled:opacity-60" title="Submit review (s)">
        {busy ? 'Submitting' : 'Submit review'}<span aria-hidden className="font-mono text-code opacity-60">s</span>
      </button>
    </>
  );
}
