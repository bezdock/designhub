import type { Status } from '@designhub/format/core';

const DOT: Record<Status, string> = {
  draft: 'border border-status-draft',
  in_review: 'bg-status-review',
  approved: 'bg-status-approved',
  deprecated: 'bg-status-deprecated rotate-45 rounded-none',
};
const LABEL: Record<Status, string> = { draft: 'Draft', in_review: 'In review', approved: 'Approved', deprecated: 'Deprecated' };

/** Status as text plus a shape, never color alone. */
export function StatusChip({ status }: { status: Status }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-panel px-2 py-px text-caption text-ink-muted">
      <span aria-hidden className={`size-1.5 rounded-full ${DOT[status]}`} />
      {LABEL[status]}
    </span>
  );
}
