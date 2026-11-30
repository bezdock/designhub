import type { ReviewItem } from '@designhub/format/core';
import type { Change } from '../lib/model';
import { StatusChip } from './StatusChip';

const KIND: Record<ReviewItem['kind'], string> = { tokens: 'tokens', token: 'token', component: 'comp', flow: 'flow', icon: 'icon' };

export function ItemRow({ item, selected, change, errors, onSelect }: { item: ReviewItem; selected: boolean; change: Change; errors: number; onSelect: () => void }) {
  return (
    <li
      role="option"
      aria-selected={selected}
      aria-disabled={errors > 0 || undefined}
      data-id={item.id}
      tabIndex={-1}
      onClick={onSelect}
      className={`flex h-10 cursor-default items-center gap-3 px-3 ${selected ? 'bg-selection' : 'hover:bg-sunken'}`}
    >
      <span className="w-12 shrink-0 font-mono text-code text-ink-muted">{KIND[item.kind]}</span>
      <span className="min-w-0 flex-1 truncate text-body text-ink">{item.name}</span>
      {change && <span className="text-caption text-ink-muted">{change === 'added' ? 'new' : 'changed'}</span>}
      {errors > 0 && <span className="text-caption text-status-deprecated">{errors} error{errors > 1 ? 's' : ''}</span>}
      <StatusChip status={item.status} />
    </li>
  );
}
