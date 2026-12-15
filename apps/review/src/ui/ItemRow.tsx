import type { ReviewItem } from '@designhub/format/core';
import type { ReactNode } from 'react';
import type { Change } from '../lib/model';
import { Icon } from './Icon';

export const KIND_LABEL: Record<ReviewItem['kind'], string> = { tokens: 'Token file', token: 'Token', component: 'Component', flow: 'Flow', icon: 'Icon', screen: 'Screen' };

/** One pending item. Status is always "in review" here, so the row shows what changed instead. */
export function ItemRow({ item, selected, change, errors, thumb, queued, onSelect }: { item: ReviewItem; selected: boolean; change: Change; errors: number; thumb: ReactNode; queued?: 'approve' | 'reject'; onSelect: () => void }) {
  return (
    <li
      role="option"
      aria-selected={selected}
      aria-disabled={errors > 0 || undefined}
      data-id={item.id}
      tabIndex={-1}
      onClick={onSelect}
      className={`group relative mx-2 flex cursor-pointer items-center gap-3 rounded-control px-2 py-2 transition-colors duration-(--motion-duration-fast) ${selected ? 'bg-selection shadow-edge' : 'hover:bg-sunken'}`}
    >
      {selected && <span aria-hidden className="absolute inset-y-3 left-0.5 w-0.5 rounded-full bg-accent pointer-coarse:hidden" />}
      {thumb}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-mono text-body-sm font-medium text-ink">{item.name}</span>
        <span className="mt-0.5 block truncate text-caption text-ink-muted">{KIND_LABEL[item.kind]}{change ? ` · ${change === 'added' ? 'new' : 'changed'}` : ''}</span>
      </span>
      {queued && (
        <span className={`inline-flex shrink-0 items-center gap-1 text-caption ${queued === 'approve' ? 'text-status-approved' : 'text-status-deprecated'}`}>
          <Icon name={queued === 'approve' ? 'check' : 'x'} size={16} />{queued === 'approve' ? 'Approve' : 'Reject'}
        </span>
      )}
      {errors > 0 && <span className="shrink-0 rounded-full border border-reject px-2 text-caption text-status-deprecated">{errors} {errors > 1 ? 'problems' : 'problem'}</span>}
      <Icon name="back" size={16} className="rotate-180 text-ink-faint md:hidden" />
    </li>
  );
}
