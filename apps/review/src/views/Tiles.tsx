import { type ReactNode, useEffect, useRef, useState } from 'react';
import { pairContrast, pairParts, parseDesign, type ReviewItem, reviewItems } from '@designhub/format/core';
import { fixtureFiles, demoHead } from '../lib/demo';
import { type Design, hex, resolveCss, themeSets } from '../lib/model';
import { Icon } from '../ui/Icon';
import { ItemRow } from '../ui/ItemRow';
import { SafeSvg } from '../ui/SafeSvg';
import { Out, Screen, Tool } from './Cli';
import { ComponentStrip, surfaceOf, Thumb } from './previews';
import story from './story.json';
import { PAGE } from './story-consts';

const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Steps through 0..n-1 every `ms` while on screen. */
function useStep(n: number, ms: number) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (calm()) return;
    const t = setInterval(() => setI((x) => (x + 1) % n), ms);
    return () => clearInterval(t);
  }, [n, ms]);
  return i;
}

function Tile({ title, body, touch, children, className = '', label }: { title: string; body: string; touch?: string; children: ReactNode; className?: string; label?: string }) {
  return (
    <article aria-roledescription="slide" aria-label={label} className={`flex flex-col overflow-hidden rounded-sheet border border-line bg-panel shadow-edge max-md:w-[85%] max-md:shrink-0 max-md:snap-center ${className}`}>
      <div className="dh-canvas relative flex h-48 items-center-safe justify-center-safe overflow-hidden border-b border-line">{children}</div>
      <div className="p-5">
        <h3 className="text-title-sm text-ink">{title}</h3>
        <p className="mt-1.5 text-body-sm text-ink-muted">{touch ? <><span className="pointer-coarse:hidden">{body}</span><span className="pointer-fine:hidden">{touch}</span></> : body}</p>
      </div>
    </article>
  );
}

/* The demo pull request (the same data /app?demo opens), parsed once with the real format library. */
let cache: { design: Design; items: ReviewItem[] } | undefined;
function demo() {
  if (!cache) {
    const design = parseDesign(demoHead(fixtureFiles().files));
    cache = { design, items: reviewItems(design).filter((i) => i.status === 'in_review') };
  }
  return cache;
}

/* 1. contrast: the review app's contrast rows for the sample's declared pairs, one pair at a time */
function ContrastViz() {
  const { design } = demo();
  const pairs = design.tokenFiles.find((f) => f.path === 'design/tokens/color.tokens.json')?.meta?.pairs ?? [];
  const i = useStep(Math.max(1, pairs.length), 2400);
  const pair = pairs[i];
  if (!pair) return null;
  const { fg, bg, size } = pairParts(pair);
  return (
    <div className="grid w-[min(22rem,90%)] gap-2">
      <div className="font-mono text-code text-ink-muted">{fg.replace('color.', '')} / {bg.replace('color.', '')} <span className="opacity-70">({size})</span></div>
      {themeSets(design).map(({ theme, set }) => {
        let c;
        try { c = pairContrast(set, pair); } catch { return null; }
        if (!c) return null;
        return (
          <div key={theme} className="flex items-center justify-between gap-3 rounded-control border border-line px-3 py-2 shadow-sm" style={{ background: c.bgHex, color: c.fgHex }}>
            <span className="text-body-sm">{theme} sample</span>
            <span className="font-mono text-code">{c.ok ? '' : '✕ '}Lc {c.lc} · {c.wcag}:1</span>
          </div>
        );
      })}
    </div>
  );
}

/* 2. the PreToolUse hook, as Claude Code shows it */
function HookViz() {
  return (
    <div className="dh-code w-[min(24rem,92%)] rounded-panel border border-line bg-sunken p-3 shadow-md">
      <Screen>
        <Tool name="Update" args="page.tsx" tone="err">
          <Out className="text-reject">{story.hook.map((l) => <div key={l}>{l.replace(`${PAGE} (new text):1 `, '').split(/(var\(--[^)]+\))/).map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part))}</div>)}</Out>
        </Tool>
        <Tool name="Update" args="page.tsx"><Out>Updated page.tsx with 1 addition</Out></Tool>
      </Screen>
    </div>
  );
}

/* 3. a proposed component on the system's own light and dark surfaces */
function ThemeViz() {
  const { design } = demo();
  const badge = design.contracts.find((c) => c.data?.name === 'badge')?.data;
  return badge ? <div className="w-[min(20rem,88%)]"><ComponentStrip design={design} contract={badge} /></div> : null;
}

/* 4. the sample's icons at 16, 20 and 24px, as the review app previews them */
function IconsViz() {
  const { design } = demo();
  // SafeSvg parses with DOMParser, so the icons draw after hydration
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!ready) return null;
  const sets = themeSets(design);
  return (
    <div className="grid gap-2">
      {sets.map(({ theme, set }) => (
        <div key={theme} className="flex items-end gap-4 rounded-control border border-line px-4 py-3 shadow-sm" style={surfaceOf(set, theme === 'dark')}>
          {design.icons.slice(0, 2).map((ic) => [16, 20, 24].map((n) => <SafeSvg key={`${ic.name}-${n}`} svg={ic.svg} size={n} />))}
          <span className="font-mono text-code opacity-70">{theme}</span>
        </div>
      ))}
    </div>
  );
}

/* 5. the sample's onboarding flow: screens, the events between them, and their states */
function FlowViz() {
  const { design } = demo();
  const flow = design.flows[0]?.data;
  if (!flow) return null;
  return (
    <ol className="grid w-[min(18rem,88%)] gap-1">
      {flow.nodes.map((n, k) => (
        <li key={n.id} className="grid gap-1">
          {k > 0 && <span className="pl-3 font-mono text-caption text-ink-faint">↓ {flow.edges.find((e) => e.to === n.id)?.on}</span>}
          <span className="flex items-center justify-between gap-3 rounded-control border border-line-strong bg-panel px-2.5 py-1.5 text-caption text-ink shadow-sm">
            {n.label}<span className="truncate font-mono text-ink-faint">{n.states?.join(' · ')}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/* 6. keyboard first: keys drive the review app's own inbox rows */
const KEYS = ['j', 'j', 'a', 'k', 'r', 'j'] as const;
function KeysViz() {
  const { design, items } = demo();
  const rows = items.slice(0, 2);
  const step = useStep(KEYS.length, 1000);
  const [row, setRow] = useState(0);
  const [done, setDone] = useState<Record<number, 'a' | 'r'>>({});
  const prev = useRef(-1);
  useEffect(() => {
    if (prev.current === step) return;
    prev.current = step;
    const k = KEYS[step]!;
    if (step === 0) { setRow(0); setDone({}); return; }
    if (k === 'j') setRow((r) => Math.min(rows.length - 1, r + 1));
    if (k === 'k') setRow((r) => Math.max(0, r - 1));
    if (k === 'a' || k === 'r') setDone((d) => ({ ...d, [row]: k }));
  }, [step, row, rows.length]);
  return (
    <div className="grid w-[min(20rem,90%)] gap-3">
      <ul role="listbox" aria-label="Keyboard demo" className="grid gap-0.5 rounded-panel border border-line bg-panel py-1 shadow-md">
        {rows.map((it, k) => (
          <div key={it.id} className={`transition-opacity duration-(--motion-duration-base) ${done[k] ? 'opacity-40' : ''}`}>
            <ItemRow item={it} selected={row === k} change={undefined} errors={0} thumb={<Thumb design={design} item={it} />} onSelect={() => {}} />
          </div>
        ))}
      </ul>
      <div className="flex justify-center gap-1.5 pointer-coarse:hidden">
        {['j', 'k', 'a', 'r'].map((k) => (
          <kbd key={k} className={`inline-flex size-8 items-center justify-center rounded-control border font-mono text-code transition-all duration-(--motion-duration-fast) ${KEYS[step] === k ? 'translate-y-px border-ink bg-ink text-canvas' : 'border-line bg-raised text-ink-muted shadow-sm'}`}>{k}</kbd>
        ))}
      </div>
      <p className="text-center font-mono text-code text-ink-muted pointer-fine:hidden">{KEYS[step] === 'a' ? 'swipe right · approve' : KEYS[step] === 'r' ? 'swipe left · reject' : 'tap a card to open it'}</p>
    </div>
  );
}

/* 7. decisions land as commits on the agent's branch, in the review app's commit format */
function GitViz() {
  const { items } = demo();
  const log = items.slice(0, 3).map((it, k) => `${['7c0e4a1', '2b9f6d3', 'e58a0c7'][k]} design: ${k === 1 ? 'reject' : 'approve'} ${it.kind} ${it.name}`);
  return (
    <div className="dh-code w-[min(24rem,92%)] rounded-panel border border-line bg-sunken p-3 shadow-md">
      <Screen>
        <Tool name="Bash" args="git log --oneline -3"><Out>{log.map((l) => <div key={l}>{l}</div>)}</Out></Tool>
      </Screen>
    </div>
  );
}

/* 8. the review app itself at phone width, running on the demo pull request */
function PhoneViz() {
  return (
    <div className="h-56 w-40 translate-y-10 overflow-hidden rounded-sheet border border-line-strong bg-canvas p-1 shadow-lg">
      <div className="h-full overflow-hidden rounded-panel">
        <iframe src="/app?demo" title="DesignHub Review at phone width" loading="lazy" tabIndex={-1} aria-hidden className="pointer-events-none h-[52rem] w-[24rem] origin-top-left scale-[0.4]" />{/* designhub-ignore: a fixed phone viewport, scaled into the tile */}
      </div>
    </div>
  );
}

const TILES: { title: string; body: string; touch?: string; span: 2 | 3; viz: () => ReactNode }[] = [
  { span: 3, title: 'Contrast is measured, not guessed', body: "Every declared color pair is checked with APCA and WCAG in each theme before a proposal reaches you. These rows are the review app's, for the sample repo.", viz: () => <ContrastViz /> },
  { span: 3, title: 'Raw values bounce', body: 'Hooks check each edit before it is written and answer with the token to use, in one line, so the agent fixes it on its own.', viz: () => <HookViz /> },
  { span: 2, title: 'Both themes, always', body: "A proposed badge, rendered from its contract on the system's own light and dark surfaces.", viz: () => <ThemeViz /> },
  { span: 2, title: 'Icons on the grid', body: 'SVGs are checked for viewBox, stroke and size, then previewed at 16, 20 and 24px in each theme.', viz: () => <IconsViz /> },
  { span: 2, title: 'Flows you can follow', body: 'Screens, states and the events between them are a graph, linked to the files that implement them.', viz: () => <FlowViz /> },
  { span: 2, title: 'Keyboard first', body: 'j and k move, a approves, r rejects with a note. No modals.', touch: 'On a keyboard, j and k move, a approves and r rejects. On a phone, you swipe.', viz: () => <KeysViz /> },
  { span: 2, title: 'Every decision is a commit', body: "Approvals land on the agent's pull request with generated CSS kept in sync. You merge.", viz: () => <GitViz /> },
  { span: 2, title: 'Review on your phone', body: 'The same app, live here on sample data. Each proposal is a card: swipe right to approve, left to reject.', viz: () => <PhoneViz /> },
];

/** Bento grid from md up; below that, one swipeable row with a marker per tile. */
export function Tiles() {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  const [at, setAt] = useState(0);
  const [said, setSaid] = useState('');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setLive(true); return; }
    const io = new IntersectionObserver(([e]) => setLive(!!e?.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nearest = () => {
      const mid = el.scrollLeft + el.clientWidth / 2;
      let best = 0, d = Infinity;
      [...el.children].forEach((c, i) => { const x = (c as HTMLElement).offsetLeft + (c as HTMLElement).offsetWidth / 2; if (Math.abs(x - mid) < d) { d = Math.abs(x - mid); best = i; } });
      return best;
    };
    let timer = 0;
    const settle = () => { const i = nearest(); setAt(i); setSaid(`${i + 1} of ${TILES.length}: ${TILES[i]!.title}`); };
    const onScroll = () => { clearTimeout(timer); timer = window.setTimeout(settle, 120); };
    const native = 'onscrollend' in window;
    el.addEventListener(native ? 'scrollend' : 'scroll', native ? settle : onScroll);
    return () => { clearTimeout(timer); el.removeEventListener(native ? 'scrollend' : 'scroll', native ? settle : onScroll); };
  }, []);
  const go = (i: number) => {
    const el = ref.current;
    const c = el?.children[(i + TILES.length) % TILES.length] as HTMLElement | undefined;
    if (!el || !c) return;
    el.scrollTo({ left: c.offsetLeft - (el.clientWidth - c.offsetWidth) / 2, behavior: calm() ? 'auto' : 'smooth' });
  };
  return (
    <section aria-roledescription="carousel" aria-label="What DesignHub checks">
      <div ref={ref} data-live={live || undefined} tabIndex={-1}
        className="dh-tiles grid gap-4 md:grid-cols-6 max-md:-mx-4 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:overflow-x-auto max-md:overscroll-x-contain max-md:px-[7.5%] max-md:[scrollbar-width:none]">
        {TILES.map((x, i) => (
          <Tile key={x.title} label={`${i + 1} of ${TILES.length}`} className={x.span === 3 ? 'md:col-span-3' : 'md:col-span-2'} title={x.title}
            body={x.body} touch={x.touch}>{x.viz()}</Tile>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-center gap-1 md:hidden">
        <button type="button" onClick={() => go(at - 1)} aria-label="Previous" className="inline-flex size-10 items-center justify-center rounded-control text-ink-muted [touch-action:manipulation] hover:bg-sunken hover:text-ink"><Icon name="back" size={16} /></button>
        <nav aria-label="Choose a feature" className="flex items-center">
          {TILES.map((x, i) => (
            <button key={x.title} type="button" onClick={() => go(i)} aria-label={x.title} aria-current={at === i || undefined}
              className="group inline-flex h-10 w-6 items-center justify-center [touch-action:manipulation]">
              <span className={`block h-1.5 rounded-full transition-all duration-(--motion-duration-fast) ${at === i ? 'w-4 bg-ink' : 'w-1.5 bg-line-strong group-hover:bg-ink-muted'}`} />
            </button>
          ))}
        </nav>
        <button type="button" onClick={() => go(at + 1)} aria-label="Next" className="inline-flex size-10 items-center justify-center rounded-control text-ink-muted [touch-action:manipulation] hover:bg-sunken hover:text-ink"><Icon name="back" size={16} className="rotate-180" /></button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </section>
  );
}
