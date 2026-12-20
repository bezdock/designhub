import { flattenFile, pairContrast, pairParts } from '@designhub/format/core';
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { colorsOf } from '../lib/journey';
import { type Design, resolveCss, themeSets } from '../lib/model';
import { textOf, type Tree } from '../lib/twin';
import { card, chip, mono } from '../ui/Desk';
import type { SideMode } from './Matrix';
import { screenData } from './Twin';

const short = (n: string) => n.replace(/^color\./, '');
const ref = (v: unknown) => (typeof v === 'string' && v.startsWith('{') ? short(v.slice(1, -1)) : '');
const px = (t: string) => t.replace(/(\d)(px|ms)$/, '$1 $2');

interface Props {
  design: Design;
  files: Record<string, string>;
  trees: Record<string, Tree>;
  /** screens that belong to the app (not web-only pages), for samples and reach */
  app: string[];
  role: string | undefined;
  onRole: (r: string) => void;
  onScreen: (id: string) => void;
  mode: SideMode;
  phone?: boolean;
}

/** Everything one color role reaches: components, screens, and the contrast of the pairs it is in. */
export function useReach(design: Design, trees: Record<string, Tree>, app: string[], role: string) {
  return useMemo(() => {
    const contracts = Object.fromEntries(design.contracts.flatMap((c) => (c.data ? [[c.name, c.data as { tokens?: Record<string, string> }]] : [])));
    const comps = new Set<string>();
    for (const c of design.contracts) {
      if (!c.data) continue;
      for (const [k, v] of Object.entries(c.data.tokens)) if (v === `{color.${role}}`) { const variant = k.split('.').length > 2 ? k.split('.')[0] : undefined; comps.add(variant ? `${c.name}.${variant}` : c.name); }
    }
    const screens = app.filter((id) => trees[id]?.nodes.some((n) => colorsOf(n, contracts).includes(role)));
    const pairs = themeSets(design).flatMap(({ theme, set }) => design.tokenFiles.flatMap((f) => f.meta?.pairs ?? []).flatMap((p) => {
      const { fg, bg } = pairParts(p);
      if (fg !== `color.${role}` && bg !== `color.${role}`) return [];
      try { const c = pairContrast(set, p); return c ? [{ label: `${fg === `color.${role}` ? `On ${short(bg)}` : 'Label on it'}, ${theme}`, wcag: c.wcag, ok: c.ok }] : []; } catch { return []; }
    }));
    // simplify the component names: button.primary and cta both reach it
    return { comps: [...comps].map((c) => (c.endsWith('.primary') && !c.startsWith('button') ? c.split('.')[0]! : c)), screens, pairs };
  }, [design, trees, app, role]);
}

/** Color roles: semantic color tokens, with their light and dark aliases. */
export function rolesOf(design: Design) {
  const byTheme = new Map<string, Map<string, { ref: string; css: string }>>();
  const sets = themeSets(design);
  for (const f of design.tokenFiles.filter((x) => x.theme)) {
    const set = sets.find((s) => s.theme === f.theme)?.set;
    for (const t of flattenFile(f)) {
      if (t.type !== 'color' || !set) continue;
      if (!byTheme.has(t.name)) byTheme.set(t.name, new Map());
      byTheme.get(t.name)!.set(f.theme!, { ref: ref(t.value), css: resolveCss(set, t.name)?.css ?? '' });
    }
  }
  return [...byTheme.entries()].map(([name, m]) => ({ name: short(name), light: m.get('light') ?? m.values().next().value!, dark: m.get('dark') ?? m.values().next().value! }));
}

export function Palette({ design, files, trees, app, role, onRole, onScreen, mode }: Props) {
  const roles = useMemo(() => rolesOf(design), [design]);
  const cur = roles.find((r) => r.name === role) ?? roles.find((r) => r.name === 'action.primary') ?? roles[0];
  const sets = useMemo(() => themeSets(design), [design]);
  const light = (sets.find((s) => s.theme === 'light') ?? sets[0])!.set;
  const reach = useReach(design, trees, app, cur?.name ?? '');
  const all = useMemo(() => design.tokenFiles.filter((f) => !f.theme).flatMap((f) => flattenFile(f)), [design]);
  const ramps = useMemo(() => {
    const m = new Map<string, { step: string; css: string; name: string }[]>();
    for (const t of all) {
      const g = /^color\.([\w-]+)\.(\d+)$/.exec(t.name);
      if (!g) continue;
      if (!m.has(g[1]!)) m.set(g[1]!, []);
      m.get(g[1]!)!.push({ step: g[2]!, css: resolveCss(light, t.name)?.css ?? '', name: short(t.name) });
    }
    // darkest first, as the canvas reads a ramp
    return [...m.entries()].map(([k, v]) => [k, v.toSorted((a, b) => Number(b.step) - Number(a.step))] as const);
  }, [all, light]);
  // type tokens with a sample from the first screen that uses each
  const types = useMemo(() => {
    const sample = new Map<string, string>();
    for (const id of app) for (const n of trees[id]?.nodes ?? []) {
      const ty = n.args.find((a) => a.startsWith('type.'));
      const tx = textOf(n, screenData(files, id));
      if (ty && tx && !tx.startsWith('the ') && !sample.has(ty)) sample.set(ty, tx);
    }
    return all.filter((t) => t.type === 'typography' && sample.has(t.name)).map((t) => {
      const v = t.value as { fontSize?: { value: number }; fontWeight?: number };
      return { name: t.name.replace(/^type\./, ''), size: v.fontSize?.value ?? 0, css: resolveCss(light, t.name)?.css ?? '', sample: sample.get(t.name)! };
    }).sort((a, b) => b.size - a.size);
  }, [all, app, trees, files, light]);
  const family = /^[^,]*?(\d+px\/[\d.]+ )?"?([^",]+)/.exec(types[0]?.css ?? '')?.[2]?.replace(/^\d+ \d+px\/[\d.]+ /, '');
  const spaces = all.filter((t) => /^space\.\d+$/.test(t.name)).map((t) => ({ n: t.name, v: resolveCss(light, t.name)?.text ?? '' }));
  const radii = all.filter((t) => /^radius\./.test(t.name) && typeof t.value === 'string').map((t) => ({ n: t.name.slice(7), v: resolveCss(light, t.name)?.text ?? '' }));
  const motions = all.filter((t) => /^motion\.transition\./.test(t.name)).slice(0, 4).map((t) => {
    const v = t.value as { duration?: unknown; timingFunction?: unknown };
    const dur = typeof v.duration === 'string' ? resolveCss(light, v.duration.slice(1, -1))?.text : undefined;
    const easeRef = typeof v.timingFunction === 'string' ? v.timingFunction.slice(1, -1) : undefined;
    return { n: t.name.replace(/^motion\./, ''), dur: dur ?? '', ease: easeRef?.split('.').pop() ?? '', curve: easeRef ? resolveCss(light, easeRef)?.css ?? 'ease' : 'ease' };
  });
  const max = Math.max(...spaces.map((s) => parseFloat(s.v)), 1);

  return (
    <>
      <div className="flex flex-wrap items-start gap-5 px-4 pt-2 pb-5">
        <div className={`dh-rise flex max-w-82.5 flex-[1_1_290px] flex-col gap-3.5 rounded-xl border border-desk-rule bg-desk-panel p-3.5`}>
          <span className="text-caption text-desk-muted">Palette</span>
          {ramps.map(([name, steps]) => (
            <div key={name} className="flex flex-col gap-1.5">
              <span className={mono}>{name}</span>
              <div className="flex gap-1">
                {steps.map((s) => {
                  const on = cur && (cur.light.ref === s.name || cur.dark.ref === s.name);
                  return <div key={s.step} className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className={`h-8.5 rounded-xs shadow-[inset_0_0_0_1px_var(--color-desk-rule)] ${on ? 'outline-2 outline-offset-2 outline-desk-signal' : ''}`} style={{ background: s.css }} />
                    <span className="text-caption text-desk-muted">{s.step}</span>
                  </div>;
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="dh-rise flex min-w-0 flex-[999_1_438px] flex-col rounded-xl border border-desk-rule bg-desk-panel p-2" style={{ animationDelay: '.06s' }}>
          <div className="grid grid-cols-[minmax(150px,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 px-2.5 py-2 text-caption text-desk-muted"><span>Role</span><span>Light</span><span>Dark</span></div>
          {roles.map((r) => (
            <button key={r.name} type="button" onClick={() => onRole(r.name)} aria-pressed={r.name === cur?.name}
              className={`grid grid-cols-[minmax(150px,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 rounded-button px-2.5 py-2.25 text-left ${r.name === cur?.name ? 'bg-desk-raise shadow-[inset_0_0_0_1.5px_var(--color-desk-signal)]' : 'hover:bg-desk-raise'}`}>
              <span className={mono}>{r.name}</span>
              {[r.light, r.dark].map((x, i) => <span key={i} className="flex min-w-0 items-center gap-2"><span className="size-4.5 shrink-0 rounded-sm shadow-[inset_0_0_0_1px_var(--color-desk-rule)]" style={{ background: x.css }} /><span className={`truncate text-desk-muted ${mono}`}>{x.ref}</span></span>)}
            </button>
          ))}
        </div>

        <div className="dh-rise flex max-w-82.5 flex-[1_1_280px] flex-col gap-2.5" style={{ animationDelay: '.12s' }}>
          {cur && (mode === 'words' ? <Reach role={cur.name} reach={reach} onScreen={onScreen} /> : <TokenLines design={design} files={files} name={`color.${cur.name}`} />)}
        </div>
      </div>

      <div className="flex flex-wrap gap-5 px-4 pb-10">
        {types.length > 0 && (
          <div className="dh-rise flex flex-[2_1_450px] flex-col gap-2.5 rounded-xl border border-desk-rule bg-desk-panel p-3.5" style={{ animationDelay: '.18s' }}>
            <span className="text-caption text-desk-muted">Type{family ? `, ${family}` : ''}</span>
            {types.map((t) => (
              <div key={t.name} className="grid grid-cols-[140px_minmax(0,1fr)] items-baseline gap-3 border-t border-desk-rule py-1">
                <span className={`text-desk-muted ${mono}`}>{t.name} {t.size}</span>
                <span className="truncate whitespace-nowrap" style={{ font: t.css }}>{t.sample}</span>
              </div>
            ))}
          </div>
        )}
        <div className="dh-rise flex flex-[1_1_290px] flex-col gap-2 rounded-xl border border-desk-rule bg-desk-panel p-3.5" style={{ animationDelay: '.22s' }}>
          <span className="text-caption text-desk-muted">Space and radius</span>
          {spaces.map((s) => <div key={s.n} className="flex items-center gap-2.5"><span className={`w-14 ${mono}`}>{s.n}</span><span className="h-2.5 rounded-sm bg-desk-wire" style={{ width: (parseFloat(s.v) / max) * 128 }} /><span className="text-caption text-desk-muted">{px(s.v)}</span></div>)}
          <div className="flex gap-2.5 pt-1.5">{radii.map((r) => <div key={r.n} className="flex flex-col items-center gap-1"><span className="size-11 border-[1.5px] border-desk-ink" style={{ borderRadius: r.v }} /><span className="text-caption text-desk-muted">{r.n} {parseFloat(r.v)}</span></div>)}</div>
        </div>
        {motions.length > 0 && (
          <div className="dh-rise flex flex-[1_1_290px] flex-col gap-3 rounded-xl border border-desk-rule bg-desk-panel p-3.5" style={{ animationDelay: '.26s' }}>
            <span className="text-caption text-desk-muted">Motion</span>
            {motions.slice(0, 2).map((m) => (
              <div key={m.n} className="flex flex-col gap-1.5">
                <span className="flex justify-between"><span className={mono}>{m.n}</span><span className="text-caption text-desk-muted">{px(m.dur)}, {m.ease}</span></span>
                <div className="relative h-3.5 max-w-54 rounded-full bg-desk-raise shadow-[inset_0_0_0_1px_var(--color-desk-rule)]"><span className="dh-glide absolute top-0.5 left-0.5 size-2.5 rounded-full bg-desk-ink" style={{ animationDuration: `calc(${m.dur || '200ms'} * 6)`, animationTimingFunction: m.curve }} /></div>
              </div>
            ))}
            <span className="text-caption text-desk-muted">Each dot runs its token's curve, so you can feel the difference before approving it.</span>
          </div>
        )}
      </div>
    </>
  );
}

function Reach({ role, reach, onScreen }: { role: string; reach: ReturnType<typeof useReach>; onScreen: (id: string) => void }) {
  return (
    <div className={`flex flex-col gap-3 rounded-xl p-3.5 ${card}`}>
      <span className="text-caption text-desk-muted">Everything it reaches</span>
      <span className="font-mono font-medium">color.{role}</span>
      {reach.comps.length > 0 && <div className="flex flex-col gap-1.5"><span className="text-caption text-desk-muted">Components</span><div className="flex flex-wrap gap-1.5">{reach.comps.map((c) => <span key={c} className={chip}>{c}</span>)}</div></div>}
      <div className="flex flex-col gap-1.5"><span className="text-caption text-desk-muted">{reach.screens.length ? 'Screens' : 'No screen uses it yet'}</span>
        {reach.screens.length > 0 && <div className="flex flex-wrap gap-1.5">{reach.screens.map((id) => <button key={id} type="button" onClick={() => onScreen(id)} className={chip}>{id}</button>)}</div>}</div>
      {reach.pairs.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-desk-rule pt-2.5">
          <span className="text-caption text-desk-muted">Contrast</span>
          {reach.pairs.map((p) => <div key={p.label} className="flex justify-between gap-2"><span>{p.label}</span><span className={p.ok ? 'text-desk-ok' : 'text-desk-no'}>{p.wcag} to 1</span></div>)}
        </div>
      )}
    </div>
  );
}

/** The token's lines in every theme file, lit. */
function TokenLines({ design, files, name }: { design: Design; files: Record<string, string>; name: string }) {
  const leaf = name.split('.').pop()!;
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { box.current?.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest' }); }, [name]);
  const [open] = useState(() => design.tokenFiles.filter((f) => f.theme).map((f) => f.path));
  return (
    <div ref={box} className={`flex max-h-[calc(100dvh-7rem)] flex-col overflow-auto rounded-xl ${card}`}>
      {open.map((p) => {
        const lines = (files[p] ?? '').replace(/\n$/, '').split('\n');
        // the role's own block: its key line through the closing brace at the same indent
        const start = lines.findIndex((l, i) => l.trim() === `"${leaf}": {` && lines.slice(0, i).some((x) => x.trim() === `"${name.split('.')[1]}": {`));
        const indent = start >= 0 ? lines[start]!.search(/\S/) : -1;
        const end = start >= 0 ? lines.findIndex((l, i) => i > start && l.search(/\S/) === indent && l.trim().startsWith('}')) : -1;
        return (
          <Fragment key={p}>
            <div className="sticky top-0 flex h-11 shrink-0 items-center border-b border-desk-rule bg-desk-panel px-3.5"><span className={mono}>{p}</span></div>
            <div className="py-2.5">
              {lines.map((l, i) => {
                const on = start >= 0 && i >= start && i <= end;
                return <div key={i} data-on={on || undefined} className={`flex h-5.5 min-w-max items-center ${on ? 'bg-desk-raise shadow-[inset_2px_0_0_var(--color-desk-signal)]' : ''}`}><span className={`w-9 shrink-0 pr-2.5 text-right text-desk-muted ${mono}`}>{i + 1}</span><span className={`whitespace-pre ${mono}`}>{l}</span></div>;
              })}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
