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
}
