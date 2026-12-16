import type { ReviewItem } from '@designhub/format/core';
import type { ReactNode } from 'react';
import type { Change } from '../lib/model';

export const KIND_LABEL: Record<ReviewItem['kind'], string> = { tokens: 'Token file', token: 'Token', component: 'Component', flow: 'Flow', icon: 'Icon', screen: 'Screen' };

/** One pending item. Status is always "in review" here, so the row shows what changed instead. */
export function ItemRow({ item, selected, change, errors, thumb, where, queued, onSelect }: { item: ReviewItem; selected: boolean; change: Change; errors: number; thumb: ReactNode; where: string; queued?: 'approve' | 'reject'; onSelect: () => void }) {
  return (
    <li
      role="option"
      aria-selected={selected}
      aria-disabled={errors > 0 || undefined}
      data-id={item.id}
      tabIndex={-1}
      onClick={onSelect}
      className={`group relative flex min-h-19 min-w-0 cursor-pointer items-center gap-3 rounded-row p-2 transition-colors duration-(--motion-duration-fast) [&+&]:border-t [&+&]:border-line ${selected ? 'bg-ink/6' : 'hover:bg-ink/4'}`}
    >
      {thumb}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body-lg font-semibold text-ink">{item.name} <span className="font-medium text-ink-muted">{change === 'added' ? 'new' : change ? 'changed' : ''}</span></span>
        <span className="block truncate font-mono text-code text-ink-muted">{where}</span>
        <span className="block truncate text-caption text-ink-muted">{KIND_LABEL[item.kind]} · {item.by === 'agent' ? 'agent' : `@${item.by}`}</span>
      </span>
      {queued ? (
        <span className={`mt-0.75 inline-flex shrink-0 items-center gap-1.5 self-start text-caption font-[550] ${queued === 'approve' ? 'text-status-approved' : 'text-status-deprecated'}`}>
          <span aria-hidden className="size-1.75 rounded-full bg-current" />{queued === 'approve' ? 'Approved' : 'Changes asked'}
        </span>
      ) : !errors && <span className="mt-0.75 inline-flex shrink-0 items-center gap-1.5 self-start text-caption font-[550] text-status-review"><span aria-hidden className="size-1.75 rounded-full bg-current" />Waiting</span>}
      {errors > 0 && <span className="shrink-0 rounded-full border border-reject px-2 text-caption text-status-deprecated">{errors} {errors > 1 ? 'problems' : 'problem'}</span>}
    </li>
  );
}
