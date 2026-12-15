import type { AnchorHTMLAttributes } from 'react';

type Props = AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: 'solid' | 'quiet' | 'glass'; icon?: string };

const SKIN = {
  solid: 'bg-(--color-action-primary) hover:bg-(--color-action-primary-hover) text-(color:--color-text-on-action)',
  quiet: 'bg-(--color-surface-raised) border border-(--color-border-default) text-(color:--color-text-default)',
  glass: 'bg-(--color-glass-fill) border border-(--color-glass-line) text-(color:--color-hero-text) backdrop-blur-(--blur-glass)',
} as const;

export function Cta({ variant = 'solid', icon, className, children, ...rest }: Props) {
  return (
    <a
      data-variant={variant}
      data-icon={icon}
      className={`inline-flex h-(--size-cta) items-center gap-(--space-2) rounded-(--radius-pill) px-(--space-inset-cta) [font:var(--type-label-md)] transition-colors duration-(--motion-duration-control) ${SKIN[variant]} ${className ?? ''}`}
      {...rest}
    >
      {children}
    </a>
  );
}
