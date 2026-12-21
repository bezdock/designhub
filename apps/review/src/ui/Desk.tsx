import type { ReactNode } from 'react';
import { applyTheme, usePageDark } from '../lib/theme';

/** The board's building blocks: cards, segmented bars, the dock, the dotted sky. Desk tokens only. */
export const card = 'rounded-row border border-desk-rule bg-desk-panel shadow-float';
export const bar = 'rounded-lg border border-desk-rule bg-desk-panel';
export const mono = 'font-mono text-code';
export const chip = 'rounded-chip border border-desk-rule bg-desk-raise px-2 py-1 font-mono text-code text-desk-ink';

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

/** The spaces of a repo, as tabs on desktop and a tab bar on phones. */
export type Space = 'screens' | 'components' | 'tokens' | 'brand';
// tab icons read as the thing itself: a phone screen, a block of parts, a swatch fan, a letterform
const SPACES: { id: Space; label: string; icon: ReactNode }[] = [
  { id: 'screens', label: 'Screens', icon: <><rect x="6.5" y="2.75" width="11" height="18.5" rx="2.5" /><path d="M10.5 5.75h3M10 18h4" /></> },
  { id: 'components', label: 'Components', icon: <><rect x="3.75" y="3.75" width="7" height="7" rx="1.5" /><rect x="13.25" y="3.75" width="7" height="7" rx="3.5" /><rect x="3.75" y="13.25" width="7" height="7" rx="3.5" /><rect x="13.25" y="13.25" width="7" height="7" rx="1.5" /></> },
  { id: 'tokens', label: 'Global styles', icon: <><rect x="3.5" y="3.5" width="6.5" height="17" rx="2" /><path d="M10 8.2l4.6-2.7a1.6 1.6 0 0 1 2.2.6l3.4 5.9a1.6 1.6 0 0 1-.6 2.2L10 19.5" /><circle cx="6.75" cy="16.75" r="1" /></> },
  { id: 'brand', label: 'Brand', icon: <><path d="M5 20L11.2 4.5h1.6L19 20" /><path d="M7.6 14h8.8" /></> },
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

/** On a phone the spaces sit behind one button that names the space you are in. */
export function SpaceSwitch({ value, onChange }: { value?: Space; onChange: (s: Space) => void }) {
  const cur = SPACES.find((s) => s.id === value) ?? SPACES[0]!;
  return (
    <nav aria-label="Spaces" className="min-w-0"><label className={`relative flex h-11 min-w-0 items-center gap-1.5 px-3 font-medium ${bar}`}>
      <span className="truncate">{cur.label}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M9 6l6 6-6 6" /></svg>
      <select aria-label="Space" value={cur.id} onChange={(e) => onChange(e.target.value as Space)} className="absolute inset-0 cursor-pointer opacity-0">
        {SPACES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
    </label></nav>
  );
}
