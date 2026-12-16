import { flattenFile, tokensCss } from '@designhub/format/core';
import { useEffect, useMemo, useState } from 'react';
import { core, designFiles, type ScreenInfo } from '../lib/core';
import { type Loaded, resolveCss, themeSets } from '../lib/model';
import { StatusChip } from '../ui/StatusChip';
import { Group, Phones } from './Proposal';

/** The system at a glance, as on the canvas: semantic colours in both themes, type and sizes, and a screen wearing them. */
export function TokensBoard({ loaded: l }: { loaded: Loaded }) {
  const d = l.design;
  const sets = themeSets(d);
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(d); } catch { return ''; } }, [d]);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [screen, setScreen] = useState<string>();
  useEffect(() => {
    core<ScreenInfo[]>({ cmd: 'screens', files }).then((xs) => {
      const s = xs.filter((x) => x.kind === 'screen' && !x.variant_of);
      setScreen((s.find((x) => x.id === 'ledger') ?? s[0])?.id);
    }, () => setScreen(undefined));
  }, [files]);

  const tokens = d.tokenFiles.flatMap((f) => flattenFile(f).map((t) => ({ ...t, inherited: f.inherited })));
  const seen = new Set<string>();
  const uniq = tokens.filter((t) => (seen.has(t.name) ? false : (seen.add(t.name), true)));
  const first = sets[0]!.set;
  // roles first (text, surface, border, action), then the rest
  const role = (n: string) => (/^color\.(text|surface|border|action|focus|danger)\b/.test(n) ? 0 : 1);
  const colors = uniq.filter((t) => t.tier === 'semantic' && resolveCss(first, t.name)?.type === 'color').sort((a, b) => role(a.name) - role(b.name));
  const other = uniq.filter((t) => t.tier === 'semantic' && ['typography', 'dimension'].includes(resolveCss(first, t.name)?.type ?? '')).slice(0, 12);
  const waiting = tokens.filter((t) => t.status === 'in_review').length;
  const where = (t: (typeof tokens)[number]) => (t.inherited && d.brandLock ? `from ${d.brandLock.repo}` : t.status === 'approved' ? null : <StatusChip status={t.status} />);
  const seg = (on: boolean) => `h-8 rounded-control px-3 text-body-sm font-medium ${on ? 'bg-raised text-ink shadow-sm shadow-edge' : 'text-ink-muted hover:text-ink'}`;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <p className="font-mono text-code text-ink-muted">design/tokens/ · {d.tokenFiles.length} files{d.brandLock ? ` · inherits ${d.brandLock.repo}` : ''}</p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,17rem)]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-6">
          {colors.length > 0 && (
            <Group title="Colour" aside={waiting ? `${waiting} in review` : `${colors.length} roles`}>
              <ul className="-my-1 divide-y divide-line">
                {colors.map((t) => (
                  <li key={t.name} className="flex items-center gap-3 py-2.5">
                    <span className="flex shrink-0 gap-1">
                      {sets.map(({ theme: th, set }) => <span key={th} title={th} className="size-6 rounded-control border border-line" style={{ background: resolveCss(set, t.name)?.css }} />)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-code text-ink">{t.name}</span>
                    <span className="shrink-0 text-caption text-ink-muted">{where(t)}</span>
                  </li>
                ))}
              </ul>
            </Group>
          )}
          {other.length > 0 && (
            <Group title="Type, radius, space">
              <ul className="-my-1 divide-y divide-line">
                {other.map((t) => (
                  <li key={t.name} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0 truncate font-mono text-code text-ink">{t.name}</span>
                    <span className="min-w-0 max-w-[55%] truncate text-caption text-ink-muted">{resolveCss(first, t.name)?.text}</span>
                  </li>
                ))}
              </ul>
            </Group>
          )}
        </div>
        <aside aria-label="Preview" className="grid min-w-0 content-start gap-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-caption font-semibold text-ink-muted">Preview · {theme}</h3>
            <div role="group" aria-label="Preview theme" className="inline-flex gap-0.5 rounded-panel border border-line bg-sunken p-1">
              {(['light', 'dark'] as const).map((x) => <button key={x} type="button" aria-pressed={theme === x} onClick={() => setTheme(x)} className={`${seg(theme === x)} capitalize`}>{x}</button>)}
            </div>
          </div>
          {screen && <Phones files={files} css={css} id={screen} design={d} themes={[theme]} />}
          <div className="rounded-sheet border border-line bg-panel/75 p-4 shadow-md shadow-edge backdrop-blur-xl">
            <p className="text-body-sm font-semibold text-ink">To change a token, ask your agent.</p>
            <p className="mt-1 text-body-sm text-ink-muted">Edits go through a pull request, so you review them in the Inbox like any screen.</p>
            <p data-theme="dark" className="mt-3 rounded-panel bg-canvas px-3 py-2.5 font-mono text-code text-ink">&gt; make the primary a little darker in dark mode</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
