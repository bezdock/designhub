import { formatViolation, type ReviewItem } from '@designhub/format/core';
import { useEffect, useRef } from 'react';
import { jsonDiff, tokenFileDiff } from '../lib/diff';
import { blocking, changeOf, itemViolations, type Loaded } from '../lib/model';
import { Button } from '../ui/Button';
import { StatusChip } from '../ui/StatusChip';
import { ComponentPreview, ContractFacts, ContrastTable, DiffRows, FlowGraph, IconPreview, Section, TokenPreview, TokenTable } from './previews';

export interface DetailProps {
  loaded: Loaded;
  item: ReviewItem;
  busy: boolean;
  rejecting: boolean;
  note: string;
  setNote: (s: string) => void;
  onApprove: () => void;
  onStartReject: () => void;
  onReject: () => void;
  onCancel: () => void;
}

const KIND_LABEL: Record<ReviewItem['kind'], string> = { tokens: 'Token file', token: 'Token', component: 'Component', flow: 'Flow', icon: 'Icon' };

export function Detail(p: DetailProps) {
  const { loaded: l, item } = p;
  const vs = itemViolations(l, item);
  const errors = blocking(vs);
  const change = changeOf(l, item);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (p.rejecting) noteRef.current?.focus(); }, [p.rejecting]);
  const priorNote = item.note ? l.design.reviews.get(item.note)?.replace(/^---[\s\S]*?---\s*/, '').trim() : undefined;
  const pending = item.status === 'in_review';

  return (
    <article aria-label={`${KIND_LABEL[item.kind]} ${item.name}`} className="min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
        <div className="min-w-0">
          <div className="text-caption text-ink-muted">{KIND_LABEL[item.kind]}{change ? ` · ${change === 'added' ? 'new in this PR' : 'changed in this PR'}` : ''}</div>
          <h2 className="truncate text-title text-ink">{item.name}</h2>
          <div className="mt-1 flex items-center gap-3">
            <StatusChip status={item.status} />
            <span className="font-mono text-code text-ink-muted">{item.path}</span>
          </div>
        </div>
        {pending && !p.rejecting && (
          <div className="flex gap-2">
            <Button variant="reject" kbd="r" onClick={p.onStartReject} disabled={p.busy}>Reject</Button>
            <Button variant="approve" kbd="a" onClick={p.onApprove} disabled={p.busy || errors.length > 0} loading={p.busy}>Approve</Button>
          </div>
        )}
      </header>

      {p.rejecting && (
        <form className="mt-4 rounded-panel border border-line-strong bg-panel p-3" onSubmit={(e) => { e.preventDefault(); p.onReject(); }}>
          <label htmlFor="note" className="text-body-sm text-ink">What should the agent change?</label>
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
            className="mt-2 w-full rounded-control border border-line bg-canvas p-2 text-body text-ink"
            placeholder="Be specific: which token, state or rule, and what to do instead."
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button kbd="esc" onClick={p.onCancel}>Cancel</Button>
            <Button type="submit" variant="reject" kbd="⌘↵" disabled={!p.note.trim() || p.busy}>Reject with note</Button>
          </div>
        </form>
      )}

      {vs.length > 0 && (
        <Section title={errors.length ? 'Blocking problems' : 'Warnings'}>
          <ul className="grid gap-1 font-mono text-code text-ink">
            {vs.map((v) => <li key={formatViolation(v)} className={v.severity === 'error' ? 'text-status-deprecated' : 'text-ink-muted'}>{formatViolation(v).replace(`${item.path} `, '')}</li>)}
          </ul>
          {errors.length > 0 && <p className="mt-2 text-body-sm text-ink-muted">Approve is off until these are fixed. Reject with a note so the agent fixes them.</p>}
        </Section>
      )}

      {priorNote && (
        <Section title="Earlier review note">
          <blockquote className="border-l-2 border-line-strong pl-3 text-body text-ink-muted">{priorNote}</blockquote>
        </Section>
      )}

      <div className="mt-6"><Body {...p} /></div>
    </article>
  );
}

function Body({ loaded: l, item }: DetailProps) {
  const before = l.base?.files[item.path];
  const after = l.head.files[item.path];
  switch (item.kind) {
    case 'tokens':
      return (
        <>
          {l.base && <DiffRows rows={tokenFileDiff(l.baseDesign, l.design, item.path)} />}
          <Section title="Tokens"><TokenTable design={l.design} path={item.path} /></Section>
          <ContrastTable design={l.design} path={item.path} />
        </>
      );
    case 'token': {
      const rows = l.base ? tokenFileDiff(l.baseDesign, l.design, item.path).filter((r) => r.key === item.token) : [];
      return (
        <>
          <DiffRows rows={rows} />
          {rows[0]?.before !== undefined && l.baseDesign && <Section title="Before"><TokenPreview design={l.baseDesign} name={item.token!} /></Section>}
          <Section title={rows.length ? 'After' : 'Preview'}><TokenPreview design={l.design} name={item.token!} /></Section>
        </>
      );
    }
    case 'component': {
      const c = l.design.contracts.find((x) => x.path === item.path)?.data;
      const old = l.baseDesign?.contracts.find((x) => x.path === item.path)?.data;
      if (!c) return null;
      return (
        <>
          {l.base && <DiffRows rows={jsonDiff(before, after)} />}
          <Section title="States"><ComponentPreview design={l.design} contract={c} /></Section>
          {old && before !== after && <Section title="Before"><ComponentPreview design={l.baseDesign!} contract={old} /></Section>}
          <Section title="Contract"><ContractFacts contract={c} /></Section>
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
          {l.base && <DiffRows rows={jsonDiff(before, after)} />}
          <Section title="Flow"><FlowGraph flow={f} /></Section>
        </>
      ) : null;
    }
  }
}
