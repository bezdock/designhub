import { contrast as ratio, flattenFile, pairContrast, pairParts } from '@designhub/format/core';
import { Fragment, type ReactNode, useMemo, useState } from 'react';
import type { ScreenInfo } from '../lib/core';
import { type Design, hex, type ReviewItem, resolveCss, themeSets, type TokenSet } from '../lib/model';
import { textOf, type Tree } from '../lib/twin';
import { mono, Seg } from '../ui/Desk';
import { Guide, GuideBlock, type Theme } from '../ui/Guide';
import { SafeSvg } from '../ui/SafeSvg';
import { screenData } from './Twin';

const short = (n: string) => n.replace(/^color\./, '');
const refOf = (v: unknown) => (typeof v === 'string' && v.startsWith('{') ? v.slice(1, -1) : '');

interface Props {
  design: Design; files: Record<string, string>; trees: Record<string, Tree>; screens: ScreenInfo[];
  pending: ReviewItem[]; queued: Set<string>;
  onApprove: (items: ReviewItem[]) => void; onAsk: (item: ReviewItem) => void; can: boolean;
  phone: boolean; top: ReactNode;
}

interface Section { id: string; n: string; name: string; files: string[]; count: number; items: ReviewItem[] }

/** Global styles: the tokens every screen uses, as a style guide you scroll, each section approved on its own. */
export function StylesPage({ design, files, trees, screens, pending, queued, onApprove, onAsk, can, phone, top }: Props) {
  const [preview, setPreview] = useState<Theme>('dark');
  const sets = useMemo(() => themeSets(design), [design]);
  const set = (sets.find((s) => s.theme === preview) ?? sets[0]!).set;
  const all = useMemo(() => design.tokenFiles.flatMap((f) => flattenFile(f).map((t) => ({ ...t, file: f.path }))), [design]);
  const fileOf = (pred: (name: string) => boolean) => [...new Set(all.filter((t) => pred(t.name)).map((t) => t.file))];
  const roles = useMemo(() => rolesOf(design), [design]);
  const icons = design.icons.filter((i) => !i.inherited);
  const sections: Section[] = useMemo(() => {
    const mk = (id: string, n: string, name: string, f: string[], count: number): Section => ({ id, n, name, files: f, count, items: pending.filter((i) => (id === 'icons' ? i.kind === 'icon' : f.includes(i.path) && (i.kind === 'tokens' || i.kind === 'token'))) });
    const typeFiles = fileOf((n) => n.startsWith('type.'));
    return [
      mk('colour', '01', 'Colour', [...fileOf((n) => /^color\.[\w-]+\.\d+$/.test(n)), ...design.tokenFiles.filter((f) => f.theme).map((f) => f.path)], roles.length + all.filter((t) => /^color\.[\w-]+\.\d+$/.test(t.name)).length),
      mk('type', '02', 'Typography', typeFiles, all.filter((t) => t.type === 'typography').length),
      mk('icons', '03', 'Icons', icons.map((i) => i.path), icons.length),
      mk('space', '04', 'Space and radius', fileOf((n) => /^(space\.\d+|radius\.)/.test(n)), all.filter((t) => /^(space\.\d+|radius\.)/.test(t.name)).length),
      mk('motion', '05', 'Motion', fileOf((n) => n.startsWith('motion.')), all.filter((t) => /^motion\.(ease|transition)\./.test(t.name)).length),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, pending, roles, all]);

  const sectionStatus = (s: Section) => {
    const ss = s.id === 'icons' ? icons.map((i) => i.meta?.designhub.status ?? 'approved') : design.tokenFiles.filter((f) => s.files.includes(f.path)).map((f) => f.meta?.status ?? 'approved');
    const review = ss.filter((x) => x === 'in_review').length;
    return review ? { tone: 'signal' as const, text: s.id === 'icons' ? `${review} of ${ss.length} in review` : 'In review' } : { tone: 'ok' as const, text: 'Approved' };
  };
  const TITLE: Record<string, string> = { colour: 'Colour', type: 'Typography', icons: 'Icons', space: 'Space and radius', motion: 'Motion' };
  const LEAD: Record<string, string> = {
    colour: 'Raw steps on top, then the roles screens actually use. Every role is checked against the surface it sits on.',
    type: 'Every element a screen can set, from h1 to code, and the weights behind them. A dashed tag is a suggested token, not in the file yet.',
    icons: 'One set, drawn on a 24 by 24 grid. Tap an icon to open it in place: its sizes, where it is used, and how it looks in each colour role.',
    space: 'Spacing steps and corner radii, with what reads each one.',
    motion: 'Easing curves and the transitions every screen change uses.',
  };
  return (
    <Guide title="Global styles" where="design / tokens" phone={phone} top={top} preview={preview} onPreview={setPreview}
      lead="The tokens every screen uses, in plain words. Switch any section to File to see the file it comes from, and approve or ask for changes section by section."
      sections={sections.map((s) => ({ id: s.id, n: s.n, name: s.name, count: s.count, tone: sectionStatus(s).tone }))}>
      {sections.map((s) => (
        <GuideBlock key={s.id} id={s.id} title={TITLE[s.id]!} lead={LEAD[s.id]!} paths={s.files} files={files} status={sectionStatus(s)} items={s.items} queued={queued} can={can} onApprove={onApprove} onAsk={onAsk} phone={phone}
          where={s.id === 'icons' ? 'icons/*.svg' : [...new Set(s.files.map((f) => f.replace(/^design\//, '').replace(/^tokens\/themes\/.*/, 'themes/')))].join(', ')}>
          {s.id === 'colour' && <Colour design={design} all={all} roles={roles} set={set} preview={preview} />}
          {s.id === 'type' && <Type all={all} set={set} trees={trees} screens={screens} files={files} />}
          {s.id === 'icons' && <Icons icons={icons} trees={trees} roles={roles} preview={preview} phone={phone} />}
          {s.id === 'space' && <Space all={all} set={set} trees={trees} />}
          {s.id === 'motion' && <Motion all={all} set={set} />}
        </GuideBlock>
      ))}
    </Guide>
  );
}

const H = ({ t, s }: { t: string; s: string }) => <div className="mb-4 flex flex-wrap items-baseline gap-x-2.5 gap-y-1"><span className="font-semibold">{t}</span><span className="text-desk-muted">{s}</span></div>;

/** Colour roles: semantic colour tokens with their light and dark values. */
function rolesOf(design: Design) {
  const sets = themeSets(design);
  const byName = new Map<string, Partial<Record<Theme, { ref: string; css: string }>> & { desc?: string }>();
  for (const f of design.tokenFiles.filter((x) => x.theme)) {
    const set = sets.find((s) => s.theme === f.theme)?.set;
    if (!set) continue;
    for (const t of flattenFile(f)) {
      if (t.type !== 'color') continue;
      const e = byName.get(t.name) ?? {};
      e[f.theme as Theme] = { ref: short(refOf(t.value)), css: resolveCss(set, t.name)?.css ?? '' };
      if (t.description) e.desc = t.description;
      byName.set(t.name, e);
    }
  }
  return [...byName.entries()].map(([name, e]) => ({ name: short(name), light: e.light ?? e.dark!, dark: e.dark ?? e.light!, desc: e.desc }));
}
type Role = ReturnType<typeof rolesOf>[number];
type Flat = ReturnType<typeof flattenFile>[number] & { file: string };

function Colour({ design, all, roles, set, preview }: { design: Design; all: Flat[]; roles: Role[]; set: TokenSet; preview: Theme }) {
  const ramps = useMemo(() => {
    const m = new Map<string, { step: string; css: string; hex: string; desc?: string | undefined }[]>();
    for (const t of all) {
      const g = /^color\.([\w-]+)\.(\d+)$/.exec(t.name);
      if (!g) continue;
      const r = resolveCss(set, t.name);
      m.set(g[1]!, [...(m.get(g[1]!) ?? []), { step: g[2]!, css: r?.css ?? '', hex: (() => { try { return hex(t.value) ?? ''; } catch { return ''; } })(), desc: t.description }]);
    }
    return [...m.entries()].map(([k, v]) => [k, v.toSorted((a, b) => Number(b.step) - Number(a.step))] as const);
  }, [all, set]);
  const most = Math.max(...ramps.map(([, v]) => v.length), 1);
  // a step's label is set in the palette's darkest or lightest step, whichever reads better on it
  const ink = useMemo(() => {
    const all = ramps.flatMap(([, v]) => v).filter((x) => x.hex);
    const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b) => [a, b] as const));
    return pairs.length ? pairs.reduce((m, p) => (ratio(p[0].hex, p[1].hex).wcag > ratio(m[0].hex, m[1].hex).wcag ? p : m)) : undefined;
  }, [ramps]);
  const on = (h: string) => (ink && h ? ink.reduce((a, b) => (ratio(b.hex, h).wcag > ratio(a.hex, h).wcag ? b : a)).css : undefined);
  const pairs = useMemo(() => design.tokenFiles.flatMap((f) => f.meta?.pairs ?? []), [design]);
  const sets = themeSets(design);
  const contrast = (role: string, theme: Theme) => {
    const p = pairs.find((x) => pairParts(x).fg === `color.${role}`) ?? pairs.find((x) => pairParts(x).bg === `color.${role}`);
    const s = sets.find((x) => x.theme === theme)?.set;
    if (!p || !s) return undefined;
    try { const c = pairContrast(s, p); return c ? { text: c.wcag ? `${Number(c.wcag).toFixed(1).replace(/\.0$/, '')} to 1` : 'decorative', ok: c.ok } : undefined; } catch { return undefined; }
  };
  return (
    <>
      <H t="Palette" s="Raw steps. Screens never use these directly; roles point at them." />
      <div className="flex flex-col gap-3">
        {ramps.map(([name, steps]) => (
          <div key={name} className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-4 lg:grid-cols-[64px_minmax(0,1fr)_200px]">
            <span className={`text-desk-muted ${mono}`}>{name}</span>
            <div className="flex overflow-hidden rounded-xl" style={{ width: `${(steps.length / most) * 100}%` }}>
              {steps.map((s) => {
                return <div key={s.step} className="flex h-[66px] min-w-0 flex-1 flex-col justify-end gap-0.5 px-2.5 pb-2" style={{ background: s.css, color: on(s.hex) }}>
                  <span className="text-caption font-semibold">{s.step}</span><span className={`truncate text-micro opacity-80 ${mono}`}>{s.hex}</span>
                </div>;
              })}
            </div>
            <span className="text-desk-muted max-lg:hidden">{steps.find((x) => x.desc)?.desc ?? ''}</span>
          </div>
        ))}
      </div>
      <div className="mt-8"><H t="Roles" s="What screens use. Each role has a light and a dark value." /></div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[640px] grid-cols-[1.3fr_1fr_1fr_0.8fr_1.5fr] text-body-sm [&>span]:flex [&>span]:items-center">
          {['Role', 'Light', 'Dark', `Contrast, ${preview}`, 'Used for'].map((h) => <span key={h} className="border-b border-desk-rule pb-2 text-caption text-desk-muted">{h}</span>)}
          {roles.map((r) => {
            const c = contrast(r.name, preview);
            return (
              <Fragment key={r.name}>
                <span className={`border-b border-desk-rule py-2.5 ${mono}`}>{r.name}</span>
                {[r.light, r.dark].map((x, i) => <span key={i} className="flex items-center gap-2 border-b border-desk-rule py-2.5"><span className="size-5 shrink-0 rounded-md shadow-[inset_0_0_0_1px_var(--color-desk-rule)]" style={{ background: x.css }} /><span className={`text-desk-muted ${mono}`}>{x.ref}</span></span>)}
                <span className={`border-b border-desk-rule py-2.5 ${c && !c.ok ? 'text-desk-no' : 'text-desk-muted'}`}>{c?.text ?? ''}</span>
                <span className="border-b border-desk-rule py-2.5">{r.desc ?? ''}</span>
              </Fragment>
            );
          })}
        </div>
      </div>
    </>
  );
}

interface TypeRow { el: string; token: string; size: number; lh: number; weight: number; css: string; suggested: boolean; caps?: boolean; family: string }
/** Elements a screen can set, the token each reads, and a suggestion where the file has none. */
const ELEMENTS: { el: string; want: string[]; make?: (s: (n: string) => TypeRow | undefined) => Omit<TypeRow, 'el' | 'css' | 'suggested' | 'family'> | undefined }[] = [
  { el: 'h1', want: ['type.heading.xl'], make: (s) => { const b = s('type.heading.lg'); return b && { token: 'heading.xl', size: Math.round(b.size * 1.28), lh: 1.15, weight: 700 }; } },
  { el: 'h2', want: ['type.heading.lg'] },
  { el: 'h3', want: ['type.heading.md'] },
  { el: 'h4', want: ['type.heading.sm'], make: (s) => { const b = s('type.heading.md'); return b && { token: 'heading.sm', size: Math.round(b.size * 0.9), lh: 1.35, weight: b.weight }; } },
  { el: 'h5', want: ['type.heading.xs'], make: (s) => { const b = s('type.body.md'); return b && { token: 'heading.xs', size: b.size, lh: 1.4, weight: 600 }; } },
  { el: 'h6', want: ['type.overline'], make: () => ({ token: 'overline', size: 12, lh: 1.4, weight: 600, caps: true }) },
  { el: 'p', want: ['type.body.md'] },
  { el: 'small', want: ['type.body.sm'] },
  { el: 'caption', want: ['type.caption'], make: (s) => { const b = s('type.body.sm'); return b && { token: 'caption', size: b.size - 2, lh: 1.4, weight: 400 }; } },
  { el: 'label', want: ['type.label.md'] },
  { el: 'code', want: ['type.figure.md', 'type.code'] },
];

function Type({ all, set, trees, screens, files }: { all: Flat[]; set: TokenSet; trees: Record<string, Tree>; screens: ScreenInfo[]; files: Record<string, string> }) {
  const ink = resolveCss(set, 'color.text.default')?.css, muted = resolveCss(set, 'color.text.muted')?.css, link = resolveCss(set, 'color.action.primary')?.css, bg = resolveCss(set, 'color.surface.default')?.css;
  const tok = (name: string): TypeRow | undefined => {
    const t = all.find((x) => x.name === name && x.type === 'typography');
    if (!t) return undefined;
    const v = t.value as { fontSize?: { value: number }; fontWeight?: number; lineHeight?: number };
    return { el: '', token: name.slice(5), size: v.fontSize?.value ?? 16, lh: v.lineHeight ?? 1.4, weight: v.fontWeight ?? 400, css: resolveCss(set, name)?.css ?? '', suggested: false, family: '' };
  };
  const sans = (resolveCss(set, 'type.family.sans')?.css ?? 'system-ui');
  const monoF = (resolveCss(set, 'type.family.mono')?.css ?? 'ui-monospace');
  const rows = ELEMENTS.map((e): TypeRow | undefined => {
    const real = e.want.map(tok).find(Boolean);
    if (real) return { ...real, el: e.el };
    const sug = e.make?.(tok);
    return sug && { ...sug, el: e.el, suggested: true, css: `${sug.weight} ${sug.size}px/${sug.lh} ${sans}`, family: sans };
  }).filter((x): x is TypeRow => !!x);
  // samples from the screens themselves: titles for headings, the longest line for a paragraph
  const texts = useMemo(() => {
    const out: { type: string; text: string }[] = [];
    for (const s of screens) for (const n of trees[s.id]?.nodes ?? []) {
      const tx = textOf(n, screenData(files, s.id));
      const ty = n.args.find((a) => a.startsWith('type.')) ?? (n.kind === 'button' ? 'type.label.md' : '');
      if (tx && !tx.startsWith('the ') && ty) out.push({ type: ty, text: tx });
    }
    return out;
  }, [screens, trees, files]);
  const titles = [...new Set(screens.filter((s) => s.platforms.some((p) => p !== 'web')).map((s) => s.title).filter((t): t is string => !!t))];
  const used = new Set<string>();
  const take = (xs: string[]) => { const t = xs.find((x) => !used.has(x)); if (t) used.add(t); return t; };
  const byType = (t: string) => texts.filter((x) => x.type === `type.${t}`).map((x) => x.text);
  const sample = (r: TypeRow): ReactNode => {
    const body = texts.filter((x) => x.type.startsWith('type.body')).map((x) => x.text).toSorted((a, b) => b.length - a.length);
    switch (r.el) {
      case 'h1': return take(titles.map((t) => `${t}`).toSorted((a, b) => b.length - a.length)) ?? 'Heading one';
      case 'h2': return take([...byType('heading.lg'), ...titles]) ?? 'Heading two';
      case 'h3': return take([...byType('heading.md'), ...titles]) ?? 'Heading three';
      case 'h4': case 'h5': return take(titles) ?? 'Heading';
      case 'h6': return (take(texts.filter((x) => x.text.length < 12).map((x) => x.text)) ?? 'Overline').toUpperCase();
      case 'p': return take(body) ?? 'A paragraph of body text.';
      case 'small': return take(byType('body.sm')) ?? 'Small text';
      case 'caption': return take(texts.filter((x) => x.text.length < 30).map((x) => x.text)) ?? 'Caption';
      case 'label': return take(byType('label.md')) ?? 'Label';
      case 'code': return fig.join('  ') || '0123456789';
      default: return '';
    }
  };
  const weights = [...new Set(rows.map((r) => r.weight))].toSorted((a, b) => a - b);
  const NAMES: Record<number, string> = { 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold' };
  const families = all.filter((t) => t.name.startsWith('type.family.'));
  // amounts as the app shows them, from the fixtures the screens render with
  const fig = useMemo(() => [...new Set(Object.entries(files).filter(([p]) => p.startsWith('design/fixtures/')).flatMap(([, t]) => t.match(/[€$£¥₹]\s?\d[\d,]*\.\d{2}/g) ?? []))].slice(0, 3), [files]);
  return (
    <>
      <H t="Elements" s="Headings h1 to h6, then text. A dashed tag is a suggested token, not in the file yet." />
      <div className="rounded-2xl px-5 py-2" style={{ background: bg, color: ink }}>
        {rows.map((r) => (
          <div key={r.el} className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-4 border-b py-3 last:border-0 md:grid-cols-[64px_minmax(0,1fr)_280px]" style={{ borderColor: `color-mix(in oklch, ${ink} 10%, transparent)` }}>
            <span className="w-fit rounded-md border px-1.5 font-mono text-code" style={{ borderColor: `color-mix(in oklch, ${ink} 18%, transparent)`, color: muted }}>{r.el}</span>
            <span className={`min-w-0 ${r.el === 'p' ? '' : 'truncate'}`} style={{ font: r.el === 'code' ? `${r.weight} ${r.size}px/${r.lh} ${monoF}` : r.css, ...(r.caps ? { letterSpacing: '0.08em' } : {}), fontVariantNumeric: r.el === 'code' ? 'tabular-nums' : undefined }}>{sample(r)}</span>
            <span className="flex flex-wrap items-center gap-2 font-mono text-code max-md:col-start-2" style={{ color: muted }}>
              <span style={{ color: ink }}>{r.token}</span>{r.size} / {r.lh}, {r.weight}
              {r.suggested && <span className="rounded-full border border-dashed px-1.5 text-micro" style={{ borderColor: muted }}>suggested</span>}
            </span>
          </div>
        ))}
        <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-4 py-3 md:grid-cols-[64px_minmax(0,1fr)_280px]">
          <span className="w-fit rounded-md border px-1.5 font-mono text-code" style={{ borderColor: `color-mix(in oklch, ${ink} 18%, transparent)`, color: muted }}>span</span>
          <span style={{ font: rows.find((x) => x.el === 'p')?.css }}>{texts.find((x) => x.type === 'type.body.sm')?.text ?? 'Inline text'}{fig[0] && <> for <span style={{ font: `400 1em ${monoF}` }}>{fig[0]}</span></>}, <em>inline</em> and <span style={{ color: link, textDecoration: 'underline' }}>linked</span></span>
          <span className="font-mono text-code max-md:col-start-2" style={{ color: muted }}><span style={{ color: ink }}>inherits</span> its paragraph</span>
        </div>
      </div>
      <div className="mt-8"><H t="Weights and italics" s="Each weight upright and italic, with the elements that use it." /></div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        {[...weights, ...(weights.includes(700) ? [] : [700])].map((w) => {
          const users = rows.filter((r) => r.weight === w);
          const sug = !users.length || users.every((r) => r.suggested);
          return (
            <div key={w} className={`flex flex-col gap-1 rounded-2xl border p-4 ${sug ? 'border-dashed border-desk-wire' : 'border-desk-rule'}`} style={{ fontFamily: sans }}>
              <span className="text-brand leading-none" style={{ fontWeight: w }}>Ag <i>Ag</i></span>
              <span className="mt-2 font-semibold">{NAMES[w] ?? 'Weight'} {w}</span>
              <span className="text-caption text-desk-muted">{users.length ? users.map((u) => u.el).join(', ') : 'not used yet'}{sug ? ', suggested' : ''}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-8"><H t="Families" s={`${families.length} ${families.length === 1 ? 'family' : 'families'}, set in type.family.`} /></div>
      <div className="grid gap-3 md:grid-cols-2">
        {families.map((f) => {
          const css = resolveCss(set, f.name)?.css ?? '';
          const isMono = f.name.endsWith('mono');
          return <div key={f.name} className="flex flex-col gap-2 rounded-2xl border border-desk-rule p-5">
            <span className="text-figure-lg font-normal" style={{ fontFamily: css, fontVariantNumeric: 'tabular-nums' }}>{isMono ? (fig.slice(0, 2).join('  ') || '0123456789') : 'Aa Bb Cc 123'}</span>
            <span className="text-caption text-desk-muted">{css.split(',')[0]!.replace(/"/g, '')}, {f.name}</span>
          </div>;
        })}
      </div>
    </>
  );
}

function Icons({ icons, trees, roles, preview, phone }: { icons: Design['icons']; trees: Record<string, Tree>; roles: Role[]; preview: Theme; phone: boolean }) {
  const [open, setOpen] = useState<string>();
  const [fill, setFill] = useState(false);
  const cols = phone ? 4 : 7;
  const span = phone ? 4 : 4;
  const at = icons.findIndex((i) => i.name === open);
  // the open icon takes a 4 by 2 block starting at its own column, pulled left if it would run off the row
  const col = at < 0 ? 0 : Math.min(at % cols, cols - span);
  const row = at < 0 ? 0 : Math.floor(at / cols);
  const role = (n: string) => roles.find((r) => r.name === n)?.[preview].css;
  const uses = (name: string) => Object.entries(trees).filter(([, t]) => t.nodes.some((n) => n.args.includes(`icon=${name}`))).map(([id]) => id);
  const cur = icons[at];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="font-semibold">{icons.length} icons</span><span className="text-desk-muted">{cur ? `Tap ${cur.name} again to close it.` : 'Tap one to open it.'}</span>
        <div className="flex-1" />
        <Seg label="Icon style" items={[{ id: 'outline', label: 'Outline' }, { id: 'fill', label: 'Fill' }]} value={fill ? 'fill' : 'outline'} onChange={(v) => setFill(v === 'fill')} />
      </div>
      <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: phone ? 92 : 102, gridAutoFlow: 'dense' }}>
        {icons.map((ic, i) => {
          const st = ic.meta?.designhub.status ?? 'approved';
          const isOpen = i === at;
          return (
            <button key={ic.name} type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? undefined : ic.name)}
              className={`relative flex flex-col items-center justify-center gap-2.5 rounded-2xl border text-left transition-colors ${isOpen ? 'border-desk-ink bg-desk-raise' : 'border-desk-rule hover:border-desk-wire'}`}
              style={isOpen ? { gridColumn: `${col + 1} / span ${span}`, gridRow: `${row + 1} / span ${phone ? 4 : 2}` } : undefined}>
              <span aria-hidden className={`absolute top-2.5 right-2.5 size-1.5 rounded-full ${st === 'in_review' ? 'bg-desk-signal' : 'bg-desk-ok'}`} />
              {isOpen && cur ? (
                <span className={`flex size-full gap-5 p-4 ${phone ? 'flex-col' : ''}`}>
                  <span className="dh-icon-grid flex aspect-square h-full max-h-44 shrink-0 items-center justify-center rounded-xl border border-desk-rule"><Glyph svg={ic.svg} size={phone ? 64 : 72} fill={fill} /></span>
                  <span className="flex min-w-0 flex-col gap-3">
                    <span className="flex flex-wrap items-baseline gap-2"><span className="font-semibold">{ic.name}</span><span className={st === 'in_review' ? 'text-desk-signal-text' : 'text-desk-ok'}>{st === 'in_review' ? 'in review' : 'approved'}</span><span className="text-desk-muted">{fill ? 'fill, a suggestion' : 'outline'}</span></span>
                    <span className="flex items-end gap-4">{[16, 20, 24, 32].map((s) => <span key={s} className="flex flex-col items-center gap-1"><Glyph svg={ic.svg} size={s} fill={fill} /><span className="text-micro text-desk-muted">{s}</span></span>)}</span>
                    <span className="text-desk-muted">{uses(ic.name).length ? `Used on ${uses(ic.name).join(', ')}.` : 'Not used on a screen yet.'}</span>
                    <span className="flex flex-wrap gap-2">{[['text', 'text.default'], ['muted', 'text.muted'], ['action', 'action.primary'], ['on action', 'text.on-action'], ['danger', 'danger']].map(([label, r]) => (
                      <span key={label} className="flex flex-col items-center gap-1">
                        <span className="flex size-9 items-center justify-center rounded-lg border border-desk-rule" style={{ color: role(r!), background: r === 'text.on-action' ? role('action.primary') : role('surface.default') }}><Glyph svg={ic.svg} size={18} fill={fill} /></span>
                        <span className="text-micro text-desk-muted">{label}</span>
                      </span>
                    ))}</span>
                  </span>
                </span>
              ) : (
                <><Glyph svg={ic.svg} size={22} fill={fill} /><span className={`text-desk-muted ${mono}`}>{ic.name}</span></>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** An icon from the repo, outline as drawn or filled as a suggestion: solid shapes with the detail knocked out. */
function Glyph({ svg, size, fill }: { svg: string; size: number; fill: boolean }) {
  return <span className={fill ? 'dh-glyph-fill' : ''} style={{ display: 'inline-flex' }}><SafeSvg svg={svg} size={size} /></span>;
}

function Space({ all, set, trees }: { all: Flat[]; set: TokenSet; trees: Record<string, Tree> }) {
  const steps = all.filter((t) => /^space\.\d+$/.test(t.name)).map((t) => ({ name: t.name, px: parseFloat(resolveCss(set, t.name)?.text ?? '0') }));
  const aliases = (name: string) => all.filter((t) => refOf(t.value) === name).map((t) => t.description ?? t.name.split('.').slice(1).join('.'));
  const inScreens = (name: string) => Object.values(trees).reduce((n, t) => n + t.nodes.filter((x) => x.args.some((a) => a.endsWith(`=${name}`))).length, 0);
  const radii = all.filter((t) => /^radius\./.test(t.name) && !refOf(t.value)).map((t) => ({ name: t.name, text: resolveCss(set, t.name)?.text ?? '', px: parseFloat(resolveCss(set, t.name)?.text ?? '0'), by: all.filter((x) => refOf(x.value) === t.name).map((x) => x.description ?? x.name.slice(7)) }));
  return (
    <>
      <H t="Space" s="Bars drawn five times larger." />
      <div className="flex flex-col">
        {steps.map((s) => {
          const a = aliases(s.name), n = inScreens(s.name);
          return <div key={s.name} className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-4 border-b border-desk-rule py-2.5 md:grid-cols-[90px_220px_minmax(0,1fr)]">
            <span className={mono}>{s.name}</span>
            <span className="flex items-center gap-2"><span className="h-3 rounded-sm bg-desk-ok/70" style={{ width: s.px * 5 }} /><span className={`text-desk-muted ${mono}`}>{s.px} px</span></span>
            <span className="text-desk-muted max-md:col-span-2">{[...a, ...(n ? [`set ${n} ${n === 1 ? 'time' : 'times'} on screens`] : [])].join(', ') || 'Not used yet'}</span>
          </div>;
        })}
      </div>
      <div className="mt-8"><H t="Radius" s="Corners for controls, cards and pills." /></div>
      <div className="flex flex-wrap gap-4">
        {radii.map((r) => (
          <div key={r.name} className="flex w-32 flex-col gap-1.5">
            <span className="h-16 border-[1.5px] border-desk-wire bg-desk-raise" style={{ borderRadius: Math.min(r.px, 32) }} />
            <span className={mono}>{r.name}</span>
            <span className="text-caption text-desk-muted">{r.px >= 999 ? 'pill' : r.text}{r.by.length ? `. ${r.by.join(', ')}` : ''}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function Motion({ all, set }: { all: Flat[]; set: TokenSet }) {
  const eases = all.filter((t) => /^motion\.ease\./.test(t.name) && Array.isArray(t.value)).map((t) => ({ name: t.name.slice(7), v: t.value as number[] }));
  const main = eases.find((e) => e.name.endsWith('standard')) ?? eases[0];
  const trans = all.filter((t) => /^motion\.transition\./.test(t.name)).map((t) => {
    const v = t.value as { duration?: string; timingFunction?: string };
    const d = v.duration ? resolveCss(set, refOf(v.duration))?.text ?? '' : '';
    const e = v.timingFunction ? resolveCss(set, refOf(v.timingFunction))?.css ?? 'ease' : 'ease';
    return { name: t.name.slice(7), dur: d, ms: parseFloat(d) || 200, ease: e, desc: t.description ?? '' };
  });
  const kind = (n: string) => (/push|enter/.test(n) ? 'push' : /pop|back/.test(n) ? 'pop' : /sheet/.test(n) ? 'sheet' : 'fade');
  return (
    <>
      <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
        {main && (
          <div className="flex flex-col gap-3 rounded-2xl border border-desk-rule p-5">
            <svg viewBox="-8 -8 136 136" className="w-full max-w-48" aria-label={`${main.name} curve`}>
              <path d="M0 120 L0 0 M0 120 L120 120" className="stroke-desk-rule" fill="none" />
              <path d={`M0 120 C ${main.v[0]! * 120} ${120 - main.v[1]! * 120}, ${main.v[2]! * 120} ${120 - main.v[3]! * 120}, 120 0`} className="stroke-desk-ink" fill="none" strokeWidth="2.5" />
              <circle cx={main.v[0]! * 120} cy={120 - main.v[1]! * 120} r="3" className="fill-desk-wire" /><circle cx={main.v[2]! * 120} cy={120 - main.v[3]! * 120} r="3" className="fill-desk-wire" />
            </svg>
            <span className={mono}>{main.name}<br />{main.v.join(', ')}</span>
            <span className="text-desk-muted">{eases.filter((e) => e !== main).map((e) => `${e.name}, ${e.v.join(', ')}`).join('. ') || 'The only curve.'}</span>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {trans.map((t) => (
            <div key={t.name} className="flex flex-col overflow-hidden rounded-2xl border border-desk-rule">
              <div className="relative flex h-20 items-center justify-center overflow-hidden bg-desk-raise">
                <span className={`dh-demo-${kind(t.name)} rounded-lg bg-desk-ok/80 px-3.5 py-2 font-semibold text-desk-bg`} style={{ animationDuration: `${t.ms * 4 + 1600}ms`, animationTimingFunction: t.ease }}>{t.name.split('.').pop()}</span>
              </div>
              <div className="flex flex-col gap-1 p-3.5"><span className={mono}>{t.name}, {t.dur.replace(/(\d)ms$/, '$1 ms')}</span><span className="text-desk-muted">{t.desc}</span></div>
            </div>
          ))}
        </div>
      </div>
      <p className="m-0 mt-4 text-caption text-desk-muted">Slowed down here so you can see them. With reduced motion, the app swaps push, pop and sheet for a fade.</p>
    </>
  );
}

