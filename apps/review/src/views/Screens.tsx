import { type ReviewItem, tokensCss } from '@designhub/format/core';
import { useEffect, useMemo, useState } from 'react';
import { type CheckLine, core, designFiles, type ScreenInfo } from '../lib/core';
import type { Loaded } from '../lib/model';
import { Icon } from '../ui/Icon';
import { StatusChip } from '../ui/StatusChip';

type Comment = { id: string; on: string; status: string; text: string; by: string };
type Queued = { id: string; action: string; on?: string; note?: string };
export type NoteDecision = { action: 'comment'; on: string; note: string } | { action: 'resolve'; id: string };
type Notes = { queued: Queued[]; onNote: (d: NoteDecision) => void; onUnqueue: (id: string) => void };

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
export function Screens({ loaded: l, ...team }: { loaded: Loaded } & Notes) {
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(l.design); } catch { return ''; } }, [l.design]);
  const [list, setList] = useState<ScreenInfo[]>();
  const [checks, setChecks] = useState<CheckLine[]>([]);
  const [open, setOpen] = useState<string>();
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
  if (cur) return <ScreenDetail l={l} files={files} css={css} s={cur} variants={screens.filter((v) => v.variant_of === cur.id)} checks={checks.filter((c) => c.file === `design/screens/${cur.id}.screen`)} notes={notes.filter((n) => n.on.split('#')[0] === cur.id)} onBack={() => setOpen(undefined)} onOpen={setOpen} team={team} />;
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

function Thumb({ files, css, id, platform }: { files: Record<string, string>; css: string; id: string; platform: string }) {
  const { html } = useRender({ cmd: 'render', files, id, platform, theme: 'dark', tokens_css: css, frame: false, player: '/proto-player.js' });
  return <Frame html={html} title={`${id} preview`} scale={0.45} still />;
}

function ScreenDetail({ l, files, css, s, variants, checks, notes, onBack, onOpen, team }: {
  l: Loaded; files: Record<string, string>; css: string; s: ScreenInfo; variants: ScreenInfo[]; checks: CheckLine[]; notes: Comment[]; onBack: () => void; onOpen: (id: string) => void; team: Notes;
}) {
  const [state, setState] = useState(s.states[0] ?? 'default');
  const [platform, setPlatform] = useState(s.platforms[0] ?? 'web');
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [proto, setProto] = useState(true);
  const [diff, setDiff] = useState<string[]>();
  const base = l.baseDesign ? designFiles(l.base!.files) : undefined;
  useEffect(() => {
    if (!base) return;
    core<{ lines: string[] }>({ cmd: 'diff', id: s.id, files, base }).then((r) => setDiff(r.lines), () => setDiff(undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, files]);
  const { html, err } = useRender({ cmd: proto ? 'prototype' : 'render', files, id: s.id, state, platform, theme, tokens_css: css, frame: true, player: '/proto-player.js' });
  const sel = 'h-8 rounded-control border border-line bg-panel px-2 text-body-sm text-ink';
  return (
    <div className="grid gap-6 lg:grid-cols-[auto_1fr]">
      <div className="grid content-start gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onBack} className="inline-flex h-8 items-center gap-1 rounded-control px-2 text-body-sm text-ink-muted hover:text-ink"><Icon name="back" size={16} />Screens</button>
          <label className="sr-only" htmlFor="dh-state">State</label>
          <select id="dh-state" className={sel} value={state} onChange={(e) => { setState(e.target.value); setProto(false); }} disabled={proto}>
            {s.states.map((x) => <option key={x}>{x}</option>)}
          </select>
          <label className="sr-only" htmlFor="dh-platform">Platform</label>
          <select id="dh-platform" className={sel} value={platform} onChange={(e) => setPlatform(e.target.value)}>
            {s.platforms.map((x) => <option key={x}>{x}</option>)}
          </select>
          <button type="button" className={sel} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Theme: ${theme}`}><Icon name={theme === 'dark' ? 'moon' : 'sun'} size={16} /></button>
          <button type="button" className={`${sel} inline-flex items-center gap-1`} aria-pressed={proto} onClick={() => setProto(!proto)}><Icon name="play" size={14} />Prototype</button>
        </div>
        {err ? <p className="text-body-sm text-reject">{err}</p> : <Frame html={html} title={`${s.id} ${proto ? 'prototype' : state}`} scale={0.8} />}
      </div>
      <div className="grid content-start gap-6">
        <header className="grid gap-1">
          <div className="flex items-center gap-3"><h2 className="text-title text-ink">{s.id}</h2><StatusChip status={s.status as never} /></div>
          {s.title && <p className="text-body text-ink-muted">{s.title}</p>}
          {s.goal && <p className="text-caption text-ink-faint">Serves goal {s.goal}</p>}
        </header>
        {variants.length > 0 && (
          <section aria-label="Variants" className="grid gap-2">
            <h3 className="text-title-sm text-ink">Variants</h3>
            <p className="text-caption text-ink-muted">Picking one replaces {s.id} and deletes the others in the same review commit.</p>
            <div className="flex flex-wrap gap-2">{variants.map((v) => <button key={v.id} type="button" onClick={() => onOpen(v.id)} className="rounded-control border border-line px-3 py-1 text-body-sm text-ink hover:border-accent">{v.id}</button>)}</div>
          </section>
        )}
        <section aria-label="Checks" className="grid gap-2">
          <h3 className="text-title-sm text-ink">Checks</h3>
          {checks.length ? (
            <ul className="grid gap-1 font-mono text-code">{checks.map((c, i) => <li key={i} className={c.warn ? 'text-ink-muted' : 'text-reject'}>{c.line ? `${c.line} ` : ''}{c.rule}: {c.msg}</li>)}</ul>
          ) : <p className="text-body-sm text-ink-muted">No findings.</p>}
        </section>
        {diff && (
          <section aria-label="Changes" className="grid gap-2">
            <h3 className="text-title-sm text-ink">Changes in this PR</h3>
            <ul className="grid gap-1 font-mono text-code">{diff.map((d, i) => <li key={i} className={d.startsWith('+') ? 'text-approve' : d.startsWith('-') ? 'text-reject' : 'text-ink'}>{d}</li>)}</ul>
          </section>
        )}
        <CommentsSection screen={s.id} notes={notes} team={team} writable={l.target.writable} />
      </div>
    </div>
  );
}

/** A screen in the review queue: its render, its checks and diff, and for a variant what approving it does. */
export function ScreenReview({ loaded: l, item }: { loaded: Loaded; item: ReviewItem }) {
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(l.design); } catch { return ''; } }, [l.design]);
  const [checks, setChecks] = useState<CheckLine[]>([]);
  const [diff, setDiff] = useState<string[]>();
  const pattern = item.path.startsWith('design/patterns/');
  useEffect(() => {
    core<CheckLine[]>({ cmd: 'check', files }).then((c) => setChecks(c.filter((x) => x.file === item.path)), () => setChecks([]));
    if (l.base && !pattern) core<{ lines: string[] }>({ cmd: 'diff', id: item.name, files, base: designFiles(l.base.files) }).then((r) => setDiff(r.lines), () => setDiff(undefined));
  }, [files, item.path, item.name, l.base, pattern]);
  const { html, err } = useRender(pattern ? undefined : { cmd: 'prototype', files, id: item.name, theme: 'dark', tokens_css: css, frame: true, player: '/proto-player.js' });
  const siblings = item.variantOf ? Object.keys(files).filter((p) => p.startsWith(`design/screens/${item.variantOf}.`) && p !== item.path) : [];
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      {item.variantOf && (
        <p className="rounded-panel border border-line bg-panel p-3 text-body-sm text-ink">
          A variant of {item.variantOf}. Approving picks it: it replaces {item.variantOf}.screen{siblings.length > 1 ? ` and the other ${siblings.length - 1} variant${siblings.length > 2 ? 's are' : ' is'} deleted` : ''} in the same review commit.
        </p>
      )}
      {!pattern && (err ? <p className="text-body-sm text-reject">{err}</p> : <Frame html={html} title={`${item.name} prototype`} scale={0.7} />)}
      <section aria-label="Checks" className="grid gap-2">
        <h3 className="text-title-sm text-ink">Checks</h3>
        {checks.length ? <ul className="grid gap-1 break-words font-mono text-code">{checks.map((c, i) => <li key={i} className={c.warn ? 'text-ink-muted' : 'text-reject'}>{c.line ? `${c.line} ` : ''}{c.rule}: {c.msg}</li>)}</ul> : <p className="text-body-sm text-ink-muted">No findings.</p>}
      </section>
      {diff && diff.length > 0 && (
        <section aria-label="Changes" className="grid gap-2">
          <h3 className="text-title-sm text-ink">Changes in this PR</h3>
          <ul className="grid gap-1 font-mono text-code">{diff.map((d, i) => <li key={i} className={d.startsWith('+') ? 'text-approve' : d.startsWith('-') ? 'text-reject' : 'text-ink'}>{d}</li>)}</ul>
        </section>
      )}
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
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className="rounded-control border border-line bg-panel p-2 text-body-sm text-ink" placeholder="What should change, and why" />
          </label>
          <p className="text-caption text-ink-faint">Sent with your review as a file in design/comments/. Agents read open comments and reply with a fix.</p>
          <button type="button" onClick={add} disabled={!text.trim()} className="h-8 justify-self-start rounded-control border border-line px-3 text-body-sm text-ink hover:border-accent disabled:opacity-50">Add comment</button>
        </div>
      )}
    </section>
  );
}
