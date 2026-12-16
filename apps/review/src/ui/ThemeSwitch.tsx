import { useEffect, useState } from 'react';
import { applyTheme, onTheme, readTheme, type ThemePref } from '../lib/theme';
import { Icon } from './Icon';

const OPTIONS = [['system', 'System theme'], ['light', 'Light theme'], ['dark', 'Dark theme']] as const;

/** System, light or dark. System follows the device and is the default. */
export function ThemeSwitch({ className = '' }: { className?: string }) {
  const [pref, setPref] = useState<ThemePref>(readTheme);
  useEffect(() => onTheme(setPref), []);
  return (
    <div role="group" aria-label="Colour theme" className={`flex gap-0.5 rounded-full border border-line bg-panel/75 p-0.5 ${className}`}>
      {OPTIONS.map(([id, label]) => (
        <button key={id} type="button" aria-label={label} title={label} aria-pressed={pref === id} onClick={() => { setPref(id); applyTheme(id); }}
          className={`inline-flex size-7 items-center justify-center rounded-full transition-colors duration-(--motion-duration-fast) ${pref === id ? 'bg-ink text-canvas' : 'text-ink-muted hover:text-ink'}`}>
          <Icon name={id === 'system' ? 'system' : id === 'light' ? 'sun' : 'moon'} size={16} />
        </button>
      ))}
    </div>
  );
}
