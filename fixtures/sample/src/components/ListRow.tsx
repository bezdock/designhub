import type { HTMLAttributes } from 'react';

type Props = HTMLAttributes<HTMLDivElement> & { label: string; meta?: string; amount?: string; tone?: 'default' | 'settled' };

export function ListRow({ label, meta, amount, tone = 'default', ...rest }: Props) {
  return (
    <div
      role="button"
      tabIndex={0}
      data-tone={tone}
      className="flex min-h-(--size-row) items-center gap-(--space-3) border-b border-(--color-border-default) px-(--space-4) py-(--space-3) hover:bg-(--color-surface-raised)"
      {...rest}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="[font:var(--type-body-md)] text-(color:--color-text-default)">{label}</span>
        {meta ? <span className="[font:var(--type-body-sm)] text-(color:--color-text-muted)">{meta}</span> : null}
      </span>
      {amount ? (
        <span className={`[font:var(--type-figure-md)] tabular-nums ${tone === 'settled' ? 'text-(color:--color-text-muted)' : 'text-(color:--color-text-default)'}`}>{amount}</span>
      ) : null}
    </div>
  );
}
