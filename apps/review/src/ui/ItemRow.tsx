import type { ReviewItem } from '@designhub/format/core';
import type { Change } from '../lib/model';
import { Icon } from './Icon';

export const KIND_LABEL: Record<ReviewItem['kind'], string> = { tokens: 'Token file', token: 'Token', component: 'Component', flow: 'Flow', icon: 'Icon' };

/** One pending item. Status is always "in review" here, so the row shows what changed instead. */
export function ItemRow({ item, selected, change, errors, onSelect }: { item: ReviewItem; selected: boolean; change: Change; errors: number; onSelect: () => void }) {
  return (
    <li
      role="option"
      aria-selected={selected}
      aria-disabled={errors > 0 || undefined}
      data-id={item.id}
      tabIndex={-1}
      onClick={onSelect}
      className={`group relative flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 md:min-h-11 ${selected ? 'bg-selection' : 'hover:bg-sunken'}`}
    >
      {selected && <span aria-hidden className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-ink" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-ink">{item.name}</span>
        <span className="block truncate text-caption text-ink-muted">{KIND_LABEL[item.kind]}{change ? ` · ${change === 'added' ? 'new' : 'changed'}` : ''}</span>
      </span>
      {errors > 0 && <span className="shrink-0 rounded-sm border border-reject px-1.5 text-caption text-status-deprecated">{errors} {errors > 1 ? 'problems' : 'problem'}</span>}
      <Icon name="back" size={16} className="rotate-180 text-ink-muted md:hidden" />
    </li>
  );
}
