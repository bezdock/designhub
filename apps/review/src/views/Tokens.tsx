import { flattenFile, formatValue, tokensCss } from '@designhub/format/core';
import { useEffect, useMemo, useState } from 'react';
import { core, designFiles, type ScreenInfo } from '../lib/core';
import { type Loaded, resolveCss, themeSets } from '../lib/model';
import { StatusChip } from '../ui/StatusChip';
import { Group, passCounts, Phones } from './Proposal';

/** Type as "Family 16 / 400" like the canvas, sizes as bare numbers, not CSS shorthand. */
function plain(r: ReturnType<typeof resolveCss>): string {
  if (!r) return '';
  if (r.type === 'typography') {
    const t = r.value as Record<string, unknown>;
    const fam = String(Array.isArray(t.fontFamily) ? t.fontFamily[0] : t.fontFamily).split(',')[0]!.replace(/["']/g, '').trim();
    return `${fam} ${plain({ ...r, type: 'dimension', value: t.fontSize, text: formatValue('dimension', t.fontSize) })} / ${String(t.fontWeight)}`;
  }
  return r.type === 'dimension' ? r.text.replace(/px$/, '') : r.text;
}

/** The system at a glance, as on the canvas: semantic colours in both themes, type and sizes, and a screen wearing them. */
export function TokensBoard({ loaded: l, theme }: { loaded: Loaded; theme: 'light' | 'dark' }) {
  const d = l.design;
  const sets = themeSets(d);
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(d); } catch { return ''; } }, [d]);
  const [screen, setScreen] = useState<string>();
  const [picked, setPicked] = useState<string>();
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
  const waiting = colors.filter((t) => t.status === 'in_review').length;
  const where = (t: (typeof tokens)[number]) => (t.inherited && d.brandLock ? `from ${d.brandLock.repo}` : t.status === 'approved' ? null : <StatusChip status={t.status} />);
  const sel = picked ?? colors[0]?.name;
  // where the picked token is used: screens and component contracts that name it
  const uses = (prefix: string) => sel ? Object.entries(files).filter(([p, src]) => p.startsWith(prefix) && src.includes(sel)).length : 0;
  const pass = passCounts(d)[theme];
  const row = 'flex min-h-13 items-center gap-2';

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <p className="mt-3 truncate font-mono text-code text-ink-muted">design/tokens/ · {d.tokenFiles.length} files{d.brandLock ? ` · inherits ${d.brandLock.repo}` : ''}</p>
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-9">
        <div className="min-w-0">
          {colors.length > 0 && (
            <Group title="Colour" aside={waiting ? `${waiting} in review` : `${colors.length} roles`} list>
              <ul className="divide-y divide-line">
                {colors.map((t) => (
                  <li key={t.name}>
                    <button type="button" aria-pressed={t.name === sel} onClick={() => setPicked(t.name)} className={`${row} w-full text-left`}>
                      {sets.map(({ theme: th, set }) => <span key={th} title={th} className="size-5.5 shrink-0 rounded-control border border-line" style={{ background: resolveCss(set, t.name)?.css }} />)}
                      <span className={`min-w-0 flex-1 truncate font-mono text-body-sm text-ink ${t.name === sel ? 'font-semibold' : ''}`}>{t.name}</span>
                      <span className="shrink-0 text-caption text-ink-muted">{where(t)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Group>
          )}
          {sel && (
            <p className="mt-2.5 rounded-sheet border border-line bg-panel/75 p-4 text-body shadow-md shadow-edge backdrop-blur-xl">
              <b className="font-semibold text-ink">{sel}</b> <span className="text-ink-muted">is used in {uses('design/screens/')} screens and {uses('design/components/')} components.</span>
            </p>
          )}
          {other.length > 0 && (
            <Group title="Type, radius, space" list>
              <ul className="divide-y divide-line">
                {other.map((t) => (
                  <li key={t.name} className={`${row} justify-between`}>
                    <span className="min-w-0 truncate font-mono text-body-sm text-ink">{t.name}</span>
                    <span className="min-w-0 max-w-[60%] text-right text-body-sm text-ink-muted">{plain(resolveCss(first, t.name))}</span>
                  </li>
                ))}
              </ul>
            </Group>
          )}
        </div>
        <aside aria-label="Preview" className="min-w-0">
          <header className="mt-6.5 mb-2.5 flex items-center justify-between gap-3 text-caption font-semibold text-ink-muted">
            <h3>Preview · {theme}</h3>{pass && pass.all > 0 && <span className={pass.ok < pass.all ? 'text-status-review' : 'text-status-approved'}>{pass.ok} of {pass.all} pass</span>}
          </header>
          {screen && <Phones files={files} css={css} id={screen} design={d} themes={[theme]} />}
          <div className="mt-4 rounded-sheet border border-line bg-panel/75 p-4 shadow-md shadow-edge backdrop-blur-xl">
            <p className="text-body font-semibold text-ink">To change a token, ask your agent.</p>
            <p className="mt-1.5 mb-2.5 text-body text-ink-muted">Edits go through a pull request, so you review them here like any screen.</p>
            <p data-theme="dark" className="rounded-sheet bg-canvas px-3.5 py-3 font-mono text-code leading-relaxed text-ink"><span className="text-ink-faint">&gt;</span> make the primary a little darker for dark mode</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
