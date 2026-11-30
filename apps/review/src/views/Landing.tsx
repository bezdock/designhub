import { applyDecision, contrast, decisionChanges, parseDesign, reviewItems } from '@designhub/format/core';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { fixtureFiles } from '../lib/demo';
import { hex, resolveCss, themeSets } from '../lib/model';
import { Button } from '../ui/Button';
import { Icon, Mark } from '../ui/Icon';
import { ItemRow } from '../ui/ItemRow';
import { Thumb, TokenPreview } from './previews';
import { Tiles } from './Tiles';

const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- the story, computed from the sample repo (Ledgerline) ---------- */

const TOKEN = 'color.status.overdue';

/** Ledgerline plus the token the agent proposes, the approval, and what that approval writes. */
function useStory() {
  return useMemo(() => {
    const { files } = fixtureFiles();
    const colorFile = JSON.parse(files['design/tokens/color.tokens.json']!);
    colorFile.color.status = { overdue: { $value: '{color.clay.600}', $description: 'Overdue badge text on ledger rows', $extensions: { designhub: { status: 'in_review', by: 'agent' } } } };
    const head = { ...files, 'design/tokens/color.tokens.json': `${JSON.stringify(colorFile, null, 2)}\n` };
    const design = parseDesign(head);
    const item = reviewItems(design).find((i) => i.token === TOKEN)!;
    const after = applyDecision(head, item, { action: 'approve' }, 'you', '2026-11-30');
    const written = Object.keys(decisionChanges(head, after)).sort();
    const checks = themeSets(design).map(({ theme, set }) => {
      const fg = resolveCss(set, TOKEN);
      const bg = resolveCss(set, 'color.surface.default');
      const c = fg?.type === 'color' && bg?.type === 'color' ? contrast(hex(fg.value), hex(bg.value)) : undefined;
      return { theme, lc: c ? Math.abs(c.lc) : 0, wcag: c?.wcag ?? 0, fg: fg?.css, bg: bg?.css };
    });
    return { design, item, written, checks, manifest: files['design/manifest.json']!.trim() };
  }, []);
}

/* ---------- timeline ---------- */

const CHAPTERS = [
  { id: 'read', label: 'Reads the system', at: 0 },
  { id: 'blocked', label: 'Gets blocked', at: 4200 },
  { id: 'propose', label: 'Proposes a token', at: 9200 },
  { id: 'review', label: 'You review', at: 14200 },
  { id: 'commit', label: 'It ships', at: 20600 },
] as const;
const END = 26000;

function useTimeline() {
  const [t, setT] = useState(calm() ? END - 1 : 0);
  const [playing, setPlaying] = useState(!calm());
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!playing) { last.current = null; return; }
    let raf = 0;
    const tick = (now: number) => {
      if (last.current !== null) setT((x) => (x + (now - last.current!)) % END);
      last.current = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  return { t, playing, setPlaying, jump: (ms: number) => { setT(ms); last.current = null; } };
}

const after = (t: number, ms: number) => t >= ms;
const typed = (t: number, from: number, text: string, cps = 38) => text.slice(0, Math.max(0, Math.floor(((t - from) / 1000) * cps)));

/* ---------- panes ---------- */

function Line({ show, children, className = '' }: { show: boolean; children: ReactNode; className?: string }) {
  if (!show) return null;
  return <div className={`dh-enter ${className}`}>{children}</div>;
}

function Terminal({ t, story }: { t: number; story: ReturnType<typeof useStory> }) {
  const prompt = 'Add an overdue badge to ledger rows';
  const body = useRef<HTMLDivElement>(null);
  const shown = Math.floor(t / 400);
  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight }); }, [shown]);
  const tool = (name: string, arg?: string) => <><span className="text-status-approved">⏺</span> <span className="text-ink">{name}</span>{arg && <span className="text-ink-muted">({arg})</span>}</>;
  const out = (children: ReactNode) => <div className="pl-4 text-ink-muted"><span className="text-ink-faint">⎿ </span>{children}</div>;
  return (
    <div ref={body} className="h-full overflow-y-auto p-4 font-mono text-code leading-relaxed text-ink-muted">
      <div className="text-ink"><span className="text-accent">&gt;</span> {typed(t, 200, prompt)}{t < 1600 && <span className="dh-caret" />}</div>
      <Line show={after(t, 1900)} className="mt-3">{tool('designhub', 'design_manifest')}</Line>
      <Line show={after(t, 2500)}>{out(<span className="break-all">{story.manifest}</span>)}</Line>

      <Line show={after(t, 4200)} className="mt-3">{tool('Edit', 'src/LedgerRow.tsx')}</Line>
      <Line show={after(t, 4700)}>
        <div className="my-1 ml-4 rounded-control border border-line bg-canvas px-3 py-2">
          <span className="text-status-approved">+ </span>{'<span style={{ color: '}<span className="rounded-sm bg-reject/15 px-0.5 text-status-deprecated">{'"#c2410c"'}</span>{', padding: '}<span className="rounded-sm bg-reject/15 px-0.5 text-status-deprecated">{'"6px 10px"'}</span>{' }}>'}{/* designhub-ignore: the agent's mistake, shown as text */}
        </div>
      </Line>
      <Line show={after(t, 5700)}>{out(<span className="text-status-deprecated">PreToolUse hook denied the edit</span>)}</Line>
      <Line show={after(t, 6200)}>
        <div className="pl-8 text-status-deprecated">
          <div>{'hardcoded-color: #c2410c -> var(--color-focus)'}</div>{/* designhub-ignore: real hook output, shown as text */}
          <div>{'hardcoded-spacing: 6px -> var(--space-1)'}</div>{/* designhub-ignore: real hook output, shown as text */}
        </div>
      </Line>

      <Line show={after(t, 9200)} className="mt-3"><span className="text-ink">The nearest token is the focus color, which is wrong for an overdue state. I'll propose one.</span></Line>
      <Line show={after(t, 10200)} className="mt-2">{tool('designhub', 'design_propose')}</Line>
      <Line show={after(t, 10400)}>
        <div className="pl-4 text-ink-faint">kind: tokens · name: color<br />{TOKEN} = {'{color.clay.600}'}<br />reason: Overdue state on ledger rows needs a semantic color</div>
      </Line>
      <Line show={after(t, 11600)}>{out(<>rev c199f07 · wrote design/tokens/color.tokens.json <span className="text-status-review">in_review</span> (1 token; file stays approved)</>)}</Line>
      <Line show={after(t, 12600)} className="mt-2">{tool('Edit', 'src/LedgerRow.tsx')}</Line>
      <Line show={after(t, 13000)}>{out(<span className="text-status-approved">color: var(--color-status-overdue) · padding: var(--space-1) var(--space-2)</span>)}</Line>{/* designhub-ignore: sample-repo token shown as text */}

      <Line show={after(t, 20600)} className="mt-3"><span className="text-accent">$</span> <span className="text-ink">git log -1 --stat</span></Line>
      <Line show={after(t, 21100)}>
        <div className="pl-4">
          <div className="text-ink">design: approve token {TOKEN}</div>
          <div>Reviewed in DesignHub by @you.</div>
          <div className="mt-1">{story.written.map((p) => <div key={p}><span className="text-status-review">M</span> {p}</div>)}</div>
        </div>
      </Line>
      <Line show={after(t, 23000)} className="mt-2"><span className="text-accent">$</span> <span className="text-ink">designhub check</span></Line>
      <Line show={after(t, 23400)}>{out(<span className="text-status-approved">designhub: ok</span>)}</Line>
    </div>
  );
}

function Review({ t, story }: { t: number; story: ReturnType<typeof useStory> }) {
  const listed = after(t, 14600) && !after(t, 19400);
  const selected = after(t, 15400);
  const pressed = after(t, 18200) && !after(t, 18500);
  const toast = after(t, 18500) && !after(t, 21500);
  // pointer: rests low, glides to the row, then to Approve
  const at = !after(t, 15000) ? { x: 70, y: 92 } : !after(t, 16600) ? { x: 30, y: 22 } : { x: 86, y: 33 };
  return (
    <div className="relative flex h-full flex-col bg-canvas">
      <div className="flex h-10 items-center gap-2 border-b border-line px-3">
        <Mark size={16} /><span className="text-body-sm font-medium text-ink">DesignHub Review</span>
        <span className="ml-auto font-mono text-code text-ink-faint">ledgerline · PR #12</span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[minmax(0,12rem)_1fr]">
        <aside className="max-sm:hidden border-r border-line bg-panel py-2">
          <p className="px-4 pb-1 text-caption text-ink-muted">To review · {listed ? 1 : 0}</p>
          <ul role="presentation" className={`transition-opacity duration-(--motion-duration-base) ${listed ? 'opacity-100' : 'opacity-0'}`}>
            <ItemRow item={story.item} selected={selected} change="added" errors={0} thumb={<Thumb design={story.design} item={story.item} />} onSelect={() => {}} />
          </ul>
          {!listed && after(t, 19400) && <p className="dh-enter px-4 py-2 text-caption text-status-approved">All caught up</p>}
        </aside>
        <div className="min-w-0 overflow-hidden p-4">
          {selected && !after(t, 19400) ? (
            <div className="dh-enter grid gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-caption text-ink-muted">Token · new in this pull request</p>
                  <p className="truncate font-mono text-title-sm text-ink">{TOKEN}</p>
                </div>
                <Button variant="approve" tabIndex={-1} className={`shrink-0 transition-transform duration-(--motion-duration-fast) ${pressed ? 'scale-95' : ''}`}><Icon name="check" size={16} />Approve</Button>
              </div>
              <TokenPreview design={story.design} name={TOKEN} />
              <div className="grid gap-1.5">
                {story.checks.map((c) => (
                  <div key={c.theme} className="flex items-center justify-between gap-2 rounded-control border border-line px-3 py-2 text-body-sm" style={{ background: c.bg, color: c.fg }}>
                    <span className="font-medium">Overdue <span className="opacity-70">in {c.theme}</span></span>
                    <span className="shrink-0 font-mono text-code tabular-nums">Lc {c.lc.toFixed(0)} · {c.wcag.toFixed(1)}:1</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="dh-canvas grid h-full min-h-48 place-items-center rounded-panel border border-line">
              <p className="flex items-center gap-2 rounded-control border border-line bg-panel px-3 py-1.5 font-mono text-code text-ink-muted shadow-sm">
                <span className="dh-beat size-1.5 rounded-full bg-status-review" />watching design/ for proposals
              </p>
            </div>
          )}
        </div>
      </div>
      {toast && (
        <div className="dh-enter absolute right-3 bottom-3 flex items-center gap-2 rounded-panel border border-line bg-raised px-3 py-2 text-body-sm text-ink shadow-lg shadow-edge">
          <Icon name="check" size={16} className="text-status-approved" />Approved · committed to PR #12
        </div>
      )}
      {after(t, 14600) && !after(t, 19400) && (
        <svg aria-hidden width="18" height="18" viewBox="0 0 18 18" className="pointer-events-none absolute transition-[left,top] duration-1000 ease-out" style={{ left: `${at.x}%`, top: `${at.y}%` }}>
          <path d="M2 1.5v13l3.6-3.4 2.3 5.2 2.2-1-2.2-5h5z" className="fill-ink stroke-canvas" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}

/** The hero: one real pass through DesignHub, from prompt to merged, on a loop you can scrub. */
function Flow() {
  const story = useStory();
  const { t, playing, setPlaying, jump } = useTimeline();
  const chapter = [...CHAPTERS].reverse().find((c) => t >= c.at)!;
  const showReview = chapter.id === 'review';
  return (
    <div>
      <div className="overflow-hidden rounded-sheet border border-line bg-panel shadow-lg shadow-edge" onMouseEnter={() => setPlaying(false)} onMouseLeave={() => setPlaying(!calm())}>
        <div className="flex h-10 items-center gap-1.5 border-b border-line px-4">
          {[0, 1, 2].map((d) => <span key={d} className="size-2.5 rounded-full bg-line" />)}
          <span className="ml-3 font-mono text-code text-ink-faint">claude · ~/ledgerline</span>
          <button type="button" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'} className="ml-auto h-7 rounded-control px-2 font-mono text-code text-ink-faint hover:bg-sunken hover:text-ink">{playing ? 'pause' : 'play'}</button>
        </div>
        <div className="grid h-[30rem] md:grid-cols-[1fr_1.15fr]">
          <div className={`min-h-0 bg-sunken md:block md:border-r md:border-line ${showReview ? 'max-md:hidden' : ''}`}><Terminal t={t} story={story} /></div>
          <div className={`min-h-0 ${showReview ? '' : 'max-md:hidden'}`}><Review t={t} story={story} /></div>
        </div>
      </div>
      <ol className="mt-4 grid grid-cols-5 gap-2" aria-label="Steps">
        {CHAPTERS.map((c, k) => {
          const end = CHAPTERS[k + 1]?.at ?? END;
          const fill = Math.min(1, Math.max(0, (t - c.at) / (end - c.at)));
          return (
            <li key={c.id}>
              <button type="button" onClick={() => jump(c.at)} aria-current={chapter.id === c.id ? 'step' : undefined} className="group grid w-full gap-2 py-2 text-left">
                <span className="h-0.5 overflow-hidden rounded-full bg-line"><span className="block h-full bg-ink" style={{ width: `${fill * 100}%` }} /></span>
                <span className={`text-caption transition-colors duration-(--motion-duration-fast) max-sm:hidden ${chapter.id === c.id ? 'text-ink' : 'text-ink-faint group-hover:text-ink-muted'}`}>{k + 1}. {c.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-caption text-ink sm:hidden">{CHAPTERS.indexOf(chapter) + 1}. {chapter.label}</p>
    </div>
  );
}

/* ---------- the repo, as committed ---------- */

function Files() {
  const all = useMemo(() => fixtureFiles().files, []);
  const paths = useMemo(() => Object.keys(all).filter((p) => !p.includes('/reviews/')).sort(), [all]);
  const [open, setOpen] = useState('design/manifest.json');
  const text = all[open] ?? '';
  return (
    <div className="grid min-w-0 overflow-hidden rounded-sheet border border-line bg-panel shadow-md shadow-edge md:grid-cols-[15rem_1fr]">
      <ul className="max-h-[26rem] overflow-y-auto border-line py-2 max-md:max-h-48 max-md:border-b md:border-r">
        {paths.map((p) => {
          const parts = p.split('/');
          const dir = parts.slice(1, -1).join('/');
          return (
            <li key={p}>
              <button type="button" onClick={() => setOpen(p)} aria-current={open === p ? 'true' : undefined}
                className={`w-full truncate px-4 py-1 text-left font-mono text-code transition-colors duration-(--motion-duration-fast) ${open === p ? 'bg-selection text-ink' : 'text-ink-muted hover:text-ink'}`}>
                {dir && <span className="text-ink-faint">{dir}/</span>}{parts.at(-1)}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2 font-mono text-code text-ink-faint">
          <span className="truncate">{open}</span><span className="shrink-0">{text.length.toLocaleString()} bytes</span>
        </div>
        <pre className="max-h-[23.5rem] overflow-auto py-3 font-mono text-code leading-relaxed">
          {text.split('\n').slice(0, 160).map((l, i) => (
            <div key={i} className="flex"><span className="w-10 shrink-0 pr-3 text-right text-ink-faint select-none">{i + 1}</span><span className="pr-4 whitespace-pre-wrap break-all text-ink">{l}</span></div>
          ))}
        </pre>
      </div>
    </div>
  );
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-panel border border-line bg-panel py-1.5 pr-1.5 pl-4 shadow-edge">
      <code className="min-w-0 flex-1 truncate font-mono text-code text-ink">{text}</code>
      <button type="button" aria-label={`Copy ${text}`} onClick={() => { void navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}
        className="h-8 shrink-0 rounded-control px-2 text-caption text-ink-muted hover:bg-sunken hover:text-ink">{done ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

/* ---------- page ---------- */

export function Landing({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:px-6">
          <Mark /><span className="text-title-sm text-ink">DesignHub</span>
          <nav className="ml-auto flex items-center gap-1 text-body-sm">
            <a href="#install" className="hidden h-9 items-center rounded-control px-3 text-ink-muted hover:text-ink sm:inline-flex">Install</a>
            <a href="/?demo" className="hidden h-9 items-center rounded-control px-3 text-ink-muted hover:text-ink sm:inline-flex">Demo</a>
            <button type="button" onClick={onSignIn} className="inline-flex h-9 items-center rounded-control border border-line bg-raised px-3 font-medium text-ink shadow-sm shadow-edge hover:bg-sunken">Sign in</button>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-4 pt-14 pb-16 md:px-6 md:pt-20">
          <h1 className="max-w-3xl text-[clamp(2rem,5.2vw,3.5rem)] leading-[1.05] font-semibold tracking-[-0.035em] text-ink">Design systems your coding agents follow.</h1>
          <p className="mt-5 max-w-2xl text-body text-ink-muted md:text-title-sm md:font-normal md:leading-relaxed">
            DesignHub keeps tokens, components, icons and flows as files in your repo. Claude Code reads them before it writes UI, is stopped when it hardcodes a value, and proposes changes that you approve by looking at them.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="/?demo" className="inline-flex h-11 items-center rounded-control bg-ink px-5 text-body font-medium text-canvas hover:opacity-90">Open the demo</a>
            <a href="#install" className="inline-flex h-11 items-center rounded-control border border-line bg-raised px-5 text-body font-medium text-ink shadow-sm shadow-edge hover:bg-sunken">Install the plugin</a>
          </div>
          <div className="mt-12 md:mt-16"><Flow /></div>
          <p className="mt-3 text-caption text-ink-faint">Played from the sample repo. The manifest, hook messages, proposal result, contrast and committed files are DesignHub's real output.</p>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-6xl px-4 py-16 md:px-6 md:py-24">
            <h2 className="max-w-xl text-title text-ink">What it checks, so you don't have to.</h2>
            <p className="mt-3 max-w-xl text-body text-ink-muted">Each part of DesignHub does one job. These are small and they loop; hover the flow above to pause it.</p>
            <div className="mt-10"><Tiles /></div>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-[1fr_2fr] md:px-6 md:py-24">
            <div>
              <h2 className="text-title text-ink">It's a folder.</h2>
              <p className="mt-3 text-body text-ink-muted">No database and no hosted copy. W3C design tokens, component contracts, SVGs and flows live in <code className="font-mono text-code text-ink">design/</code>. Status sits in each file, so git history is the audit log.</p>
              <p className="mt-3 text-body text-ink-muted">Agents start from <code className="font-mono text-code text-ink">manifest.json</code>, about 100 tokens, and fetch only the slice they need.</p>
            </div>
            <Files />
          </div>
        </section>

        <section className="border-t border-line bg-panel">
          <div className="mx-auto max-w-6xl px-4 py-16 md:px-6 md:py-24">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-xl">
                <h2 className="text-title text-ink">Review the real thing.</h2>
                <p className="mt-3 text-body text-ink-muted">Every proposal renders as the design itself, in each theme, with contrast measured. Approve, or reject with a note; each decision is a commit on the agent's pull request. Below is the app, running on sample data.</p>
              </div>
              <span className="font-mono text-code text-ink-faint max-md:hidden">j k move · a approve · r reject</span>
            </div>
            <div className="mt-8 overflow-hidden rounded-sheet border border-line shadow-lg shadow-edge max-md:hidden">
              <iframe src="/?demo" title="DesignHub Review, sample data" loading="lazy" className="block h-[42rem] w-full bg-canvas" />
            </div>
            <a href="/?demo" className="mt-6 inline-flex h-11 items-center rounded-control bg-ink px-5 text-body font-medium text-canvas md:hidden">Open the demo</a>
          </div>
        </section>

        <section id="install" className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-[1fr_2fr] md:px-6 md:py-24">
            <div>
              <h2 className="text-title text-ink">Install</h2>
              <p className="mt-3 text-body text-ink-muted">A Claude Code plugin: the MCP server, the hooks and two skills. With no <code className="font-mono text-code text-ink">design/</code> yet, Claude proposes one from your existing CSS.</p>
            </div>
            <div className="grid min-w-0 content-start gap-3">
              <Copy text="/plugin marketplace add bezdock/designhub" />
              <Copy text="/plugin install designhub@designhub" />
              <p className="mt-2 text-body-sm text-ink-muted">Then add the CI check, so approvals only count when they come from the review app:</p>
              <Copy text="uses: bezdock/designhub/check@main" />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-6 text-caption text-ink-faint md:px-6">
          <Mark size={16} />DesignHub
          <a href="/setup" className="ml-auto hover:text-ink">Set up sign-in</a>
        </div>
      </footer>
    </div>
  );
}
