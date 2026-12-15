import { blastRadius, formatViolation, previewUrl, type ReviewItem } from '@designhub/format/core';
import { type CSSProperties, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { jsonDiff, type Row, tokenFileDiff } from '../lib/diff';
import { blocking, changeOf, itemViolations, type Loaded } from '../lib/model';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { KIND_LABEL } from '../ui/ItemRow';
import { ScreenReview } from './Screens';
import { StatusChip } from '../ui/StatusChip';
import { ComponentPreview, ContractFacts, ContrastTable, DiffRows, IconPreview, Section, Thumb, TokenPreview, TokenTable } from './previews';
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
  onBack: () => void;
  onMove: (d: number) => void;
  onApprove: () => void;
  onStartReject: () => void;
  onReject: () => void;
  onCancel: () => void;
  /** a decision already queued for this item */
  queued?: 'approve' | 'reject';
  onUndo: () => void;
  /** shown above the item, such as the demo's first-visit hint */
  hint?: ReactNode;
}

export function Detail(p: DetailProps) {
  const { loaded: l, item } = p;
  const vs = itemViolations(l, item);
  const errors = blocking(vs);
  const change = changeOf(l, item);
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
  const body = parts(p);
  const swipe = useSwipe(pending && !p.rejecting, (dir) => { if (dir > 0) { if (canApprove) p.onApprove(); } else p.onStartReject(); });

  return (
    <article ref={top} aria-label={`${KIND_LABEL[item.kind]} ${item.name}`} className="min-w-0 pb-28 md:pb-10">
      {/* phone: back to the list, where you are in the queue, previous and next */}
      <div className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-line bg-canvas/80 px-2 backdrop-blur-md md:hidden">
        <button type="button" onClick={p.onBack} className="inline-flex h-11 items-center gap-1 rounded-control pr-2 text-body-sm font-medium text-ink">
          <Icon name="back" />Inbox
        </button>
        <span className="ml-auto pr-1 text-body-sm text-ink-muted"><span className="text-ink">{p.position + 1}</span> of {p.total}</span>
        <button type="button" aria-label="Previous item" disabled={p.position <= 0} onClick={() => p.onMove(-1)} className="inline-flex size-11 items-center justify-center rounded-control text-ink disabled:opacity-30"><Icon name="up" /></button>
        <button type="button" aria-label="Next item" disabled={p.position >= p.total - 1} onClick={() => p.onMove(1)} className="inline-flex size-11 items-center justify-center rounded-control text-ink disabled:opacity-30"><Icon name="down" /></button>
      </div>

      {/* phone: the item is a card you can swipe; desktop: a sticky header */}
      <div className="max-md:px-3 max-md:pt-3">
        <header
          {...swipe.handlers}
          style={swipe.style}
          className="relative bg-canvas max-md:touch-pan-y max-md:overflow-hidden max-md:rounded-sheet max-md:border max-md:border-line max-md:bg-raised max-md:shadow-lg max-md:shadow-edge md:sticky md:top-0 md:z-10 md:border-b md:border-line md:bg-canvas/85 md:px-8 md:py-5 md:backdrop-blur-md"
        >
          <div className="dh-canvas flex h-36 items-center justify-center border-b border-line md:hidden"><Thumb design={l.design} item={item} size="lg" /></div>
          <div className="flex max-w-5xl items-center justify-between gap-6 max-md:p-4">
            <div className="flex min-w-0 items-center gap-4">
              <span className="max-md:hidden"><Thumb design={l.design} item={item} size="lg" /></span>
              <div className="min-w-0">
                <p className="text-caption text-ink-muted">{KIND_LABEL[item.kind]}{change ? ` · ${change === 'added' ? 'new in this pull request' : 'changed in this pull request'}` : ''}</p>
                <h2 className="mt-0.5 font-mono text-title break-words text-ink">{item.name}</h2>
                <div className="mt-1.5"><StatusChip status={item.status} /></div>
                {p.queued && (
                  <p className="mt-1.5 flex items-center gap-2 text-body-sm text-ink-muted">
                    Queued to {p.queued}. Nothing is written until you submit the review.
                    <button type="button" onClick={p.onUndo} className="text-ink underline underline-offset-2">Undo</button>
                  </p>
                )}
              </div>
            </div>
            {pending && !p.rejecting && (
              <div className="hidden shrink-0 gap-2 md:flex">
                <Button variant="reject" kbd="r" onClick={p.onStartReject} disabled={p.busy}><Icon name="x" size={16} />Reject</Button>
                <Button variant="approve" kbd="a" onClick={p.onApprove} disabled={!canApprove} loading={p.busy}><Icon name="check" size={16} />Approve</Button>
              </div>
            )}
          </div>
          {/* swipe stamps */}
          <span aria-hidden className="pointer-events-none absolute top-4 left-4 rounded-control border-2 border-approve px-2 py-0.5 text-title-sm text-status-approved uppercase md:hidden" style={{ opacity: swipe.right }}>{canApprove ? 'Approve' : 'Blocked'}</span>
          <span aria-hidden className="pointer-events-none absolute top-4 right-4 rounded-control border-2 border-reject px-2 py-0.5 text-title-sm text-status-deprecated uppercase md:hidden" style={{ opacity: swipe.left }}>Reject</span>
        </header>
        {pending && !p.rejecting && <p className="mt-2 text-center text-caption text-ink-faint md:hidden">Swipe right to approve, left to reject</p>}
      </div>

      <div className="grid max-w-5xl gap-8 px-4 pt-6 md:px-8 md:pt-8">
        {p.hint}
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

        {errors.length > 0 && (
          <div className="border-l-2 border-reject pl-4">
            <h3 className="text-body font-medium text-ink">{errors.length} {errors.length > 1 ? 'problems block' : 'problem blocks'} approval</h3>
            <ul className="mt-2 grid gap-1 font-mono text-code break-words text-status-deprecated">
              {errors.map((v) => <li key={formatViolation(v)}>{formatViolation(v).replace(`${item.path} `, '')}</li>)}
            </ul>
            <p className="mt-2 text-body-sm text-ink-muted">Reject with a note and the agent fixes them.</p>
          </div>
        )}

        {priorNote && (
          <Section title="Earlier review note">
            <blockquote className="border-l-2 border-line-strong pl-3 text-body text-ink-muted">{priorNote}</blockquote>
          </Section>
        )}

        <div>{body.main}</div>
        <More warnings={vs.filter((v) => v.severity !== 'error').map((v) => formatViolation(v).replace(`${item.path} `, ''))} path={item.path}>
          {body.more}
          <Reach loaded={l} item={item} />
        </More>
      </div>

      {/* phone: decisions within thumb reach */}
      {pending && !p.rejecting && (
        <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 grid grid-cols-2 gap-2 rounded-sheet border border-line bg-raised/90 p-2 shadow-lg shadow-edge backdrop-blur-md md:hidden">
          <Button variant="reject" size="lg" onClick={p.onStartReject} disabled={p.busy}><Icon name="x" size={18} />Reject</Button>
          <Button variant="approve" size="lg" onClick={p.onApprove} disabled={!canApprove} loading={p.busy}><Icon name="check" size={18} />Approve</Button>
        </div>
      )}
    </article>
  );
}

/** Diff, contract, contrast, blast radius and warnings: closed by default, one click away. */
function More({ warnings, path, children }: { warnings: string[]; path: string; children: ReactNode }) {
  return (
    <details className="group border-t border-line pt-4">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-body-sm text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <Icon name="down" size={16} className="transition-transform duration-(--motion-duration-fast) group-open:rotate-180" />
        Details{warnings.length > 0 && <span className="text-ink-faint">· {warnings.length} {warnings.length === 1 ? 'warning' : 'warnings'}</span>}
      </summary>
      <div className="mt-6">
        {warnings.length > 0 && (
          <Section title="Warnings"><ul className="grid gap-1 font-mono text-code break-words text-ink-muted">{warnings.map((w) => <li key={w}>{w}</li>)}</ul></Section>
        )}
        {children}
        <p className="mt-8 font-mono text-code break-all text-ink-faint">{path}</p>
      </div>
    </details>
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

/** What a reviewer needs to decide (main), and what backs it up (more), which sits behind Details. */
function parts({ loaded: l, item }: DetailProps): { main: ReactNode; more: ReactNode } {
  const before = l.base?.files[item.path];
  const after = l.head.files[item.path];
  const isNew = changeOf(l, item) === 'added';
  const diff = (rows: Row[]) => (l.base && !isNew ? <DiffRows rows={rows} /> : null);
  switch (item.kind) {
    case 'tokens':
      return {
        main: <Section title="Tokens"><TokenTable design={l.design} path={item.path} /></Section>,
        more: <><ContrastTable design={l.design} path={item.path} />{diff(tokenFileDiff(l.baseDesign, l.design, item.path))}</>,
      };
    case 'token': {
      const rows = l.base ? tokenFileDiff(l.baseDesign, l.design, item.path).filter((r) => r.key === item.token) : [];
      const was = rows[0]?.before !== undefined && l.baseDesign;
      return {
        main: (
          <>
            <Section title={was ? 'After' : 'Preview'}><TokenPreview design={l.design} name={item.token!} /></Section>
            {was && <Section title="Before"><TokenPreview design={l.baseDesign!} name={item.token!} /></Section>}
          </>
        ),
        more: diff(rows),
      };
    }
    case 'component': {
      const c = l.design.contracts.find((x) => x.path === item.path)?.data;
      const old = l.baseDesign?.contracts.find((x) => x.path === item.path)?.data;
      if (!c) return { main: null, more: null };
      return {
        main: (
          <>
            <Section title="States"><ComponentPreview design={l.design} contract={c} /></Section>
            {old && before !== after && <Section title="Before"><ComponentPreview design={l.baseDesign!} contract={old} /></Section>}
          </>
        ),
        more: <><LivePreview loaded={l} path={c.preview} /><Section title="Contract"><ContractFacts contract={c} /></Section>{diff(jsonDiff(before, after))}</>,
      };
    }
    case 'icon':
      return {
        main: (
          <>
            <Section title={before && before !== after ? 'After' : 'Preview'}><IconPreview design={l.design} svg={after!} name={item.name} /></Section>
            {before && before !== after && <Section title="Before"><IconPreview design={l.baseDesign!} svg={before} name={item.name} /></Section>}
          </>
        ),
        more: null,
      };
    case 'screen':
      return { main: <ScreenReview loaded={l} item={item} part="main" />, more: <ScreenReview loaded={l} item={item} part="more" /> };
    case 'flow': {
      const f = l.design.flows.find((x) => x.path === item.path)?.data;
      return f ? { main: <Section title="Flow"><FlowGraph flow={f} /></Section>, more: diff(jsonDiff(before, after)) } : { main: null, more: null };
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
