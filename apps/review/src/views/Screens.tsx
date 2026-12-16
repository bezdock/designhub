import { type ReviewItem, tokensCss } from '@designhub/format/core';
import { useEffect, useMemo, useState } from 'react';
import { type CheckLine, core, designFiles, type ScreenInfo } from '../lib/core';
import type { Loaded } from '../lib/model';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { StatusChip } from '../ui/StatusChip';
import { repoKey } from '../lib/source';
import { Asked, CheckNote, ContrastCard, FilesCard, Group, Phones } from './Proposal';

type Comment = { id: string; on: string; status: string; text: string; by: string };
type Queued = { id: string; action: string; on?: string; note?: string };
export type NoteDecision = { action: 'comment'; on: string; note: string } | { action: 'resolve'; id: string };
type Notes = { queued: Queued[]; onNote: (d: NoteDecision) => void; onUnqueue: (id: string) => void };
/** The open screen lives in the address (/app/screens/<id>); picking a variant queues its approval. */
type Nav = { open?: string; onOpen: (id: string | undefined) => void; onPick: (name: string) => void; picked: string[] };

/** design/brief.md goals, "- g1: text", by id. */
const goals = (files: Record<string, string>) => new Map([...(files['design/brief.md'] ?? '').matchAll(/^- (g\d+): (.+)$/gm)].map((m) => [m[1]!, m[2]!.trim()]));

/** Check lines in plain words: one row per finding, with every line it appears on. Errors first. */
function Checks({ checks }: { checks: CheckLine[] }) {
  const rows = new Map<string, { text: string; warn: boolean; lines: number[] }>();
  for (const c of checks) {
    const pending = /^component (\S+) is still in review$/.exec(c.msg);
    const text = pending ? `Uses ${pending[1]}, a component that is still in review. Approve it first or in the same review.` : c.msg.charAt(0).toUpperCase() + c.msg.slice(1);
    const row = rows.get(text) ?? { text, warn: c.warn, lines: [] };
    if (c.line) row.lines.push(c.line);
    rows.set(text, row);
  }
  const list = [...rows.values()].sort((a, b) => Number(a.warn) - Number(b.warn));
  return (
    <section aria-label="Check details" className="grid gap-2">
      <h3 className="text-title-sm text-ink">Check details</h3>
      {list.length ? (
        <ul className="grid gap-2">
          {list.map((r) => (
            <li key={r.text} className="flex gap-2 text-body-sm">
              <Icon name={r.warn ? 'more' : 'x'} size={16} className={`mt-0.5 ${r.warn ? 'text-ink-faint' : 'text-status-deprecated'}`} />
              <span className={r.warn ? 'text-ink-muted' : 'text-ink'}>{r.text}{r.lines.length > 0 && <span className="text-ink-faint"> {r.lines.length === 1 ? 'Line' : 'Lines'} {r.lines.join(', ')}.</span>}</span>
            </li>
          ))}
        </ul>
      ) : <p className="flex items-center gap-2 text-body-sm text-ink-muted"><Icon name="check" size={16} className="text-status-approved" />Passes every check.</p>}
    </section>
  );
}

/** What changed against the base branch. Nothing when the screen is unchanged. */
function Changes({ lines }: { lines?: string[] }) {
  const real = lines?.filter((d) => d !== 'no changes') ?? [];
  if (!real.length) return null;
  return (
    <section aria-label="Changes" className="grid gap-2">
      <h3 className="text-title-sm text-ink">Changes in this pull request</h3>
      <ul className="grid gap-1 font-mono text-code">{real.map((d, i) => <li key={i} className={d.startsWith('+') ? 'text-status-approved' : d.startsWith('-') ? 'text-status-deprecated' : 'text-ink'}>{d}</li>)}</ul>
    </section>
  );
}

/** design/comments/*.md: front matter (on, status) and the first paragraph. */
function comments(files: Record<string, string>): Comment[] {
  return Object.entries(files)
    .filter(([p]) => /^design\/comments\/[^/]+\.md$/.test(p))
    .map(([p, src]) => ({
      id: p.slice('design/comments/'.length, -3),
      on: /^on:[ \t]*(.+)$/m.exec(src)?.[1]?.trim() ?? '',
      status: /^status:[ \t]*(\S+)/m.exec(src)?.[1] ?? 'open',
      by: /^by:[ \t]*(\S+)/m.exec(src)?.[1] ?? '',
      text: src.replace(/^---[\s\S]*?---\s*/, '').trim().split('\n\n')[0] ?? '',
    }));
}

/** Rendered by the core into a sandboxed frame; the prototype player is a same-origin file, so the CSP holds. */
function Frame({ html, title, scale = 1, width = 390, height = 844, still }: { html?: string; title: string; scale?: number; width?: number; height?: number; still?: boolean }) {
  return (
    <div className="overflow-hidden rounded-panel border border-line bg-canvas" style={{ width: width * scale, height: height * scale }}>
      {html ? (
        <iframe title={title} srcDoc={html} sandbox="allow-scripts" className={`origin-top-left border-0 ${still ? 'pointer-events-none' : ''}`} style={{ width, height, transform: `scale(${scale})` }} tabIndex={still ? -1 : undefined} />
      ) : (
        <div className="dh-shimmer size-full" aria-hidden />
      )}
    </div>
  );
}

const useRender = (req: Record<string, unknown> | undefined) => {
  const [html, setHtml] = useState<string>();
  const [err, setErr] = useState<string>();
  const key = JSON.stringify(req ?? null);
  useEffect(() => {
    if (!req) return;
    let live = true;
    setHtml(undefined);
    core<{ html: string }>(req).then((r) => live && setHtml(r.html), (e: Error) => live && setErr(e.message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { html, err };
};

/** Screens: every screen as a live render, and one screen as a clickable prototype with its checks, diff, comments and variants. */
export function Screens({ loaded: l, open, onOpen: setOpen, onPick, picked, ...team }: { loaded: Loaded } & Notes & Nav) {
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(l.design); } catch { return ''; } }, [l.design]);
  const [list, setList] = useState<ScreenInfo[]>();
  const [checks, setChecks] = useState<CheckLine[]>([]);
  const [err, setErr] = useState<string>();
  useEffect(() => {
    core<ScreenInfo[]>({ cmd: 'screens', files }).then(setList, (e: Error) => setErr(e.message));
    core<CheckLine[]>({ cmd: 'check', files }).then(setChecks, () => setChecks([]));
  }, [files]);
  const notes = useMemo(() => comments(l.head.files), [l.head.files]);
  if (err) return <p className="text-body text-reject">Could not load screens: {err}</p>;
  if (!list) return <p className="text-body text-ink-muted" role="status">Loading screens</p>;
  const screens = list.filter((s) => s.kind === 'screen');
  if (!screens.length) return <p className="rounded-panel border border-dashed border-line-strong px-4 py-10 text-center text-body text-ink-muted">No screens in design/ yet. Agents add them with designhub new screen.</p>;
  const cur = screens.find((s) => s.id === open);
  if (cur) {
    const group = cur.variant_of ?? cur.id;
    const options = screens.filter((v) => v.id === group || v.variant_of === group);
    return <ScreenDetail l={l} files={files} css={css} s={cur} options={options.length > 1 ? options : []} checks={checks.filter((c) => c.file === `design/screens/${cur.id}.screen`)} notes={notes.filter((n) => n.on.split('#')[0] === cur.id)} onBack={() => setOpen(undefined)} onOpen={setOpen} onPick={onPick} picked={picked} team={team} />;
  }
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-6 gap-y-8" aria-label="Screens">
      {screens.filter((s) => !s.variant_of).map((s) => {
        const errors = checks.filter((c) => c.file === `design/screens/${s.id}.screen` && !c.warn).length;
        const open = notes.filter((n) => n.status === 'open' && n.on.split('#')[0] === s.id).length;
        const vs = screens.filter((v) => v.variant_of === s.id).length;
        return (
          <li key={s.id} className="min-w-0">
            <button type="button" onClick={() => setOpen(s.id)} className="group grid w-full min-w-0 justify-items-start gap-2 text-left" aria-label={`Open screen ${s.id}`}>
              <Thumb files={files} css={css} id={s.id} platform={s.platforms[0] ?? 'web'} />
              <span className="flex w-full min-w-0 items-center justify-between gap-2">
                <span className="min-w-0 truncate text-body-sm font-medium text-ink group-hover:text-accent">{s.id}</span>
                <StatusChip status={s.status as never} />
              </span>
              <span className="flex flex-wrap gap-x-3 text-caption text-ink-muted">
                <span>{s.states.length} {s.states.length === 1 ? 'state' : 'states'}</span>
                <span>{s.platforms.join(', ')}</span>
                {vs > 0 && <span>{vs + 1} variants</span>}
                {open > 0 && <span className="text-ink">{open} {open === 1 ? 'comment' : 'comments'}</span>}
                {errors > 0 && <span className="text-reject">{errors} {errors === 1 ? 'error' : 'errors'}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Thumb({ files, css, id, platform, scale = 0.45 }: { files: Record<string, string>; css: string; id: string; platform: string; scale?: number }) {
  const { html } = useRender({ cmd: 'render', files, id, platform, theme: 'dark', tokens_css: css, frame: false, player: '/proto-player.js' });
  return <Frame html={html} title={`${id} preview`} scale={scale} still />;
}

function ScreenDetail({ l, files, css, s, options, checks, notes, onBack, onOpen, onPick, picked, team }: {
  l: Loaded; files: Record<string, string>; css: string; s: ScreenInfo; options: ScreenInfo[]; checks: CheckLine[]; notes: Comment[]; onBack: () => void; onOpen: (id: string) => void; onPick: (name: string) => void; picked: string[]; team: Notes;
}) {
  const goal = s.goal ? goals(files).get(s.goal) : undefined;
  const [state, setState] = useState(s.states[0] ?? 'default');
  const [platform, setPlatform] = useState(s.platforms[0] ?? 'web');
  const [proto, setProto] = useState(false);
  const [diff, setDiff] = useState<string[]>();
  const base = l.baseDesign ? designFiles(l.base!.files) : undefined;
  useEffect(() => {
    if (!base) return;
    core<{ lines: string[] }>({ cmd: 'diff', id: s.id, files, base }).then((r) => setDiff(r.lines), () => setDiff(undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, files]);
  const [view, setView] = useState<'both' | 'light' | 'dark'>('both');
  const { html, err } = useRender(proto ? { cmd: 'prototype', files, id: s.id, state, platform, theme: view === 'light' ? 'light' : 'dark', tokens_css: css, frame: true, player: '/proto-player.js' } : undefined);
  const errors = checks.filter((c) => !c.warn).length;
  const t = l.target;
  const seg = 'inline-flex gap-1 rounded-row border border-line bg-sunken p-1';
  const segBtn = (on: boolean) => `h-9 rounded-control px-3 text-body-sm font-semibold transition-colors duration-(--motion-duration-fast) ${on ? 'bg-raised text-ink shadow-sm shadow-edge' : 'text-ink-muted hover:text-ink'}`;
  const sel = 'h-9 rounded-control border border-line bg-panel px-2 text-body-sm text-ink';
  const pill = s.status === 'in_review' ? ['Waiting', 'text-ink-muted'] : s.status === 'approved' ? ['Approved', 'text-status-approved'] : [s.status, 'text-ink-muted'];
  const n = options.findIndex((o) => o.id === s.id) + 1;
  return (
    <div>
      <header className="sticky top-0 z-20 -mx-4 -mt-5 flex min-h-14 items-center gap-2.5 border-b border-line bg-canvas/92 px-4 backdrop-blur-md md:-mx-9 md:-mt-6 md:min-h-16 md:px-9">
        <button type="button" onClick={onBack} aria-label="Back to screens" className="inline-flex size-11 shrink-0 items-center justify-center rounded-row border border-line bg-panel/75 text-ink hover:bg-ink/6"><Icon name="back" size={18} /></button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-title text-ink">{s.title ?? s.id}</h2>
          <p className="truncate font-mono text-code text-ink-muted">{repoKey(t.repo)}{t.kind === 'pr' ? `#${t.number}` : ''} · {t.ref}</p>
        </div>
        <span className={`inline-flex h-6 shrink-0 items-center rounded-full border border-line px-2.25 text-caption font-[550] ${pill[1]}`}>{pill[0]}</span>
      </header>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_23.75rem] lg:items-start lg:gap-9">
        <div className="min-w-0">
          <div className="mt-4.5 flex flex-wrap items-center gap-2.5">
            {options.length > 0 && (
              <div role="group" aria-label="Versions" className={seg}>
                {options.map((v, i) => <button key={v.id} type="button" className={`${segBtn(v.id === s.id)} px-3.5`} aria-pressed={v.id === s.id} title={v.id} onClick={() => onOpen(v.id)}>v{i + 1}</button>)}
              </div>
            )}
            <div role="group" aria-label="Theme" className={`${seg} lg:hidden`}>
              {(['both', 'light', 'dark'] as const).map((x) => <button key={x} type="button" className={`${segBtn(view === x)} capitalize`} aria-pressed={view === x} onClick={() => setView(x)}>{x}</button>)}
            </div>
          </div>
          {proto
            ? <div className="dh-canvas mt-4 grid justify-items-center rounded-screen border border-line p-6">{err ? <p className="text-body-sm text-reject">{err}</p> : <Frame html={html} title={`${s.id} prototype`} scale={0.8} />}</div>
            : <Phones files={files} css={css} id={s.id} design={l.design} board themes={view === 'both' ? ['light', 'dark'] : [view]} />}
          {!proto && view === 'both' && <p className="mt-2.5 text-center text-caption text-ink-muted lg:hidden">Swipe to compare light and dark.</p>}
        </div>
        <aside aria-label="About this screen" className="min-w-0">
          <div className="mt-4.5"><Asked loaded={l} item={{ by: 'agent' }} avatar why={goal ? `Goal: ${goal}` : `${s.states.length} ${s.states.length === 1 ? 'state' : 'states'} on ${s.platforms.join(', ')}.`} /></div>
          <ContrastCard design={l.design} />
          {diff && diff.some((d) => d !== 'no changes') && (
            <Group title="Changes" aside="this pull request">
              <ul className="grid gap-1 font-mono text-code">{diff.filter((d) => d !== 'no changes').map((d, i) => <li key={i} className={d.startsWith('+') ? 'text-status-approved' : d.startsWith('-') ? 'text-status-deprecated' : 'text-ink'}>{d}</li>)}</ul>
            </Group>
          )}
          <FilesCard loaded={l} />
          <CheckNote errors={errors} warnings={checks.length - errors} />
          {options.length > 0 && l.target.writable && s.status === 'in_review' && (
            <div className="mt-4.5 grid gap-2">
              <Button variant={picked.includes(s.id) ? 'primary' : 'quiet'} size="lg" onClick={() => onPick(s.id)} aria-pressed={picked.includes(s.id)}>{picked.includes(s.id) ? `Keeping v${n}` : `Use v${n}`}</Button>
              <p className="text-caption text-ink-muted">Keep one version. The others are removed when you submit the review.</p>
            </div>
          )}
          {options.length === 0 && l.target.writable && s.status === 'in_review' && (
            <div className="mt-4.5 flex gap-2">
              <Button variant="primary" size="lg" className="flex-1" onClick={() => onPick(s.id)} aria-pressed={picked.includes(s.id)} disabled={errors > 0}>{picked.includes(s.id) ? 'Queued' : 'Approve'}</Button>
              <Button variant="quiet" size="lg" className="flex-1" onClick={() => { const d = document.getElementById('dh-more') as HTMLDetailsElement | null; if (d) d.open = true; document.getElementById('dh-comment')?.focus(); }}>Ask for changes</Button>
            </div>
          )}
          <details id="dh-more" className="group mt-6" open={notes.length > 0 || undefined}>
            <summary className="-ml-2 inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-control px-2 text-body-sm font-medium text-ink-muted hover:bg-ink/6 hover:text-ink">Details<Icon name="back" size={14} className="-rotate-90 transition-transform group-open:rotate-90" /></summary>
            <div className="mt-3 grid gap-5">
              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="Mode" className={seg}>
                  <button type="button" className={segBtn(!proto)} aria-pressed={!proto} onClick={() => setProto(false)}>Screen</button>
                  <button type="button" className={`${segBtn(proto)} inline-flex items-center gap-1`} aria-pressed={proto} onClick={() => setProto(true)}><Icon name="play" size={14} />Prototype</button>
                </div>
                {proto && s.states.length > 1 && (
                  <><label className="sr-only" htmlFor="dh-state">State</label>
                  <select id="dh-state" className={sel} value={state} onChange={(e) => setState(e.target.value)}>{s.states.map((x) => <option key={x}>{x}</option>)}</select></>
                )}
                {s.platforms.length > 1 && (
                  <><label className="sr-only" htmlFor="dh-platform">Platform</label>
                  <select id="dh-platform" className={sel} value={platform} onChange={(e) => setPlatform(e.target.value)}>{s.platforms.map((x) => <option key={x}>{x}</option>)}</select></>
                )}
              </div>
              {checks.length > 0 && <Checks checks={checks} />}
              <CommentsSection screen={s.id} notes={notes} team={team} writable={l.target.writable} />
            </div>
          </details>
        </aside>
      </div>
    </div>
  );
}

/** A screen in the review queue: its render, its checks and diff, and for a variant what approving it does. */
export function ScreenReview({ loaded: l, item }: { loaded: Loaded; item: ReviewItem }) {
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const [checks, setChecks] = useState<CheckLine[]>([]);
  const [diff, setDiff] = useState<string[]>();
  const pattern = item.path.startsWith('design/patterns/');
  useEffect(() => {
    core<CheckLine[]>({ cmd: 'check', files }).then((c) => setChecks(c.filter((x) => x.file === item.path)), () => setChecks([]));
    if (l.base && !pattern) core<{ lines: string[] }>({ cmd: 'diff', id: item.name, files, base: designFiles(l.base.files) }).then((r) => setDiff(r.lines), () => setDiff(undefined));
  }, [files, item.path, item.name, l.base, pattern]);
  const siblings = item.variantOf ? Object.keys(files).filter((p) => p.startsWith(`design/screens/${item.variantOf}.`) && p !== item.path) : [];
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      {item.variantOf && (
        <p className="rounded-panel border border-line bg-panel p-3 text-body-sm text-ink">
          One of {siblings.length + 1} versions of {item.variantOf}. Approving keeps this one; the {siblings.length > 1 ? 'others are' : 'other is'} removed when you submit the review.
        </p>
      )}
      <Checks checks={checks} />
      <Changes {...(diff ? { lines: diff } : {})} />
      <pre className="overflow-x-auto rounded-panel border border-line bg-sunken p-3 font-mono text-code text-ink">{files[item.path]}</pre>
    </div>
  );
}

/** Comments on a screen: read them, add one (anchored to the screen or a node), resolve what the agent addressed. */
function CommentsSection({ screen, notes, team, writable }: { screen: string; notes: Comment[]; team: Notes; writable: boolean }) {
  const [on, setOn] = useState(screen);
  const [text, setText] = useState('');
  const pending = team.queued.filter((q) => q.action === 'comment' && (q.on ?? '').split('#')[0] === screen);
  const resolving = new Set(team.queued.filter((q) => q.action === 'resolve').map((q) => q.id));
  const add = () => {
    if (!text.trim() || !on.trim()) return;
    team.onNote({ action: 'comment', on: on.trim(), note: text.trim() });
    setText('');
  };
  return (
    <section aria-label="Comments" className="grid gap-2">
      <h3 className="text-title-sm text-ink">Comments</h3>
      {notes.length || pending.length ? (
        <ul className="grid gap-2">
          {notes.map((n) => (
            <li key={n.id} className="rounded-panel border border-line bg-panel p-3">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
                <span className="font-mono">{n.on}</span>
                <span>{n.by ? `@${n.by} · ` : ''}{resolving.has(n.id) ? 'resolving' : n.status}</span>
              </div>
              <p className="text-body-sm text-ink">{n.text}</p>
              {writable && n.status !== 'resolved' && (
                resolving.has(n.id)
                  ? <button type="button" className="mt-2 text-caption text-ink-muted underline" onClick={() => team.onUnqueue(n.id)}>Undo resolve</button>
                  : <button type="button" className="mt-2 text-caption text-ink-muted underline hover:text-ink" onClick={() => team.onNote({ action: 'resolve', id: n.id })}>Resolve</button>
              )}
            </li>
          ))}
          {pending.map((q) => (
            <li key={q.id} className="rounded-panel border border-dashed border-line-strong p-3">
              <div className="mb-1 flex items-center justify-between gap-2 text-caption text-ink-muted"><span className="font-mono">{q.on}</span><span>queued</span></div>
              <p className="text-body-sm text-ink">{q.note}</p>
              <button type="button" className="mt-2 text-caption text-ink-muted underline" onClick={() => team.onUnqueue(q.id)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : <p className="text-body-sm text-ink-muted">No comments on this screen.</p>}
      {writable && (
        <div className="grid gap-2">
          <label className="grid gap-1 text-caption text-ink-muted">On
            <input value={on} onChange={(e) => setOn(e.target.value)} className="h-8 rounded-control border border-line bg-panel px-2 font-mono text-code text-ink" placeholder={`${screen}#node`} />
          </label>
          <label className="grid gap-1 text-caption text-ink-muted">Comment
            <textarea id="dh-comment" value={text} onChange={(e) => setText(e.target.value)} rows={3} className="rounded-control border border-line bg-panel p-2 text-body-sm text-ink" placeholder="What should change, and why" />
          </label>
          <p className="text-caption text-ink-faint">Sent with your review as a file in design/comments/. Agents read open comments and reply with a fix.</p>
          <button type="button" onClick={add} disabled={!text.trim()} className="h-8 justify-self-start rounded-control border border-line px-3 text-body-sm text-ink hover:border-accent disabled:opacity-50">Add comment</button>
        </div>
      )}
    </section>
  );
}
