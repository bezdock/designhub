import type { ReactNode } from 'react';
import { applyTheme, usePageDark } from '../lib/theme';

/** The board's building blocks: cards, segmented bars, the dock, the dotted sky. Desk tokens only. */
export const card = 'rounded-row border border-desk-rule bg-desk-panel shadow-float';
export const bar = 'rounded-lg border border-desk-rule bg-desk-panel';
export const mono = 'font-mono text-code';
export const chip = 'rounded-tab border border-desk-rule bg-desk-raise px-2 py-1 font-mono text-code text-desk-ink';

/** Dots and faint lines behind the screens board, as on the canvas. */
export function Sky({ id = 'dh-sky' }: { id?: string }) {
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
      <defs>
        <pattern id={id} width="180" height="140" patternUnits="userSpaceOnUse" className="fill-desk-star stroke-desk-star">
          <circle cx="18" cy="22" r="1.2" /><circle cx="96" cy="58" r="1" /><circle cx="150" cy="16" r="1.4" /><circle cx="60" cy="112" r="1" /><circle cx="132" cy="96" r="1.2" />
          <path d="M18 22 L96 58" strokeWidth=".5" opacity=".5" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

export interface SegItem<T extends string> { id: T; label: ReactNode }
/** A segmented bar: Plain words / File / Screen only, Main / Proposed, widths. */
export function Seg<T extends string>({ label, items, value, onChange, className = '', size = 'md', ring = false }: { label: string; items: SegItem<T>[]; value: T; onChange: (v: T) => void; className?: string; size?: 'md' | 'lg'; ring?: boolean }) {
  return (
    <div role="group" aria-label={label} className={`flex p-0.75 ${bar} ${className}`}>
      {items.map((it) => (
        <button key={it.id} type="button" aria-pressed={value === it.id} onClick={() => onChange(it.id)}
          className={`rounded-tab px-3 whitespace-nowrap transition-colors duration-(--motion-duration-fast) ${size === 'lg' ? 'h-9 flex-1' : 'py-1.5'} ${value === it.id ? `bg-desk-raise text-desk-ink ${ring ? 'shadow-[inset_0_0_0_1px_var(--color-desk-rule)]' : ''}` : 'text-desk-muted hover:text-desk-ink'}`}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Half-filled circle: flips the whole app between light and dark. */
export function ThemeToggle({ big = false }: { big?: boolean }) {
  const dark = usePageDark();
  return (
    <button type="button" onClick={() => applyTheme(dark ? 'light' : 'dark')} aria-label="Switch light and dark" title={dark ? 'Light' : 'Dark'}
      className={`flex shrink-0 items-center justify-center border border-desk-rule bg-desk-panel text-desk-ink ${big ? 'size-11 rounded-lg' : 'size-9 rounded-button'}`}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" /></svg>
    </button>
  );
}

/** A status as the canvas writes it: a dot and a word. */
export function Status({ status, className = '' }: { status: string; className?: string }) {
  const s = STATUS[status] ?? STATUS.draft!;
  return <span className={`inline-flex items-center gap-1.25 text-caption ${s.text} ${className}`}><span aria-hidden className={`size-1.5 rounded-full ${s.dot}`} />{s.label}</span>;
}
const STATUS: Record<string, { label: string; text: string; dot: string }> = {
  in_review: { label: 'In review', text: 'text-desk-signal-text', dot: 'bg-desk-signal' },
  approved: { label: 'Approved', text: 'text-desk-ok', dot: 'bg-desk-ok' },
  draft: { label: 'Draft', text: 'text-desk-muted', dot: 'bg-desk-wire' },
  deprecated: { label: 'Deprecated', text: 'text-desk-muted', dot: 'bg-desk-wire' },
  queued: { label: 'Queued', text: 'text-desk-muted', dot: 'bg-desk-wire' },
  changes: { label: 'Changes asked', text: 'text-desk-no', dot: 'bg-desk-no' },
};

/** A key hint inside a dock button. */
export const Key = ({ k }: { k: string }) => <span aria-hidden className="font-mono text-code text-desk-muted">{k}</span>;

/** Numbered pin: the comment count on a screen or a part. */
export const Pin = ({ n, className = '' }: { n: number | string; className?: string }) => (
  <span className={`flex size-5.5 shrink-0 items-center justify-center rounded-full bg-desk-signal text-caption font-semibold text-desk-on-signal ${className}`}>{n}</span>
);

/** The spaces of a repo, as tabs on desktop and a tab bar on phones. */
export type Space = 'screens' | 'components' | 'tokens' | 'brand';
export const SPACES: { id: Space; label: string; icon: ReactNode }[] = [
  { id: 'screens', label: 'Screens', icon: <><rect x="3" y="4" width="7" height="16" rx="2" /><rect x="14" y="4" width="7" height="16" rx="2" /></> },
  { id: 'components', label: 'Components', icon: <rect x="4" y="8" width="16" height="8" rx="3" /> },
  { id: 'tokens', label: 'Tokens', icon: <><circle cx="8" cy="8" r="4" /><circle cx="16" cy="16" r="4" /></> },
  { id: 'brand', label: 'Brand', icon: <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /> },
];

export function SpaceTabs({ value, onChange }: { value?: Space; onChange: (s: Space) => void }) {
  return (
    <nav aria-label="Spaces" className={`flex p-0.75 ${bar}`}>
      {SPACES.map((s) => (
        <button key={s.id} type="button" onClick={() => onChange(s.id)} aria-current={value === s.id ? 'page' : undefined}
          className={`rounded-tab px-3 py-1.5 transition-colors duration-(--motion-duration-fast) ${value === s.id ? 'bg-desk-raise text-desk-ink shadow-[inset_0_0_0_1px_var(--color-desk-rule)]' : 'text-desk-muted hover:text-desk-ink'}`}>{s.label}</button>
      ))}
    </nav>
  );
}

export function TabBar({ value, onChange }: { value?: Space; onChange: (s: Space) => void }) {
  return (
    <nav aria-label="Spaces" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-desk-rule bg-desk-panel px-2 pt-2 pb-6 md:hidden">
      {SPACES.map((s) => (
        <button key={s.id} type="button" onClick={() => onChange(s.id)} aria-current={value === s.id ? 'page' : undefined}
          className={`flex flex-1 flex-col items-center gap-1 py-1 text-caption ${value === s.id ? 'font-medium text-desk-ink' : 'text-desk-muted'}`}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>{s.icon}</svg>{s.label}
        </button>
      ))}
    </nav>
  );
}
