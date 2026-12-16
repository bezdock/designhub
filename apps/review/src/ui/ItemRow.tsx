import type { ReviewItem } from '@designhub/format/core';
import type { ReactNode } from 'react';
import type { Change } from '../lib/model';
import { Icon } from './Icon';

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
      className={`group relative flex min-w-0 cursor-pointer items-start gap-3 rounded-panel p-2 transition-colors duration-(--motion-duration-fast) ${selected ? 'bg-sunken' : 'hover:bg-sunken/60'}`}
    >
      {thumb}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold text-ink">{item.name} <span className="font-normal text-ink-muted">{change === 'added' ? 'new' : change ? 'changed' : ''}</span></span>
        <span className="mt-0.5 block truncate font-mono text-code text-ink-muted">{where}</span>
        <span className="mt-1 block truncate text-caption text-ink-muted">{KIND_LABEL[item.kind]} · {item.by === 'agent' ? 'agent' : `@${item.by}`}</span>
      </span>
      {queued ? (
        <span className={`inline-flex shrink-0 items-center gap-1 text-caption font-medium ${queued === 'approve' ? 'text-status-approved' : 'text-status-deprecated'}`}>
          <Icon name={queued === 'approve' ? 'check' : 'x'} size={14} />{queued === 'approve' ? 'Approve' : 'Reject'}
        </span>
      ) : !errors && <span className="inline-flex shrink-0 items-center gap-1.5 text-caption font-medium text-ink-muted"><span aria-hidden className="size-1.5 rounded-full bg-accent" />Waiting</span>}
      {errors > 0 && <span className="shrink-0 rounded-full border border-reject px-2 text-caption text-status-deprecated">{errors} {errors > 1 ? 'problems' : 'problem'}</span>}
      <Icon name="back" size={16} className="rotate-180 text-ink-faint md:hidden" />
    </li>
  );
}
