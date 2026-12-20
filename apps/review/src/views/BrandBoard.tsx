import { useMemo } from 'react';
import type { ScreenInfo } from '../lib/core';
import { type Design, resolveCss, themeSets } from '../lib/model';
import type { Tree } from '../lib/twin';
import { card, mono, Status } from '../ui/Desk';
import { SafeSvg } from '../ui/SafeSvg';
import type { SideMode } from './Matrix';
import { screenData } from './Twin';
import { usePageDark } from '../lib/theme';

/** brand.md as sections: "## Voice" -> lines. The H1 and first paragraph are the name and tagline. */
function brandOf(md: string) {
  const name = /^# (.+)$/m.exec(md)?.[1]?.trim() ?? '';
  const tagline = md.replace(/^---[\s\S]*?---\n/, '').split(/\n## /)[0]!.split('\n').filter((l) => l && !l.startsWith('#')).join(' ').trim();
  const sections = new Map<string, string[]>();
  for (const block of md.split(/\n## /).slice(1)) {
    const [head, ...rest] = block.split('\n');
    sections.set(head!.trim().toLowerCase().replace(/['’]/g, ''), rest.map((l) => l.trim()).filter(Boolean));
  }
  const prose = (k: string) => (sections.get(k) ?? []).filter((l) => !l.startsWith('- ')).join(' ');
  const items = (k: string) => (sections.get(k) ?? []).filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  const voice = items('voice');
  return {
    name, tagline, metaphor: prose('metaphor'), audience: prose('audience'), voice: prose('voice'),
    say: voice.find((l) => /^say:/i.test(l))?.replace(/^say:\s*/i, ''), not: voice.find((l) => /^not:/i.test(l))?.replace(/^not:\s*/i, ''),
    dos: items('do'), donts: items('dont'),
  };
}

interface Props {
  design: Design;
  files: Record<string, string>;
  screens: ScreenInfo[];
  trees: Record<string, Tree>;
  onScreen: (id: string) => void;
  mode: SideMode;
  /** the icon the dock acts on, and picking one */
  icon?: string | undefined;
  onIcon: (name: string) => void;
}

/** Brand: brand.md and brief.md in plain words beside a specimen set in the repo's own tokens. */
export function BrandBoard({ design, files, screens, trees, onScreen, mode, icon: picked, onIcon }: Props) {
  const md = files['design/brand.md'] ?? '';
  const b = useMemo(() => brandOf(md), [md]);
  const brief = files['design/brief.md'] ?? '';
  const users = [...brief.matchAll(/^- u\d+: (.+)$/gm)].map((m) => m[1]!.trim());
  const extra = users.filter((u) => !b.audience.toLowerCase().startsWith(u.toLowerCase().split(',')[0]!));
  const goals = [...brief.matchAll(/^- (g\d+): (.+)$/gm)].map((m) => ({ id: m[1]!, text: m[2]!.trim(), screens: screens.filter((s) => s.goal === m[1]).map((s) => s.id) }));
  const questions = Object.entries(files).filter(([p]) => /^design\/questions\/[^/]+\.md$/.test(p)).sort().map(([, t]) => {
    const opts = t.replace(/^---[\s\S]*?---\n/, '').trim().split('\n');
    const pick = (k: string) => { const v = new RegExp(`^${k}: (\\d+)$`, 'm').exec(t)?.[1]; return v === undefined ? undefined : Number(v); };
    const options = opts.filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
    const answer = pick('answer');
    const rec = pick('recommended');
    return { q: opts[0] ?? '', answer: answer !== undefined ? options[answer] : undefined, suggested: rec !== undefined ? options[rec] : undefined };
  });
  // the specimen is printed in the theme the page is in, like the canvas
  const dark = usePageDark();
  const set = useMemo(() => { const all = themeSets(design); return (all.find((s) => s.theme === (dark ? 'dark' : 'light')) ?? all[0])!.set; }, [design, dark]);
  const tok = (n: string) => resolveCss(set, n)?.css;
  // the specimen's icon: the one on the app's selected home tab
  const home = Object.values(trees).flatMap((t) => t.nodes).find((n) => n.kind === 'tab' && n.args.includes('selected'))?.args.find((a) => a.startsWith('icon='))?.slice(5);
  const icon = design.icons.find((i) => i.name === home) ?? design.icons[0];
  const stamp = /"([^"]+)"/.exec(b.metaphor)?.[1];
  // a real figure from the app's own sample data: the first list of amounts, added up
  const total = useMemo(() => {
    for (const s of screens) {
      const d = screenData(files, s.id) as { name?: string; entries?: { amount?: string }[] };
      const amounts = (d.entries ?? []).map((e) => e.amount ?? '').filter((a) => /\d/.test(a));
      if (!amounts.length) continue;
      const unit = amounts[0]!.replace(/[\d.,\s-]/g, '');
      const sum = amounts.reduce((n, a) => n + Number(a.replace(/[^\d.-]/g, '')), 0);
      return { label: `${d.name ? `${d.name}, ` : ''}${amounts.length} entries`, sum: `${unit}${sum.toFixed(2)}` };
    }
    return undefined;
  }, [screens, files]);
  const font = tok('type.body.md')?.replace(/^[\d ]+px\/[\d.]+ /, '');
  const label = 'text-caption text-desk-muted';
  const box = `dh-rise flex flex-[1_1_338px] flex-col gap-2.5 rounded-board border border-desk-rule bg-desk-panel p-4.5`;

  return (
    <div className="flex flex-wrap items-stretch gap-5 px-4 pt-2 pb-10">
      <div className="dh-rise relative min-h-85 flex-[2_1_520px] overflow-hidden rounded-board shadow-float" style={{ background: tok('color.surface.default'), color: tok('color.text.default'), fontFamily: font }}>
        <div aria-hidden className="absolute inset-0 flex flex-col justify-evenly">{Array.from({ length: 7 }, (_, i) => <span key={i} className="dh-ruled h-px" style={{ background: `color-mix(in oklab, ${tok('color.border.default')}, ${tok('color.surface.default')} 55%)`, animationDelay: `${0.1 + i * 0.06}s` }} />)}</div>
        <div className="relative flex h-full flex-col gap-4.5 p-9">
          <div className="flex items-center gap-3.5">
            <span className="flex size-14 items-center justify-center rounded-mark" style={{ background: tok('color.action.primary'), color: tok('color.surface.default') }}>{icon && <SafeSvg svg={icon.svg} size={28} />}</span>
            <span className="text-brand">{b.name}</span>
          </div>
          <p className="m-0 max-w-115 text-lede" style={{ color: tok('color.text.muted') }}>{b.tagline}</p>
          <div className="flex-1" />
          <div className="flex flex-wrap items-end justify-between gap-4">
            {total && <div className="flex flex-col gap-1"><span className="text-body" style={{ color: tok('color.text.muted') }}>{total.label}</span><span className="text-figure-lg tabular-nums">{total.sum}</span></div>}
            {stamp && <span className="dh-stamp rounded-stamp border-2 px-4 py-2 text-stamp" style={{ borderColor: tok('color.action.primary'), color: tok('color.action.primary') }}>{stamp.toUpperCase()}</span>}
          </div>
        </div>
      </div>

      {mode === 'words' ? (
        <>
          <div className={box} style={{ animationDelay: '.08s' }}>
            <span className={label}>Metaphor</span>
            <span className="text-specimen">{b.metaphor}</span>
            <span className={`${label} pt-2`}>Audience</span>
            <span>{[b.audience, ...extra.slice(1)].join(' ')}</span>
          </div>
          <div className={box} style={{ animationDelay: '.12s' }}>
            <span className={label}>Voice</span>
            <span className="text-specimen">{b.voice}</span>
            {(b.say || b.not) && <div className="flex flex-col gap-1.5 pt-1.5">
              {b.say && <div className="flex items-baseline gap-2.5 rounded-button bg-desk-raise p-2.5"><span className="w-7.5 shrink-0 text-caption font-medium text-desk-ok">Say</span><span style={{ fontFamily: font }}>{b.say}</span></div>}
              {b.not && <div className="flex items-baseline gap-2.5 rounded-button bg-desk-raise p-2.5"><span className="w-7.5 shrink-0 text-caption font-medium text-desk-no">Not</span><span style={{ fontFamily: font }}>{b.not}</span></div>}
            </div>}
          </div>
          <div className={box} style={{ animationDelay: '.16s' }}>
            <span className={label}>Do</span>
            {b.dos.map((x) => <span key={x}>{x}</span>)}
            <span className={`${label} pt-2`}>Don't</span>
            {b.donts.map((x) => <span key={x}>{x}</span>)}
          </div>
        </>
      ) : (
        <div className={`${box.replace("flex-[1_1_338px]", "flex-[2_1_620px]")} min-w-0 max-w-full gap-0 p-0`} style={{ animationDelay: '.08s' }}>
          <div className="flex h-11 items-center gap-3 border-b border-desk-rule px-3.5"><span className={`min-w-0 truncate ${mono}`}>design/brand.md</span><span className="ml-auto truncate text-caption text-desk-muted">Approved by you, read by every agent</span></div>
          <div className="overflow-auto py-2.5">{md.replace(/\n$/, '').split('\n').map((l, i) => <div key={i} className="flex h-5.5 min-w-max items-center"><span className={`w-9 shrink-0 pr-2.5 text-right text-desk-muted ${mono}`}>{i + 1}</span><span className={`whitespace-pre ${mono} ${l.startsWith('#') ? 'font-medium' : ''}`}>{l}</span></div>)}</div>
        </div>
      )}

      {goals.length > 0 && (
        <div className={box} style={{ animationDelay: '.2s' }}>
          <span className={label}>Goals, and the screens that serve them</span>
          {goals.map((g) => (
            <div key={g.id} className="flex flex-col gap-1 border-t border-desk-rule py-2">
              <span>{g.text}</span>
              {g.screens.length > 0 && <span className={`text-desk-muted ${mono}`}>{g.screens.map((s, i) => <span key={s}>{i ? ', ' : ''}<button type="button" onClick={() => onScreen(s)} className="hover:text-desk-ink">{s}</button></span>)}</span>}
            </div>
          ))}
        </div>
      )}
      {questions.length > 0 && (
        <div className={box} style={{ animationDelay: '.24s' }}>
          <span className={label}>Decided with the agent</span>
          {questions.map((q) => (
            <div key={q.q} className="flex flex-col gap-1 border-t border-desk-rule py-2">
              <span>{q.q}</span>
              {q.answer ? <span className="text-desk-ok">{q.answer}</span> : <span className="text-desk-signal-text">Waiting on you.{q.suggested ? ` Suggested: ${q.suggested.replace(/^Yes, /, '').replace(/ a Settled section at the end$/, ' Settled')}` : ''}</span>}
            </div>
          ))}
        </div>
      )}
      {design.icons.length > 0 && (
        <div className={box.replace("flex-[1_1_338px]", "basis-full")} style={{ animationDelay: '.3s' }}>
          <span className={label}>Icons, {design.icons.length}</span>
          <div className="flex flex-wrap gap-2 max-md:grid max-md:grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]">
            {design.icons.map((ic) => {
              const st = ic.meta?.designhub?.status ?? 'approved';
              return (
                <button key={ic.name} type="button" onClick={() => onIcon(ic.name)} aria-pressed={picked === ic.name} title={ic.name}
                  className={`flex w-24 flex-col items-center gap-1.5 rounded-tab border px-2 py-2.5 max-md:w-auto ${picked === ic.name ? 'border-desk-signal bg-desk-raise' : 'border-desk-rule'}`}>
                  <SafeSvg svg={ic.svg} size={24} />
                  <span className="max-w-full truncate font-mono text-code">{ic.name}</span>
                  {st !== 'approved' && <Status status={st} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
