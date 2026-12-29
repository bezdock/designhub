import { flattenFile, pairContrast, pairParts } from '@designhub/format/core';
import { type CSSProperties, type ReactNode, useMemo, useState } from 'react';
import type { ScreenInfo } from '../lib/core';
import { type Design, resolveCss, themeSets, type TokenSet } from '../lib/model';
import { textOf, type Tree } from '../lib/twin';
import { chip, mono } from '../ui/Desk';
import { Guide, GuideBlock, type Theme, usePreview } from '../ui/Guide';
import { SafeSvg } from '../ui/SafeSvg';
import { screenData } from './Twin';

/** brand.md as sections: "## Voice" -> lines. The H1 and first paragraph are the name and tagline. */
function brandOf(md: string) {
  const body = md.replace(/^---[\s\S]*?---\n/, '');
  const name = /^# (.+)$/m.exec(body)?.[1]?.trim() ?? '';
  const tagline = body.split(/\n## /)[0]!.split('\n').filter((l) => l && !l.startsWith('#')).join(' ').trim();
  const sections = new Map<string, string[]>();
  for (const block of body.split(/\n## /).slice(1)) {
    const [head, ...rest] = block.split('\n');
    sections.set(head!.trim().toLowerCase().replace(/['’]/g, ''), rest.map((l) => l.trim()).filter(Boolean));
  }
  const prose = (k: string) => (sections.get(k) ?? []).filter((l) => !l.startsWith('- ')).join(' ');
  const items = (k: string) => (sections.get(k) ?? []).filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  const voice = items('voice');
  return {
    name, tagline, metaphor: prose('metaphor'), audience: prose('audience'), voice: prose('voice'),
    say: voice.find((l) => /^say:/i.test(l))?.replace(/^say:\s*/i, ''), not: voice.find((l) => /^not:/i.test(l))?.replace(/^not:\s*/i, ''),
    // "One green action per view; warm clay only for focus." is two rules
    dos: items('do').flatMap(split), donts: items('dont').flatMap(split),
  };
}
const split = (r: string) => r.split(/;\s*/).map((x) => { const t = x.trim().replace(/\.$/, ''); return `${t.charAt(0).toUpperCase()}${t.slice(1)}.`; });
const statusOf = (md: string) => /^status:\s*(\w+)/m.exec(md)?.[1];
const statusChip = (s: string | undefined) => (s === 'approved' ? { tone: 'ok' as const, text: 'Approved' } : s === 'in_review' ? { tone: 'signal' as const, text: 'In review' } : s ? { tone: 'muted' as const, text: 'Draft' } : undefined);

interface Props { design: Design; files: Record<string, string>; base?: Record<string, string> | undefined; trees: Record<string, Tree>; screens: ScreenInfo[]; onScreen: (id: string) => void; phone: boolean; top: ReactNode }

/** Brand: who the app is, how it talks, its rules and guidelines, and what it is for, read from brand.md and brief.md. */
export function BrandPage({ design, files, base, trees, screens, onScreen, phone, top }: Props) {
  const md = files['design/brand.md'] ?? '';
  const brief = files['design/brief.md'] ?? '';
  const b = useMemo(() => brandOf(md), [md]);
  const [preview, setPreview] = usePreview();
  const sets = useMemo(() => themeSets(design), [design]);
  const setFor = (t: Theme) => (sets.find((s) => s.theme === t) ?? sets[0]!).set;
  const set = setFor(preview);
  const tok = (n: string, s: TokenSet = set) => resolveCss(s, n)?.css;
  const app = screens.filter((s) => s.platforms.some((p) => p !== 'web'));
  // the mark: the icon on the app's selected home tab
  const home = Object.values(trees).flatMap((t) => t.nodes).find((n) => n.kind === 'tab' && n.args.includes('selected'))?.args.find((a) => a.startsWith('icon='))?.slice(5);
  const icon = design.icons.find((i) => i.name === home) ?? design.icons[0];
  const stamp = /"([^"]+)"/.exec(b.metaphor)?.[1];
  const sans = tok('type.family.sans') ?? 'system-ui';
  const monoF = tok('type.family.mono') ?? 'ui-monospace';
  const fixtures = useMemo(() => Object.entries(files).filter(([p]) => p.startsWith('design/fixtures/')).map(([, t]) => t).join('\n'), [files]);
  const amounts = useMemo(() => [...new Set(fixtures.match(/[€$£¥₹]\s?\d[\d,]*\.\d{2}/g) ?? [])], [fixtures]);
  // a row from the app's sample data that carries the stamp's word, for the specimen
  const row = useMemo(() => {
    for (const s of app) {
      const d = screenData(files, s.id);
      for (const v of Object.values(d)) if (Array.isArray(v)) for (const r of v as Record<string, unknown>[]) {
        const vals = Object.values(r).filter((x): x is string => typeof x === 'string');
        if (stamp && vals.some((x) => x.toLowerCase() === stamp.toLowerCase())) return { title: vals[1] ?? vals[0]!, sub: vals[2] ?? '' };
      }
    }
    return undefined;
  }, [app, files, stamp]);
  const users = [...brief.matchAll(/^- u\d+: (.+)$/gm)].map((m) => m[1]!.trim());
  const goals = [...brief.matchAll(/^- (g\d+): (.+)$/gm)].map((m) => ({ id: m[1]!, text: m[2]!.trim(), screens: app.filter((s) => s.goal === m[1]).map((s) => s.id) }));
  const briefPart = (h: string) => brief.split(/\n## /).find((x) => x.toLowerCase().startsWith(h))?.split('\n').slice(1).map((l) => l.trim()).filter(Boolean) ?? [];
  const platforms = briefPart('platforms').join(' ');
  const constraints = briefPart('constraints').map((l) => l.replace(/^- /, ''));
  const tone = b.voice.split('.')[0]!.split(/,\s*|\s+and\s+/).map((w) => w.trim()).filter(Boolean);
  const toneRest = b.voice.split('.').slice(1).join('.').trim();

  // lines the app says today, from the screens; new or changed ones are marked
  const lines = useMemo(() => {
    const out: { where: string; text: string; changed: boolean }[] = [];
    const baseText = base ? Object.entries(base).filter(([p]) => /^design\/(screens|fixtures)\//.test(p)).map(([, t]) => t).join('\n') : undefined;
    for (const s of app) {
      const t = trees[s.id];
      for (const n of t?.nodes ?? []) {
        const say = textOf(n, screenData(files, s.id));
        if (!say || say.startsWith('the ') || say.split(' ').length < 4 || out.some((x) => x.text === say)) continue;
        const state = n.conds.find((c) => !c.startsWith('@')) ?? (t!.nodes.find((x) => x.path === n.path.split('/')[0] && x.id.startsWith('@'))?.id.slice(1));
        out.push({ where: state ? `${s.id}, ${state}` : s.id, text: say, changed: !!baseText && !baseText.includes(say) });
      }
    }
    return out.toSorted((a, c) => Number(c.changed) - Number(a.changed)).slice(0, 7);
  }, [app, trees, files, base]);

  const pairs = useMemo(() => design.tokenFiles.flatMap((f) => f.meta?.pairs ?? []), [design]);
  const allTokens = useMemo(() => design.tokenFiles.flatMap((f) => flattenFile(f)), [design]);
  const touch = allTokens.find((t) => /^size\.(touch|target\.min)$/.test(t.name));
  const trans = allTokens.filter((t) => t.name.startsWith('motion.transition.')).map((t) => t.name.split('.').pop()!);
  const fastMs = resolveCss(set, 'motion.duration.fast')?.text;
  const baseMs = resolveCss(set, 'motion.duration.base')?.text;

  const sections = [
    { id: 'identity', n: '01', name: 'Identity', count: 3 },
    { id: 'voice', n: '02', name: 'Voice', count: lines.length },
    { id: 'rules', n: '03', name: 'Rules', count: b.dos.length + b.donts.length },
    { id: 'guide', n: '04', name: 'Guidelines', count: 6 + pairs.length },
    { id: 'goals', n: '05', name: 'Goals', count: goals.length },
  ];
  const brandSt = statusChip(statusOf(md)), briefSt = statusChip(statusOf(brief));
  const tones = { ok: 'ok', signal: 'signal', muted: 'muted' } as const;
  const block = (id: string, title: string, lead: string, path: string, st: ReturnType<typeof statusChip>, children: ReactNode) => (
    <GuideBlock preview={preview} id={id} title={title} lead={lead} where={path} paths={[path]} files={files} status={st} items={[]} queued={new Set()} can={false} onApprove={() => undefined} onAsk={() => undefined} phone={phone}>{children}</GuideBlock>
  );
  const ink = tok('color.text.default'), muted = tok('color.text.muted'), paper = tok('color.surface.default'), action = tok('color.action.primary'), onAction = tok('color.text.on-action'), rule = tok('color.border.default');
  const Mark = ({ size, s = set }: { size: number; s?: TokenSet }) => (
    <span className="flex shrink-0 items-center justify-center" style={{ width: size, height: size, borderRadius: size * 0.26, background: tok('color.action.primary', s), color: tok('color.text.on-action', s) }}>{icon && <SafeSvg svg={icon.svg} size={Math.round(size * 0.5)} />}</span>
  );
  const Word = ({ size, s = set }: { size: number; s?: TokenSet }) => (
    <span className="flex items-center" style={{ gap: size * 0.3, fontFamily: sans, color: tok('color.text.default', s) }}><Mark size={size} s={s} /><span style={{ fontSize: size * 0.72, fontWeight: 600, letterSpacing: '-0.02em' }}>{b.name}</span></span>
  );
  const H = ({ t, s }: { t: string; s: string }) => <div className="mb-4 flex flex-wrap items-baseline gap-x-2.5 gap-y-1"><span className="font-semibold">{t}</span><span className="text-desk-muted">{s}</span></div>;
  const paperRules = { backgroundImage: `linear-gradient(to bottom, color-mix(in oklch, ${rule} 45%, transparent) 1px, transparent 1px)`, backgroundSize: '100% 40px' };

  return (
    <Guide title="Brand" where="design / brand.md, brief.md" phone={phone} top={top} preview={preview} onPreview={setPreview}
      lead={`Who ${b.name || 'the app'} is, how it talks and what it never does, read from brand.md and brief.md. Switch any section to File to see the lines it reads.`}
      sections={sections.map((s) => ({ ...s, tone: tones[(s.id === 'goals' ? briefSt : brandSt)?.tone ?? 'muted'] }))}>
      <div className="dh-rise relative -mt-6 overflow-hidden rounded-2xl border border-desk-rule" style={{ background: paper, color: ink, ...paperRules }}>
        <span aria-hidden className="absolute inset-y-0 left-6 w-px" style={{ background: `color-mix(in oklch, ${tok('color.danger')} 30%, transparent)` }} />
        <div className={`relative flex flex-col gap-5 ${phone ? 'p-6' : 'px-12 py-10'}`}>
          <Word size={phone ? 44 : 60} />
          <p className="m-0 max-w-[520px] text-lede" style={{ color: muted, fontFamily: sans }}>{b.tagline}</p>
          {row && (
            <div className="mt-2 flex max-w-[480px] items-center gap-4 border-y py-3" style={{ borderColor: rule, fontFamily: sans }}>
              <span className="flex flex-1 flex-col"><span>{row.title}</span><span className="text-caption" style={{ color: muted }}>{row.sub}</span></span>
              {stamp && <span className="dh-stamp rounded-md border-2 px-2.5 py-0.5 text-caption font-semibold tracking-[0.14em]" style={{ borderColor: action, color: action }}>{stamp.toUpperCase()}</span>}
            </div>
          )}
          {b.metaphor && <span className="self-end text-caption" style={{ color: muted }}>{b.metaphor.split(':')[0]}</span>}
        </div>
      </div>

      {block('identity', 'Identity', b.metaphor ? `The name, the mark and the one stamp. The metaphor is ${b.metaphor.charAt(0).toLowerCase()}${b.metaphor.slice(1)}` : 'The name, the mark and the stamp.', 'design/brand.md', brandSt, <>
        <H t="Wordmark" s="The name beside the mark, on paper and on ink." />
        <div className="grid gap-3 md:grid-cols-2">
          {(['light', 'dark'] as const).map((t) => { const s = setFor(t); return (
            <div key={t} className="flex h-40 flex-col justify-between rounded-2xl border border-desk-rule p-5" style={{ background: tok('color.surface.default', s) }}>
              <Word size={34} s={s} /><span className="text-caption" style={{ color: tok('color.text.muted', s) }}>On {t === 'light' ? 'paper' : 'ink'}, {flattenFile(design.tokenFiles.find((f) => f.theme === t) ?? design.tokenFiles[0]!).find((x) => x.name === 'color.surface.default')?.value?.toString().replace(/[{}]|color\./g, '')}</span>
            </div>); })}
        </div>
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div><H t="App icon" s="The mark on the action colour, at home screen, dock and tab size." />
            <div className="flex items-end gap-5">{[64, 32, 16].map((s) => <span key={s} className="flex flex-col items-center gap-2"><Mark size={s} /><span className="text-micro text-desk-muted">{s}</span></span>)}</div></div>
          {stamp && <div><H t={`${stamp.charAt(0).toUpperCase()}${stamp.slice(1)} stamp`} s="The one moment of colour, from the metaphor." />
            <div className="flex items-center gap-4"><span className="-rotate-4 rounded-lg border-[2.5px] px-4 py-1.5 text-stamp font-semibold tracking-[0.14em]" style={{ borderColor: action, color: action, fontFamily: sans }}>{stamp.toUpperCase()}</span><span className="-rotate-4 rounded-md border-2 px-2 py-0.5 text-caption font-semibold tracking-[0.14em]" style={{ borderColor: action, color: action }}>{stamp.toUpperCase()}</span></div></div>}
        </div>
        <div className="mt-6"><H t="Colour, in proportion" s="Paper and ink carry the page, the action colour is rare, focus is rarer." /></div>
        <div className="flex h-12 overflow-hidden rounded-xl border border-desk-rule font-mono text-code">
          {[['Paper', paper, ink, 50], ['Ink', ink, paper, 33], ['Action', action, onAction, 12], ['Focus', tok('color.focus'), onAction, 5]].map(([n, bg, fg, w]) => <span key={n as string} className="flex items-end overflow-hidden px-2.5 pb-1.5" style={{ width: `${w}%`, background: bg as string, color: fg as string }}>{(w as number) > 8 ? n : ''}</span>)}
        </div>
        <span className="mt-2 block text-caption text-desk-muted">A guide to how much of a screen each takes, suggested from the Do list. Not a measured rule.</span>
      </>)}

      {block('voice', 'Voice', `How ${b.name || 'the app'} talks, and who it talks to.`, 'design/brand.md', brandSt, <>
        <div className="grid gap-8 md:grid-cols-2">
          <div className="flex flex-col gap-3"><span className="text-caption text-desk-muted">Tone</span>
            <span className="text-brand" style={{ fontFamily: sans }}>{tone.map((w) => <span key={w} className="block">{w.charAt(0).toUpperCase()}{w.slice(1)}.</span>)}</span>
            <span>{toneRest}</span></div>
          <div className="flex flex-col gap-2"><span className="text-caption text-desk-muted">Who reads it</span>
            {[b.audience, ...users.slice(1)].filter(Boolean).map((u) => <span key={u} className="rounded-xl bg-desk-raise p-3.5">{u}</span>)}</div>
        </div>
        {(b.say || b.not) && <div className="mt-6 grid gap-3 md:grid-cols-2">
          {b.say && <div className="flex flex-col gap-2 rounded-2xl border border-desk-rule p-4"><span className="text-caption font-medium text-desk-ok">Say</span><span className="text-title font-normal" style={{ fontFamily: sans }}>{withFigures(b.say, monoF)}</span></div>}
          {b.not && <div className="flex flex-col gap-2 rounded-2xl border border-dashed border-desk-wire p-4"><span className="text-caption font-medium text-desk-no">Not</span><span className="text-title font-normal text-desk-muted line-through" style={{ fontFamily: sans }}>{b.not}</span></div>}
        </div>}
        {lines.length > 0 && <>
          <div className="mt-6"><H t="In the app today" s="Lines from the screen files, so you can hear the voice where it lives." /></div>
          {lines.map((l) => (
            <div key={l.text} className="grid grid-cols-[minmax(0,1fr)] gap-1 border-b border-desk-rule py-3 md:grid-cols-[150px_minmax(0,1fr)_220px] md:gap-4">
              <span className={`text-desk-muted ${mono}`}>{l.where}</span><span>{l.text}</span>
              <span className={`text-caption ${l.changed ? 'text-desk-signal-text' : 'text-desk-muted'}`}>{l.changed ? 'New or changed in this pull request.' : ''}</span>
            </div>
          ))}
        </>}
      </>)}

      {block('rules', 'Rules', 'What every screen keeps to, and what it never does. Each rule is drawn where it can be, so you can see it at a glance.', 'design/brand.md', brandSt, <>
        <H t="Do" s="Kept on every screen." />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {b.dos.map((r) => <Rule key={r} text={r} kind="do" demo={drawDo(r, { ink, muted, paper, action, onAction, rule, focus: tok('color.focus'), monoF, amounts })} />)}
        </div>
        <div className="mt-6"><H t="Don't" s="Never, on any screen or page." /></div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
          {b.donts.map((r) => <Rule key={r} text={r} kind="dont" demo={drawDont(r, { action, onAction, focus: tok('color.focus') })} />)}
        </div>
      </>)}

      {block('guide', 'Guidelines', 'How to use the brand without breaking it: the logo, colour pairs, type and numbers, access and motion. Each line says where it comes from; suggested ones are not in the files yet.', 'design/brief.md', briefSt, <>
        <H t="Logo" s="Clear space, the smallest size, and what never to do to it." />
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-2xl border border-desk-rule p-5">
            <span className="relative w-fit border border-dashed border-desk-wire p-4"><Word size={30} /><span aria-hidden className="absolute top-0 left-0 size-4 bg-desk-wire/40" /><span aria-hidden className="absolute right-0 bottom-0 size-4 bg-desk-wire/40" /></span>
            <span>Keep clear space on every side, half the height of the mark. Nothing sits inside it.</span><Src s="suggested" />
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-desk-rule p-5">
            <span className="flex items-end gap-5"><span className="flex flex-col gap-1"><Mark size={16} /><span className="text-micro text-desk-muted">16 px</span></span><span className="flex flex-col gap-1"><Word size={16} /><span className="text-micro text-desk-muted">96 px wide</span></span></span>
            <span>The mark alone goes down to 16 px, the size of a browser tab. With the name, keep it at least 96 px wide.</span><Src s="suggested" />
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[['Stretch or squash it.', { transform: 'scaleX(1.35)' }], ['Recolour it, even to a brand colour.', { filter: 'hue-rotate(110deg) saturate(1.6)' }], ['Add glows, shadows or outlines.', { filter: `drop-shadow(0 0 6px ${action})` }], ['Set it on a busy picture.', {}]].map(([t, style], i) => (
            <div key={t as string} className="flex flex-col overflow-hidden rounded-2xl border border-desk-rule">
              <span className="relative flex h-20 items-center justify-center overflow-hidden" style={i === 3 ? { background: `repeating-linear-gradient(45deg, ${action} 0 10px, ${tok('color.focus')} 10px 20px, ${paper} 20px 30px)` } : { background: paper }}>
                <span style={style as CSSProperties}><Word size={22} /></span><Strike />
              </span>
              <span className="p-3"><span className="font-medium text-desk-no">Don't</span> {t as string}</span>
            </div>
          ))}
        </div>
        {pairs.length > 0 && <>
          <div className="mt-6"><H t="Colour pairs" s="The pairs the colour file checks for contrast. Use colour only in these pairings." /></div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
            {pairs.map((p) => {
              const { fg, bg } = pairParts(p);
              let c: { wcag?: number | string; ok: boolean } | undefined;
              try { c = pairContrast(set, p) ?? undefined; } catch { c = undefined; }
              const isRing = /focus/.test(fg);
              return (
                <div key={`${fg}${bg}`} className="flex flex-col overflow-hidden rounded-2xl border border-desk-rule">
                  <span className="flex h-16 items-center gap-3 px-4" style={{ background: tok(bg), color: isRing ? tok('color.text.default') : tok(fg), outline: isRing ? `2px solid ${tok(fg)}` : undefined, outlineOffset: -4 }}>
                    <span className="text-name font-semibold" style={{ fontFamily: sans }}>Aa</span><span className="text-title-sm font-normal" style={{ fontFamily: monoF }}>{amounts[0] ?? '42.50'}</span>
                  </span>
                  <span className={`flex flex-col gap-0.5 p-3 ${mono}`}><span>{fg.replace('color.', '')}</span><span className="text-desk-muted">on {bg.replace('color.', '')}</span>
                    <span className={c && !c.ok ? 'text-desk-no' : 'text-desk-ok'}>{c?.wcag ? `${Number(c.wcag).toFixed(1).replace(/\.0$/, '')} to 1${isRing ? ', for rings' : ''}` : 'decorative'}</span></span>
                </div>
              );
            })}
          </div>
        </>}
        <div className="mt-6 grid gap-6 md:grid-cols-3">
          <List title="Type and numbers" lead="So money always reads the same way." items={[
            [`${sans.split(',')[0]!.replace(/"/g, '')} for words, ${monoF.split(',')[0]!.replace(/"/g, '')} for every amount.`, 'tokens'],
            ...b.dos.filter((r) => /figure|amount|number/i.test(r)).map((r) => [r, 'brand.md'] as [string, string]),
            ...(amounts.length ? [[`Amounts show the currency sign first and two decimals: ${amounts.slice(0, 2).join(', ')}.`, 'suggested'] as [string, string]] : []),
            ['Sentence case for titles and buttons.', 'suggested'],
          ]} />
          <List title="Access" lead="Every screen, every platform." items={[
            ...constraints.filter((l) => /wcag|dynamic type|contrast|access/i.test(l)).map((l) => [l.endsWith('.') ? l : `${l}.`, 'brief.md'] as [string, string]),
            ...(touch ? [[`Every tap target is at least ${resolveCss(set, touch.name)?.text?.replace('px', ' px') ?? ''}, ${touch.name}.`, 'tokens'] as [string, string]] : []),
            ...(tok('color.focus') ? [['Keyboard focus shows a ring in the focus colour, and nothing else uses it.', 'brand.md, tokens'] as [string, string]] : []),
          ]} />
          <List title="Motion" lead="Calm, and never in the way." items={[
            ...(trans.length ? [[`Movement explains where you went: ${trans.join(', ')}.`, 'tokens'] as [string, string]] : []),
            ...(baseMs && fastMs ? [[`${baseMs.replace('ms', ' ms')} for moves, ${fastMs.replace('ms', ' ms')} for changes in place.`, 'tokens'] as [string, string]] : []),
            ['With reduced motion, every move becomes a fade.', 'suggested'],
            ...b.donts.filter((r) => /confetti|bounce|celebrat/i.test(r)).map(() => ['No bounces, confetti or celebrations, even when something is done.', 'brand.md'] as [string, string]),
          ]} />
        </div>
      </>)}

      {block('goals', 'Goals', 'What the app is for, from the brief. Each goal names the screens that serve it.', 'design/brief.md', briefSt, <>
        <div className="grid gap-3 md:grid-cols-2">
          {goals.map((g) => (
            <div key={g.id} className="flex flex-col gap-2 rounded-2xl border border-desk-rule p-5">
              <span className={`text-desk-muted ${mono}`}>{g.id}</span>
              <span className="text-title-sm font-semibold">{g.text}</span>
              {g.screens.length > 0 && <span className="flex flex-wrap gap-1.5">{g.screens.map((s) => <button key={s} type="button" onClick={() => onScreen(s)} className={chip}>{s}</button>)}</span>}
            </div>
          ))}
        </div>
        {(platforms || constraints.length > 0) && <div className="mt-3 grid gap-3 md:grid-cols-2">
          {platforms && <div className="flex flex-col gap-2 rounded-2xl bg-desk-raise p-5"><span className="text-caption text-desk-muted">Platforms</span><span>{platforms}</span></div>}
          {constraints.length > 0 && <div className="flex flex-col gap-2 rounded-2xl bg-desk-raise p-5"><span className="text-caption text-desk-muted">Constraints</span><span>{constraints.join(' ')}</span></div>}
        </div>}
      </>)}
    </Guide>
  );
}

/** Amounts inside a line set in the figure face, as the app sets them. */
function withFigures(s: string, monoF: string) {
  return s.split(/([€$£¥₹]\s?\d[\d,]*\.\d{2})/).map((x, i) => (i % 2 ? <span key={i} style={{ fontFamily: monoF }}>{x}</span> : x));
}

const Src = ({ s }: { s: string }) => <span className={`w-fit rounded-full border px-2 py-0.5 text-micro ${s === 'suggested' ? 'border-dashed border-desk-wire text-desk-muted' : 'border-desk-rule text-desk-muted'}`}>{s}</span>;
const Strike = () => <svg aria-hidden className="pointer-events-none absolute inset-0 size-full" preserveAspectRatio="none" viewBox="0 0 100 100"><path d="M8 88 L92 12" className="stroke-desk-no" strokeWidth="1.2" vectorEffect="non-scaling-stroke" /></svg>;

function List({ title, lead, items }: { title: string; lead: string; items: [string, string][] }) {
  return (
    <div className="flex flex-col">
      <div className="mb-2 flex flex-col"><span className="font-semibold">{title}</span><span className="text-desk-muted">{lead}</span></div>
      {items.map(([t, s]) => <div key={t} className="flex items-start justify-between gap-3 border-b border-desk-rule py-2.5"><span>{t}</span><Src s={s} /></div>)}
    </div>
  );
}

function Rule({ text, kind, demo }: { text: string; kind: 'do' | 'dont'; demo?: ReactNode }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-desk-rule">
      {demo && <div className="relative flex h-28 items-center justify-center overflow-hidden bg-desk-raise px-4">{demo}{kind === 'dont' && <Strike />}</div>}
      <div className="flex flex-col gap-1 p-3.5"><span className={`text-caption font-medium ${kind === 'do' ? 'text-desk-ok' : 'text-desk-no'}`}>{kind === 'do' ? 'Do' : "Don't"}</span><span>{text}</span></div>
    </div>
  );
}

type Paint = { ink?: string | undefined; muted?: string | undefined; paper?: string | undefined; action?: string | undefined; onAction?: string | undefined; rule?: string | undefined; focus?: string | undefined; monoF?: string; amounts?: string[] };
/** A rule drawn in the app's own tokens, when its words say what to draw. */
function drawDo(r: string, p: Paint): ReactNode {
  const a = p.amounts?.length ? p.amounts : ['€36.20', '€145.00', '€4.50'];
  if (/figure|amount|number/i.test(r)) return <span className="flex flex-col items-end text-body-lg leading-6" style={{ fontFamily: p.monoF, color: p.ink }}>{a.slice(0, 3).map((x) => <span key={x}>{x}</span>)}</span>;
  if (/action/i.test(r)) return <span className="flex w-full max-w-40 flex-col gap-2 text-body-sm"><span className="rounded-md border py-1.5 text-center" style={{ borderColor: p.rule, color: p.ink }}>Secondary</span><span className="rounded-md py-1.5 text-center font-medium" style={{ background: p.action, color: p.onAction }}>Main action</span></span>;
  if (/focus/i.test(r)) return <span className="w-full max-w-40 rounded-md border px-2.5 py-1.5 text-body-sm" style={{ borderColor: p.rule, color: p.ink, outline: `2px solid ${p.focus}`, outlineOffset: 2, fontFamily: p.monoF }}>{a[0]}</span>;
  if (/line height|rows|list/i.test(r)) return <span className="flex w-full max-w-44 flex-col text-body-sm" style={{ color: p.ink }}>{a.slice(0, 3).map((x, i) => <span key={x} className="flex justify-between border-b py-1.5" style={{ borderColor: p.rule }}><span>Row {i + 1}</span><span style={{ fontFamily: p.monoF }}>{x}</span></span>)}</span>;
  return undefined;
}
function drawDont(r: string, p: Paint): ReactNode {
  if (/gradient|glow|glass/i.test(r)) return <span className="rounded-full px-4 py-2 text-body-sm font-medium" style={{ background: `linear-gradient(90deg, ${p.action}, ${p.focus})`, color: p.onAction, boxShadow: `0 0 22px ${p.action}` }}>Main action</span>;
  if (/illustration|coin|piggy|confetti/i.test(r)) return <span className="relative flex size-16 items-center justify-center rounded-full border-2 border-desk-wire text-name text-desk-muted">¤{[0, 1, 2, 3, 4].map((i) => <i key={i} className="absolute size-1.5 rounded-sm bg-desk-signal" style={{ left: `${-30 + i * 28}%`, top: `${(i % 2) * 90 - 20}%` }} />)}</span>;
  // off-brand on purpose: the action colour pushed to purple and to neon
  if (/purple|neon/i.test(r)) return <span className="flex gap-2">{['hue-rotate(140deg) saturate(2.5)', 'saturate(3.5) brightness(1.5)', 'hue-rotate(230deg) saturate(3.5) brightness(1.3)'].map((f) => <i key={f} className="size-9 rounded-md" style={{ background: p.action, filter: f }} />)}</span>;
  return undefined;
}
