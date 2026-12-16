import { useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';

export function readTheme(): ThemePref {
  try {
    const t = localStorage.getItem('dh-theme');
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch { return 'system'; }
}

/** Saves the choice and applies it. public/theme.js applies it again on the next load, before first paint. */
export function applyTheme(t: ThemePref) {
  const root = document.documentElement;
  if (t === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', t);
  try {
    if (t === 'system') localStorage.removeItem('dh-theme');
    else localStorage.setItem('dh-theme', t);
  } catch { /* storage blocked: the choice lasts for this page */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: t }));
}

const EVENT = 'dh-theme';
/** Calls back when any switch on the page changes the theme, so every switch shows the same choice. */
export function onTheme(f: (t: ThemePref) => void) {
  const h = (e: Event) => f((e as CustomEvent<ThemePref>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

/** The theme the page shows now: the saved choice, else the device's. Updates when either changes. */
export function usePageDark(): boolean {
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;
  const now = () => { const t = readTheme(); return t === 'system' ? !!media?.matches : t === 'dark'; };
  const [dark, setDark] = useState(now);
  useEffect(() => {
    const f = () => setDark(now());
    media?.addEventListener('change', f);
    const off = onTheme(f);
    return () => { media?.removeEventListener('change', f); off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return dark;
}
