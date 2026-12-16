import { blastRadius, formatViolation, previewUrl, type ReviewItem } from '@designhub/format/core';
import { type CSSProperties, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { tokensCss } from '@designhub/format/core';
import { designFiles } from '../lib/core';
import { Asked, Phones } from './Proposal';
import { jsonDiff, type Row, tokenFileDiff } from '../lib/diff';
import { blocking, changeOf, itemViolations, type Loaded } from '../lib/model';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { KIND_LABEL } from '../ui/ItemRow';
import { ScreenReview } from './Screens';
import { StatusChip } from '../ui/StatusChip';
import { ComponentPreview, ContractFacts, ContrastTable, DiffRows, IconPreview, Section, TokenPreview, TokenTable } from './previews';
import { FlowGraph } from './FlowGraph';

export interface DetailProps {
  loaded: Loaded;
  item: ReviewItem;
  busy: boolean;
  rejecting: boolean;
  note: string;
  setNote: (s: string) => void;
  position: number;
  total: number;
  onApprove: () => void;
  onStartReject: () => void;
  onReject: () => void;
  onCancel: () => void;
  /** a decision already queued for this item */
  queued?: 'approve' | 'reject';
  onUndo: () => void;
}

export function Detail(p: DetailProps) {
  const { loaded: l, item } = p;
  const vs = itemViolations(l, item);
  const errors = blocking(vs);
  const change = changeOf(l, item);
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(l.design); } catch { return ''; } }, [l.design]);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const top = useRef<HTMLElement>(null);
  useEffect(() => { if (p.rejecting) noteRef.current?.focus(); }, [p.rejecting]);
  useEffect(() => {
    top.current?.closest('main')?.scrollTo({ top: 0 });
    if (!matchMedia('(min-width: 48rem)').matches) window.scrollTo({ top: 0 });
  }, [item.id]);
  const priorNote = item.note ? l.design.reviews.get(item.note)?.replace(/^---[\s\S]*?---\s*/, '').trim() : undefined;
  const pending = item.status === 'in_review';
  const canApprove = !p.busy && errors.length === 0;
  const rest = <Rest p={p} l={l} item={item} priorNote={priorNote} />;
  const swipe = useSwipe(pending && !p.rejecting, (dir) => { if (dir > 0) { if (canApprove) p.onApprove(); } else p.onStartReject(); });

  return (
    <article ref={top} aria-label={`${KIND_LABEL[item.kind]} ${item.name}`} className="min-w-0">
      {/* the item: a big title, where it lives, then the decision. On phones the card swipes. */}
      <header {...swipe.handlers} style={swipe.style} className="relative max-md:touch-pan-y">
        <div className="mt-5.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-2">
          <h2 className="min-w-0 text-[clamp(1.75rem,8.4vw,2.75rem)] leading-none font-semibold tracking-[-.04em] break-words text-ink md:text-[clamp(2.5rem,4.4vw,3.75rem)]">{item.name}</h2>
          <span className="inline-flex h-6 items-center rounded-full border border-line px-2.25 text-caption font-medium whitespace-nowrap text-ink">{KIND_LABEL[item.kind]}{change ? ` · ${change === 'added' ? 'new' : 'changed'}` : ''}</span>
          {!pending && <StatusChip status={item.status} />}
        </div>
        <p className="mt-2 truncate font-mono text-code text-ink-muted">{item.path}</p>
        {p.queued && (
          <p className="mt-2 flex items-center gap-2 text-body-sm text-ink-muted">
            Queued to {p.queued}. Nothing is written until you submit the review.
            <button type="button" onClick={p.onUndo} className="text-ink underline underline-offset-2">Undo</button>
          </p>
        )}
        {/* swipe stamps */}
        <span aria-hidden className="pointer-events-none absolute top-0 right-0 rounded-control border-2 border-approve px-2 py-0.5 text-title-sm text-status-approved uppercase md:hidden" style={{ opacity: swipe.right }}>{canApprove ? 'Approve' : 'Blocked'}</span>
        <span aria-hidden className="pointer-events-none absolute top-0 right-0 rounded-control border-2 border-reject px-2 py-0.5 text-title-sm text-status-deprecated uppercase md:hidden" style={{ opacity: swipe.left }}>Reject</span>
      </header>

      <div className="mt-4.5 grid max-w-155 gap-4.5">
        {item.kind === 'screen' && !item.path.startsWith('design/patterns/') && <Phones files={files} css={css} id={item.name} design={l.design} />}
        <Asked loaded={l} item={item} />
        {vs.length > 0 && (
          <div className={`rounded-sheet border bg-panel p-4 shadow-md shadow-edge ${errors.length ? 'border-reject' : 'border-line'}`}>
            <h3 className="text-body font-medium text-ink">{errors.length ? `${errors.length} blocking ${errors.length > 1 ? 'problems' : 'problem'}` : 'Warnings'}</h3>
            <ul className="mt-2 grid gap-1 font-mono text-code break-words">
              {vs.map((v) => <li key={formatViolation(v)} className={v.severity === 'error' ? 'text-status-deprecated' : 'text-ink-muted'}>{formatViolation(v).replace(`${item.path} `, '')}</li>)}
            </ul>
            {errors.length > 0 && <p className="mt-2 text-body-sm text-ink-muted">Approve stays off until these are fixed. Reject with a note and the agent fixes them.</p>}
          </div>
        )}

        {pending && !p.rejecting && (
          <div className="-mt-0.5 flex gap-2">
            <Button variant="primary" size="lg" kbd="a" className="flex-1" onClick={p.onApprove} disabled={!canApprove} loading={p.busy}>Approve</Button>
            <Button variant="quiet" size="lg" className="flex-1" onClick={p.onStartReject} disabled={p.busy}>Ask for changes</Button>
          </div>
        )}
        {pending && !p.rejecting && <p className="-mt-1 text-caption text-ink-faint md:hidden">Or swipe right to approve, left to ask for changes. {p.position + 1} of {p.total}.</p>}
        {p.rejecting && (
          <>
            <div aria-hidden className="fixed inset-0 z-30 bg-canvas/70 backdrop-blur-sm md:hidden" onClick={p.onCancel} />
            <form
              className="z-40 border-line bg-raised p-4 shadow-lg shadow-edge max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:rounded-t-sheet max-md:border-t max-md:pb-[max(1rem,env(safe-area-inset-bottom))] md:rounded-panel md:border"
              onSubmit={(e) => { e.preventDefault(); p.onReject(); }}
            >
              <label htmlFor="note" className="text-body font-medium text-ink">What should the agent change?</label>
              <textarea
                id="note"
                ref={noteRef}
                value={p.note}
                onChange={(e) => p.setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); p.onReject(); }
                  if (e.key === 'Escape') { e.preventDefault(); p.onCancel(); }
                }}
                rows={3}
                className="mt-2 w-full rounded-control border border-line bg-sunken p-3 text-body text-ink placeholder:text-ink-faint"
                placeholder="Be specific: which token, state or rule, and what to do instead."
              />
              <p className="mt-1 text-caption text-ink-muted">The agent reads this note in its next session and sends a fix.</p>
              <div className="mt-3 grid grid-cols-2 gap-2 md:flex md:justify-end">
                <Button kbd="esc" onClick={p.onCancel} className="max-md:h-11">Cancel</Button>
                <Button type="submit" variant="danger" kbd="⌘↵" disabled={!p.note.trim() || p.busy} className="max-md:h-11">Reject with note</Button>
              </div>
            </form>
          </>
        )}

      </div>

      {item.kind === 'screen' ? (
        <details className="group mt-8 max-w-5xl">
          <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-control px-2 -ml-2 text-body-sm font-medium text-ink-muted hover:bg-ink/6 hover:text-ink">Details<Icon name="back" size={14} className="-rotate-90 transition-transform group-open:rotate-90" /></summary>
          <div className="mt-4 grid gap-8">{rest}</div>
        </details>
      ) : <div className="mt-10 grid max-w-5xl gap-8">{rest}</div>}
    </article>
  );
}

/** Older notes, the item's body and what it reaches: below the decision. */
function Rest({ p, l, item, priorNote }: { p: DetailProps; l: Loaded; item: ReviewItem; priorNote: string | undefined }) {
  return (
    <>
        {priorNote && (
          <Section title="Earlier review note">
            <blockquote className="border-l-2 border-line-strong pl-3 text-body text-ink-muted">{priorNote}</blockquote>
          </Section>
        )}

        <div><Body {...p} /><Reach loaded={l} item={item} /></div>
    </>
  );
}

/** What else this change reaches inside the system: aliases (in any theme) and component bindings. */
function Reach({ loaded: l, item }: { loaded: Loaded; item: ReviewItem }) {
  if (item.kind !== 'token' && item.kind !== 'tokens') return null;
  const b = blastRadius(l.design, item);
  if (!b.dependents.length && !b.components.length) return null;
  const chips = (xs: string[]) => (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {xs.slice(0, 40).map((x) => <li key={x} className="rounded-control border border-line bg-sunken px-2 py-0.5 font-mono text-code text-ink-muted">{x}</li>)}
      {xs.length > 40 && <li className="px-1 text-caption text-ink-faint">and {xs.length - 40} more</li>}
    </ul>
  );
  return (
    <Section title="Blast radius" aside={<span className="text-caption text-ink-muted">{b.dependents.length} token{b.dependents.length === 1 ? '' : 's'}, {b.components.length} component{b.components.length === 1 ? '' : 's'}</span>}>
      <p className="text-body-sm text-ink-muted">Approving this also changes everything below. Files in code that use them are listed in the PR comment.</p>
      {b.dependents.length > 0 && <div className="mt-3"><h4 className="text-caption text-ink-faint">Tokens that alias it</h4>{chips(b.dependents)}</div>}
      {b.components.length > 0 && <div className="mt-3"><h4 className="text-caption text-ink-faint">Components that use it</h4>{chips(b.components)}</div>}
    </Section>
  );
}

/** The component rendered by the PR's preview deployment, when manifest.preview and the contract's preview path are set. */
function LivePreview({ loaded: l, path }: { loaded: Loaded; path?: string }) {
  const t = l.target;
  const template = typeof l.design.manifestRaw?.preview === 'string' ? l.design.manifestRaw.preview : undefined;
  const url = path ? previewUrl(template, { ...(t.number ? { pr: t.number } : {}), branch: t.ref, ...(l.head.sha ? { sha: l.head.sha } : {}) }, path) : undefined;
  if (!url) return null;
  return (
    <Section title="Live preview" aside={<a href={url} target="_blank" rel="noreferrer noopener" className="text-caption text-ink-muted underline underline-offset-2">Open</a>}>
      <iframe
        title="Preview deployment"
        src={url}
        loading="lazy"
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-forms"
        className="h-96 w-full rounded-panel border border-line bg-raised"
      />
      <p className="mt-1 text-caption text-ink-faint">From the PR's preview deployment. It shows the code at its last deploy, which can lag the latest commit.</p>
    </Section>
  );
}

function Body({ loaded: l, item }: DetailProps) {
  const before = l.base?.files[item.path];
  const after = l.head.files[item.path];
  const isNew = changeOf(l, item) === 'added';
  const diff = (rows: Row[]) => (l.base && !isNew ? <DiffRows rows={rows} /> : null);
  switch (item.kind) {
    case 'tokens':
      return (
        <>
          <Section title="Tokens"><TokenTable design={l.design} path={item.path} /></Section>
          <ContrastTable design={l.design} path={item.path} />
          {diff(tokenFileDiff(l.baseDesign, l.design, item.path))}
        </>
      );
    case 'token': {
      const rows = l.base ? tokenFileDiff(l.baseDesign, l.design, item.path).filter((r) => r.key === item.token) : [];
      const was = rows[0]?.before !== undefined && l.baseDesign;
      return (
        <>
          <Section title={was ? 'After' : 'Preview'}><TokenPreview design={l.design} name={item.token!} /></Section>
          {was && <Section title="Before"><TokenPreview design={l.baseDesign!} name={item.token!} /></Section>}
          {diff(rows)}
        </>
      );
    }
    case 'component': {
      const c = l.design.contracts.find((x) => x.path === item.path)?.data;
      const old = l.baseDesign?.contracts.find((x) => x.path === item.path)?.data;
      if (!c) return null;
      return (
        <>
          <Section title="States"><ComponentPreview design={l.design} contract={c} /></Section>
          <LivePreview loaded={l} path={c.preview} />
          {old && before !== after && <Section title="Before"><ComponentPreview design={l.baseDesign!} contract={old} /></Section>}
          <Section title="Contract"><ContractFacts contract={c} /></Section>
          {diff(jsonDiff(before, after))}
        </>
      );
    }
    case 'icon':
      return (
        <>
          <Section title={before && before !== after ? 'After' : 'Preview'}><IconPreview design={l.design} svg={after!} name={item.name} /></Section>
          {before && before !== after && <Section title="Before"><IconPreview design={l.baseDesign!} svg={before} name={item.name} /></Section>}
        </>
      );
    case 'screen':
      return <ScreenReview loaded={l} item={item} />;
    case 'flow': {
      const f = l.design.flows.find((x) => x.path === item.path)?.data;
      return f ? (
        <>
          <Section title="Flow"><FlowGraph flow={f} /></Section>
          {diff(jsonDiff(before, after))}
        </>
      ) : null;
    }
  }
}

const SWIPE = 96;

/** Horizontal swipe on touch only; vertical scrolling stays native. dir 1 = right, -1 = left. */
function useSwipe(enabled: boolean, onSwipe: (dir: 1 | -1) => void) {
  const [dx, setDx] = useState(0);
  const st = useRef<{ x: number; y: number; on: boolean | null; buzzed: boolean } | null>(null);
  const handlers = {
    onPointerDown: (e: PointerEvent) => {
      if (!enabled || e.pointerType !== 'touch' || (e.target as HTMLElement).closest('button, a, [data-noswipe]')) return;
      st.current = { x: e.clientX, y: e.clientY, on: null, buzzed: false };
    },
    onPointerMove: (e: PointerEvent) => {
      const d = st.current;
      if (!d) return;
      const mx = e.clientX - d.x;
      const my = e.clientY - d.y;
      if (d.on === null) {
        if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my) * 1.4) { d.on = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
        else if (Math.abs(my) > 10) { st.current = null; return; }
      }
      if (!d.on) return;
      setDx(mx);
      if (Math.abs(mx) > SWIPE && !d.buzzed) { d.buzzed = true; navigator.vibrate?.(8); }
    },
    onPointerUp: () => {
      const d = st.current;
      st.current = null;
      if (d?.on && Math.abs(dx) > SWIPE) onSwipe(dx > 0 ? 1 : -1);
      setDx(0);
    },
    onPointerCancel: () => { st.current = null; setDx(0); },
  };
  const style: CSSProperties = dx
    ? { transform: `translateX(${dx}px) rotate(${dx / 40}deg)`, transition: 'none' }
    : { transition: 'transform var(--motion-duration-slow) var(--motion-ease-out)' };
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  return { handlers, style, right: clamp(dx / SWIPE), left: clamp(-dx / SWIPE) };
}
