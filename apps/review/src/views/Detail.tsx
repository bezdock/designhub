import { formatViolation, type ReviewItem } from '@designhub/format/core';
import { useEffect, useRef } from 'react';
import { jsonDiff, type Row, tokenFileDiff } from '../lib/diff';
import { blocking, changeOf, itemViolations, type Loaded } from '../lib/model';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { KIND_LABEL } from '../ui/ItemRow';
import { StatusChip } from '../ui/StatusChip';
import { ComponentPreview, ContractFacts, ContrastTable, DiffRows, FlowGraph, IconPreview, Section, TokenPreview, TokenTable } from './previews';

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

  return (
    <article ref={top} aria-label={`${KIND_LABEL[item.kind]} ${item.name}`} className="min-w-0 pb-28 md:pb-10">
      {/* phone: back to the list, position, previous and next */}
      <div className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-line bg-panel px-2 md:hidden">
        <button type="button" onClick={p.onBack} className="inline-flex h-11 items-center gap-1 rounded-control px-2 text-body-sm font-medium text-ink">
          <Icon name="back" />Inbox
        </button>
        <span className="mx-auto text-caption text-ink-muted">{p.position + 1} of {p.total}</span>
        <button type="button" aria-label="Previous item" disabled={p.position <= 0} onClick={() => p.onMove(-1)} className="inline-flex size-11 items-center justify-center rounded-control text-ink disabled:opacity-40"><Icon name="up" /></button>
        <button type="button" aria-label="Next item" disabled={p.position >= p.total - 1} onClick={() => p.onMove(1)} className="inline-flex size-11 items-center justify-center rounded-control text-ink disabled:opacity-40"><Icon name="down" /></button>
      </div>

      <header className="border-b border-line bg-canvas px-4 pt-5 pb-4 md:sticky md:top-0 md:z-10 md:px-8 md:pt-6">
        <div className="flex max-w-5xl items-start justify-between gap-6">
          <div className="min-w-0">
            <p className="text-caption text-ink-muted">{KIND_LABEL[item.kind]}{change ? ` · ${change === 'added' ? 'new in this pull request' : 'changed in this pull request'}` : ''}</p>
            <h2 className="mt-0.5 text-title break-words text-ink">{item.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <StatusChip status={item.status} />
              <span className="font-mono text-code break-all text-ink-muted">{item.path}</span>
            </div>
          </div>
          {pending && !p.rejecting && (
            <div className="hidden shrink-0 gap-2 md:flex">
              <Button variant="reject" kbd="r" onClick={p.onStartReject} disabled={p.busy}><Icon name="x" size={16} />Reject</Button>
              <Button variant="approve" kbd="a" onClick={p.onApprove} disabled={!canApprove} loading={p.busy}><Icon name="check" size={16} />Approve</Button>
            </div>
          )}
        </div>
      </header>

      <div className="grid max-w-5xl gap-8 px-4 pt-5 md:px-8 md:pt-6">
        {p.rejecting && (
          <>
            <div aria-hidden className="fixed inset-0 z-30 bg-ink/40 md:hidden" onClick={p.onCancel} />
            <form
              className="z-40 border-line-strong bg-panel p-4 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:rounded-t-panel max-md:border-t max-md:pb-[max(1rem,env(safe-area-inset-bottom))] md:rounded-panel md:border"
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
                className="mt-2 w-full rounded-control border border-line-strong bg-canvas p-3 text-body text-ink"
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

        {vs.length > 0 && (
          <div className={`rounded-panel border p-4 ${errors.length ? 'border-reject' : 'border-line'}`}>
            <h3 className="text-body font-medium text-ink">{errors.length ? `${errors.length} blocking ${errors.length > 1 ? 'problems' : 'problem'}` : 'Warnings'}</h3>
            <ul className="mt-2 grid gap-1 font-mono text-code break-words">
              {vs.map((v) => <li key={formatViolation(v)} className={v.severity === 'error' ? 'text-status-deprecated' : 'text-ink-muted'}>{formatViolation(v).replace(`${item.path} `, '')}</li>)}
            </ul>
            {errors.length > 0 && <p className="mt-2 text-body-sm text-ink-muted">Approve stays off until these are fixed. Reject with a note and the agent fixes them.</p>}
          </div>
        )}

        {priorNote && (
          <Section title="Earlier review note">
            <blockquote className="border-l-2 border-line-strong pl-3 text-body text-ink-muted">{priorNote}</blockquote>
          </Section>
        )}

        <div><Body {...p} /></div>
      </div>

      {/* phone: decisions within thumb reach */}
      {pending && !p.rejecting && (
        <div className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-2 gap-3 border-t border-line bg-panel px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <Button variant="reject" size="lg" onClick={p.onStartReject} disabled={p.busy}><Icon name="x" size={18} />Reject</Button>
          <Button variant="approve" size="lg" onClick={p.onApprove} disabled={!canApprove} loading={p.busy}><Icon name="check" size={18} />Approve</Button>
        </div>
      )}
    </article>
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
