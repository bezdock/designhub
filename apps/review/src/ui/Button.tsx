import type { ButtonHTMLAttributes } from 'react';
import { Kbd } from './Kbd';

type Variant = 'approve' | 'reject' | 'quiet';
const VARIANT: Record<Variant, string> = {
  approve: 'bg-approve text-on-approve',
  reject: 'bg-reject text-on-reject',
  quiet: 'border border-line-strong text-ink hover:bg-sunken',
};

export function Button({ variant = 'quiet', kbd, loading, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; kbd?: string; loading?: boolean }) {
  return (
    <button
      type="button"
      aria-busy={loading || undefined}
      className={`inline-flex h-8 items-center gap-2 rounded-control px-3 text-body-sm font-medium transition-opacity duration-(--motion-duration-fast) ease-standard disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT[variant]} ${className}`}
      {...rest}
    >
      <span className={loading ? 'opacity-60' : ''}>{children}</span>
      {kbd && <span className="opacity-80">{variant === 'quiet' ? <Kbd>{kbd}</Kbd> : <kbd className="font-mono text-code">{kbd}</kbd>}</span>}
    </button>
  );
}
