import type { ButtonHTMLAttributes } from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost'; loading?: boolean };

export function Button({ variant = 'primary', loading, children, ...rest }: Props) {
  return (
    <button
      data-variant={variant}
      aria-busy={loading || undefined}
      style={{
        background: variant === 'primary' ? 'var(--color-action-primary)' : 'var(--color-surface-raised)',
        color: variant === 'primary' ? 'var(--color-text-on-action)' : 'var(--color-text-default)',
        borderRadius: 'var(--radius-control)',
        paddingInline: 'var(--space-inset-control)',
        font: 'var(--type-label-md)',
      }}
      {...rest}
    >
      {children}
    </button>
  );
}
