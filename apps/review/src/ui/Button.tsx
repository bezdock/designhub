import type { ButtonHTMLAttributes } from 'react';
import { Kbd } from './Kbd';

type Variant = 'primary' | 'approve' | 'reject' | 'danger' | 'quiet' | 'ghost';
const VARIANT: Record<Variant, string> = {
  primary: 'border border-ink bg-ink text-canvas shadow-lg shadow-edge hover:opacity-90',
  approve: 'bg-approve text-on-approve shadow-sm shadow-edge hover:opacity-90',
  danger: 'bg-reject text-on-reject hover:opacity-90',
  reject: 'border border-line bg-raised text-status-deprecated shadow-sm shadow-edge hover:bg-sunken',
  quiet: 'border border-line bg-panel/75 text-ink backdrop-blur-md hover:bg-sunken',
  ghost: 'text-ink-muted hover:bg-sunken hover:text-ink',
};
type Size = 'md' | 'lg';
const SIZE: Record<Size, string> = {
  md: 'h-9 px-3 rounded-control text-body-sm font-medium pointer-coarse:h-11',
  lg: 'min-h-11 px-4.5 rounded-panel text-action',
};

export function Button({ variant = 'quiet', size = 'md', kbd, loading, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; kbd?: string; loading?: boolean }) {
  return (
    <button
      type="button"
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 transition-[opacity,background-color] duration-(--motion-duration-fast) ease-standard disabled:cursor-not-allowed disabled:opacity-50 ${SIZE[size]} ${VARIANT[variant]} ${className}`}
      {...rest}
    >
      <span className={`inline-flex items-center gap-1.5 ${loading ? 'opacity-60' : ''}`}>{children}</span>
      {kbd && <span className="hidden pointer-fine:inline">{variant === 'quiet' || variant === 'reject' || variant === 'ghost' ? <Kbd>{kbd}</Kbd> : <Kbd onInk>{kbd}</Kbd>}</span>}
    </button>
  );
}
