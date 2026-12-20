import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Design, resolveCss, themeSets, type TokenSet } from '../lib/model';
import { componentMatrix, type Use } from '../lib/preview';
import type { Tree } from '../lib/twin';
import { bar, card, chip, mono } from '../ui/Desk';
import { SafeSvg } from '../ui/SafeSvg';
import { useSwipe } from '../ui/swipe';

export type SideMode = 'words' | 'file';
const PROP: Record<string, string> = { bg: 'Fill', fg: 'Label', color: 'Label', border: 'Border', radius: 'Radius', height: 'Height', 'padding-x': 'Padding', padding: 'Padding', type: 'Type', duration: 'Motion', shadow: 'Shadow', gap: 'Gap', size: 'Size' };
// the selected card reads paint first, then shape, then type and motion
const ROWS = ['Fill', 'Label', 'Border', 'Radius', 'Height', 'Padding', 'Gap', 'Size', 'Type', 'Shadow', 'Motion'];
const surface = (set: TokenSet) => ['color.surface.default', 'color.surface', 'color.bg.default', 'color.canvas'].map((n) => resolveCss(set, n)?.css).find(Boolean);
const statusTone = (s: string) => (s === 'approved' ? 'text-desk-ok' : s === 'in_review' ? 'text-desk-signal-text' : 'text-desk-muted');
const statusWord = (s: string) => ({ approved: 'Approved', in_review: 'In review', draft: 'Draft', deprecated: 'Deprecated' })[s] ?? s;

interface Props {
  design: Design;
  files: Record<string, string>;
  trees: Record<string, Tree>;
  name: string;
  onPick: (name: string) => void;
  onScreen: (id: string) => void;
  mode: SideMode;
  login?: string | undefined;
}

/** Components: every variant in every state, in both themes, beside the contract in words or as the file. */
export function Matrix({ design, files, trees, name, onPick, onScreen, mode, login }: Props) {
  const list = design.contracts.filter((x) => x.data && !x.inherited);
  const entry = list.find((x) => x.name === name) ?? list[0];
  const sets = useMemo(() => themeSets(design), [design]);
  const [sel, setSel] = useState<string>();
  const at = list.findIndex((x) => x === entry);
  const swipe = useSwipe('x', { left: () => list[at + 1] && onPick(list[at + 1]!.name), right: () => list[at - 1] && onPick(list[at - 1]!.name) });
  if (!entry) return <p className="p-6 text-desk-muted">No components yet.</p>;
  const c = entry.data!;
  const status = c.$extensions.designhub.status;
  const m0 = componentMatrix(c, sets[0]!.set);
  const variants = m0.variants.length ? m0.variants : [undefined];
  const pick = sel?.startsWith(`${c.name}|`) ? sel.split('|') : [c.name, sets[0]!.theme, variants[0] ?? '', m0.states.includes('hover') ? 'hover' : m0.states[0]!];
  const [, th, v, st] = pick as [string, string, string, string];
  const set = (sets.find((s) => s.theme === th) ?? sets[0]!).set;
  const rank = (p: string) => { const i = ROWS.indexOf(PROP[p] ?? p); return i < 0 ? ROWS.length : i; };
  const uses = componentMatrix(c, set).uses(v || undefined, st).toSorted((a, b) => rank(a.prop) - rank(b.prop));
  const by = c.$extensions.designhub.by;
  const usedOn = Object.entries(trees).filter(([, t]) => t.nodes.some((n) => n.kind === c.name)).map(([id]) => id);

  return (
    <div className="flex flex-wrap items-start gap-5 px-4 pt-2 pb-8">
      <nav aria-label="Components" className={`dh-rise flex max-w-54.5 flex-[1_1_198px] flex-col gap-0.5 p-2 ${bar} rounded-row max-md:max-w-none max-md:basis-full max-md:flex-row max-md:overflow-x-auto max-md:[&>span]:hidden`}>
        <span className="px-2.5 pt-2 pb-1.5 text-caption text-desk-muted">{list.length} components</span>
        {list.map((x) => (
          <button key={x.name} type="button" onClick={() => { onPick(x.name); setSel(undefined); }} aria-current={x.name === c.name || undefined}
            className={`flex shrink-0 items-center justify-between gap-2 rounded-tab px-2.5 py-2 text-left ${x.name === c.name ? 'bg-desk-raise' : 'hover:bg-desk-raise'}`}>
            <span className="font-mono">{x.name}</span><span className={`text-caption ${statusTone(x.data!.$extensions.designhub.status)}`}>{statusWord(x.data!.$extensions.designhub.status)}</span>
          </button>
        ))}
      </nav>

      <div className="dh-rise flex min-w-0 flex-[999_1_640px] flex-col gap-4" style={{ animationDelay: '.08s' }}>
        <div {...swipe.props} className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="m-0 font-mono text-name">{c.name}</h1>
          <span className="text-desk-muted">{c.description}</span>
          <span className={`ml-auto text-caption ${statusTone(status)}`}>{status === 'approved' ? `Approved by ${by === login ? 'you' : by ?? 'a reviewer'}` : statusWord(status)}</span>
        </div>
        {sets.map(({ theme, set: s }) => {
          const m = componentMatrix(c, s);
          return (
            <div key={theme} className="overflow-x-auto rounded-xl border border-desk-rule bg-desk-panel p-3.5">
              <div className="grid gap-2" style={{ gridTemplateColumns: `84px repeat(${m.states.length}, minmax(112px, 1fr))`, minWidth: 84 + m.states.length * 120 }}>
                <span className="self-end text-caption text-desk-muted capitalize">{theme || 'Default'}</span>
                {m.states.map((x) => <span key={x} className="font-mono text-code text-desk-muted">{x}</span>)}
                {variants.map((va) => (
                  <Fragment key={va ?? 'base'}>
                    <span className="self-center font-mono text-code">{va ?? c.name}</span>
                    {m.states.map((x) => {
                      const cell = m.cell(va, x);
                      const key = `${c.name}|${theme}|${va ?? ''}|${x}`;
                      const on = pick.join('|') === key;
                      return (
                        <button key={x} type="button" onClick={() => setSel(key)} aria-label={`${va ?? c.name}, ${x}, ${theme}`} aria-pressed={on} data-cell={on || undefined}
                          className={`flex h-17 items-center justify-center rounded-lg shadow-[inset_0_0_0_1px_var(--color-desk-rule)] ${on ? 'outline-2 outline-offset-3 outline-desk-signal' : ''}`} style={{ background: surface(s) }}>
                          <span style={cell.root}>
                            {cell.parts.map((p) => (
                              <span key={p.name} style={{ ...p.style, ...(cell.loading ? { visibility: 'hidden' } : {}) }}>
                                {p.name === 'icon' && design.icons[0] ? <SafeSvg svg={design.icons[0].svg} size={16} /> : p.name === 'label' ? 'Save' : p.name}
                              </span>
                            ))}
                            {cell.loading && <span aria-hidden className="dh-spinner absolute inset-0 m-auto size-3.5 rounded-full border-2 border-current border-r-transparent" style={{ color: cell.parts.find((p) => p.name === 'label')?.style.color }} />}
                          </span>
                        </button>
                      );
                    })}
                  </Fragment>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="dh-rise flex min-w-0 max-w-80 flex-[1_1_280px] flex-col gap-2.5 max-md:max-w-full" style={{ animationDelay: '.16s' }}>
        {mode === 'words' ? (
          <>
            <div className={`flex flex-col gap-2.5 p-3.5 ${card}`}>
              <span className="text-caption text-desk-muted">Selected</span>
              <span className="font-mono font-medium">{[v, st, th].filter(Boolean).join(', ')}</span>
              <div className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1.5 text-caption">
                {uses.map((u) => <Fragment key={u.key}><span className="text-desk-muted">{PROP[u.prop] ?? u.prop}</span><span className={mono}>{u.ref}{/^(\d|-)/.test(u.text) ? `, ${u.text.replace(/(\d)(px|ms)$/, '$1 $2')}` : ''}</span></Fragment>)}
              </div>
            </div>
            {!!c.rules?.length && (
              <div className={`flex flex-col gap-2 p-3.5 ${card}`}>
                <span className="text-caption text-desk-muted">Rules the agent follows</span>
                {c.rules.map((r) => <span key={r}>{r.endsWith('.') ? r : `${r}.`}</span>)}
                {c.a11y?.focusRing && <span>Focus ring uses <span className={mono}>{c.a11y.focusRing.slice(1, -1)}</span>.</span>}
              </div>
            )}
            <div className={`flex flex-col gap-2 p-3.5 ${card}`}>
              <span className="text-caption text-desk-muted">{usedOn.length ? `Used on ${usedOn.length} ${usedOn.length === 1 ? 'screen' : 'screens'}` : 'Not used on a screen yet'}</span>
              {usedOn.length > 0 && <div className="flex flex-wrap gap-1.5">{usedOn.map((id) => <button key={id} type="button" onClick={() => onScreen(id)} className={chip}>{id}</button>)}</div>}
              {c.impl && <span className="text-caption text-desk-muted">Built as <span className="font-mono">{c.impl}</span></span>}
            </div>
          </>
        ) : <ContractFile path={entry.path} text={files[entry.path] ?? ''} uses={uses} />}
      </div>
    </div>
  );
}

/** The contract as the agent wrote it, with the lines that style the selected cell lit. */
function ContractFile({ path, text, uses }: { path: string; text: string; uses: Use[] }) {
  const keys = new Set(uses.map((u) => `"${u.key}"`));
  const lines = text.replace(/\n$/, '').split('\n');
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { box.current?.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest' }); }, [text, uses]);
  return (
    <div className={`flex max-h-[calc(100dvh-7rem)] flex-col overflow-hidden ${card}`}>
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-desk-rule px-3.5"><span className={`min-w-0 truncate ${mono}`}>{path}</span><span className="ml-auto shrink-0 text-caption whitespace-nowrap text-desk-muted">{keys.size} {keys.size === 1 ? 'line styles' : 'lines style'} this cell</span></div>
      <div ref={box} className="overflow-auto py-2.5">
        {lines.map((l, i) => {
          const on = [...keys].some((k) => l.trimStart().startsWith(k));
          return <div key={i} data-on={on || undefined} className={`flex h-5.5 min-w-max items-center ${on ? 'bg-desk-raise shadow-[inset_2px_0_0_var(--color-desk-signal)]' : ''}`}>
            <span className={`w-9 shrink-0 pr-2.5 text-right text-desk-muted ${mono}`}>{i + 1}</span>
            <span className={`whitespace-pre ${mono}`}>{l}</span>
          </div>;
        })}
      </div>
    </div>
  );
}

