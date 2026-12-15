import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { ReviewItem } from '@designhub/format/core';
import { fixtureFiles } from '../lib/demo';
import { Button } from '../ui/Button';
import { BezdockLockup, Icon, Mark } from '../ui/Icon';
import { ItemRow } from '../ui/ItemRow';
import { Ask, Diff, Input, Out, Say, Screen, Spinner, Tool, User } from './Cli';
import { Generate } from './Generate';
import data from './story.json';
import { FIXED, PAGE, TOKEN } from './story-consts';
import { Tiles } from './Tiles';

const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- the story, computed from the sample repo (Ledgerline) ---------- */


/** Precomputed by story.ts with the real format library (see test/story.test.ts), so none of it ships here. */
const story = { ...data, item: data.item as ReviewItem };
type Story = typeof story;
const useStory = () => story;

/* ---------- timeline ---------- */

const CHAPTERS = [
  { id: 'read', label: 'Reads the system', at: 0 },
  { id: 'blocked', label: 'Gets blocked', at: 4200 },
  { id: 'propose', label: 'Proposes a token', at: 8600 },
  { id: 'review', label: 'You review', at: 14200 },
  { id: 'commit', label: 'It ships', at: 20400 },
] as const;
const END = 26500;

/** The loop opens on the review step: the first frame shows DesignHub with the agent's proposal in it. */
const START = 14200;

function useTimeline() {
  const [t, setT] = useState(calm() ? END - 1 : START);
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
const between = (t: number, a: number, b: number) => t >= a && t < b;
const typed = (t: number, from: number, text: string, cps = 38) => text.slice(0, Math.max(0, Math.floor(((t - from) / 1000) * cps)));

/* ---------- panes ---------- */

/** The commit the review app writes in the story; the same sha shows in its toast and in git log. */
const SHA = '4e1b9d2';
const ASK = 'Add an overdue badge to ledger rows';
const ASK2 = 'Approved. Pull it and check the page.';

/** Claude Code in ~/ledgerline, step by step. Every tool result is DesignHub's real output for the sample repo. */
function Terminal({ t }: { t: number }) {
  const body = useRef<HTMLDivElement>(null);
  const shown = Math.floor(t / 250);
  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight }); }, [shown]);
  const sent1 = after(t, 1500);
  const sent2 = after(t, 21400);
  const busy = between(t, 1500, 13000) || between(t, 21400, 25000);
  const busyFrom = t >= 21400 ? 21400 : 1500;
  const input = !sent1 ? typed(t, 300, ASK) : after(t, 20600) && !sent2 ? typed(t, 20600, ASK2) : '';
  return (
    <div ref={body} className="h-full overflow-y-auto p-4">
      <Screen>
        {sent1 && <User>{ASK}</User>}
        {after(t, 1900) && (
          <Tool name="designhub - design_manifest (MCP)" tone={after(t, 2500) ? 'ok' : 'run'}>
            {after(t, 2500) && <Out><div className="line-clamp-2 break-all">{story.manifest}</div></Out>}
          </Tool>
        )}
        {after(t, 4200) && (
          <Tool name="Update" args={PAGE} tone={after(t, 4700) ? 'err' : 'run'}>
            {after(t, 4700) && (
              <Out className="text-reject">
                <div>Error: PreToolUse:Edit hook denied this tool</div>
                <div>Use design tokens, not raw values:</div>
                {story.hook.map((l) => <div key={l}>{l}</div>)}
              </Out>
            )}
          </Tool>
        )}
        {after(t, 6400) && <Say>The hook blocked two raw values. The nearest color token is focus, which is wrong for an overdue state, so I'll propose a semantic token for review.</Say>}
        {after(t, 8600) && (
          <Tool name="designhub - design_propose (MCP)" args={`kind: "tokens", name: "color", content: {"color":{"status":{"overdue":{"$value":"{color.clay.600}"}}}}, reason: "Overdue state on ledger rows needs a semantic color"`} tone={after(t, 11000) ? 'ok' : 'run'}>
            {after(t, 11000) && <Out><div>rev {story.rev.proposed} · wrote {story.item.path} in_review</div><div>ok</div></Out>}
          </Tool>
        )}
        {between(t, 9200, 11000) && <Ask call="designhub - design_propose(kind: &quot;tokens&quot;, name: &quot;color&quot;, …) (MCP)" detail="Write a design change for human review (never approved)." options={['Yes', "Yes, and don't ask again for designhub - design_propose", 'No, and tell Claude what to do differently (esc)']} />}
        {after(t, 11600) && (
          <Tool name="Update" args={PAGE} tone={after(t, 12100) ? 'ok' : 'run'}>
            {after(t, 12100) && <Out><div>Updated {PAGE} with 1 addition</div><Diff n={4} add>{FIXED}</Diff></Out>}
          </Tool>
        )}
        {after(t, 13000) && <Say>Proposed <span className="font-mono">{TOKEN}</span> on PR #12. It's waiting for your review in DesignHub; the badge already uses it.</Say>}
        {sent2 && <User>{ASK2}</User>}
        {after(t, 21800) && (
          <Tool name="Bash" args="git pull && git log -1 --oneline --name-status" tone={after(t, 22300) ? 'ok' : 'run'}>
            {after(t, 22300) && <Out more={story.written.length - 2}><div className="text-ink">{SHA} design: approve token {TOKEN}</div>{story.written.slice(0, 2).map((p) => <div key={p}>M {p}</div>)}</Out>}
          </Tool>
        )}
        {after(t, 23000) && (
          <Tool name="designhub - design_check (MCP)" args={`paths: ["${PAGE}"]`} tone={after(t, 23500) ? 'ok' : 'run'}>
            {after(t, 23500) && <Out><div>rev {story.rev.approved} · check 1 path</div><div>{story.check.length ? story.check.join('\n') : 'ok'}</div></Out>}
          </Tool>
        )}
        {after(t, 25000) && <Say>The token is approved on main's way in, and the page passes the check.</Say>}
        {busy && <Spinner ms={t - busyFrom} />}
        <Input text={input} caret={!busy} hint={sent1 ? undefined : 'Try "fix typecheck errors"'} />
      </Screen>
    </div>
  );
}

/** The review app's inbox and detail, as they look for this one proposal. */
function Review({ t, story }: { t: number; story: Story }) {
  const listed = after(t, 11000) && !after(t, 19000);
  const selected = after(t, 15000);
  const pressed = between(t, 18000, 18300);
  const toast = between(t, 18300, 21000);
  const done = after(t, 19000);
  return (
    <div className="relative flex h-full flex-col bg-canvas">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        <Mark size={18} /><span className="text-body-sm font-medium text-ink">DesignHub</span>
        <span className="ml-auto truncate font-mono text-code text-ink-faint">ledgerline · PR #12</span>
      </div>
      <div className={`grid min-h-0 flex-1 grid-cols-1 ${selected && !done ? 'sm:grid-cols-[minmax(0,11rem)_1fr]' : ''}`}>
        <aside className={`border-line bg-panel py-2 sm:border-r ${selected && !done ? 'max-sm:hidden' : ''}`} aria-label="Pending review">
          <div className="flex items-end justify-between px-4 pt-2 pb-1">
            <span className="text-title-sm text-ink">To review</span>
            <span className="font-mono text-code text-ink-muted">{listed ? 1 : 0} {listed ? 'item' : 'items'}</span>
          </div>
          {listed && (
            <ul role="listbox" aria-label="Proposals in this pull request" className="dh-enter mt-2">
              <ItemRow item={story.item} selected={selected} change="added" errors={0} thumb={<span className="size-10 shrink-0 rounded-control border border-line" style={{ background: story.themes[0]!.css }} />} onSelect={() => {}} />
            </ul>
          )}
          {!listed && (
            <div className="px-4 py-8 text-center">
              <span className="mx-auto inline-flex size-10 items-center justify-center rounded-full border border-line bg-raised text-status-approved shadow-md shadow-edge"><Icon name="check" size={18} /></span>
              <p className="mt-3 text-body-sm font-medium text-ink">All caught up</p>
              <p className="mt-1 text-caption text-ink-muted">When agents propose design changes, they show up here.</p>
            </div>
          )}
        </aside>
        {selected && !done && (
        <div className="min-w-0 overflow-hidden p-4">
            <div className="dh-enter grid gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-caption text-ink-muted">Token · new in this pull request</p>
                  <p className="truncate font-mono text-title-sm text-ink">{TOKEN}</p>
                </div>
                <Button variant="approve" tabIndex={-1} className={`shrink-0 transition-transform duration-(--motion-duration-fast) ${pressed ? 'scale-95' : ''}`}><Icon name="check" size={16} />Approve</Button>
              </div>
              <div className="dh-canvas grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3 rounded-panel border border-line p-3">
                {story.themes.map((x) => (
                  <figure key={x.theme} className="rounded-control border border-line p-3 shadow-sm" style={x.surface}>
                    <span className="inline-block h-7 w-11 rounded-control border border-line shadow-edge" style={{ background: x.css }} />
                    <figcaption className="mt-2 font-mono text-code opacity-80">{x.theme} · {x.text}</figcaption>
                  </figure>
                ))}
              </div>
              <div className="grid gap-1.5">
                {story.themes.map((c) => (
                  <div key={c.theme} className="flex items-center justify-between gap-2 rounded-control border border-line px-3 py-2" style={{ background: c.bg, color: c.css }}>
                    <span className="text-body-sm">{c.theme} sample</span>
                    <span className="shrink-0 font-mono text-code tabular-nums">Lc {c.lc.toFixed(1)} · {c.wcag.toFixed(2)}:1</span>
                  </div>
                ))}
              </div>
            </div>
        </div>
        )}
      </div>
      {toast && (
        <div className="dh-enter absolute inset-x-3 bottom-3 flex items-start gap-2 rounded-panel border border-line bg-raised px-4 py-3 text-body-sm text-ink shadow-lg shadow-edge sm:left-auto sm:max-w-sm">
          <Icon name="check" size={16} className="mt-0.5 shrink-0 text-status-approved" />Approved token {TOKEN} · {SHA} on PR #12
        </div>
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
        <div className="flex h-10 items-center border-b border-line pr-2 pl-4">
          <span className="truncate font-mono text-code text-ink-faint">{showReview ? <><span className="md:hidden">designhub.bezdock.com</span><span className="max-md:hidden">claude · ~/ledgerline</span></> : 'claude · ~/ledgerline'}</span>
          <button type="button" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'} className="ml-auto inline-flex size-8 items-center justify-center rounded-control text-ink-faint hover:bg-sunken hover:text-ink">
            <Icon name={playing ? 'pause' : 'play'} size={16} />
          </button>
        </div>
        <div className={`grid h-[23rem] sm:h-[27rem] md:h-[34rem] ${showReview ? 'md:grid-cols-[2fr_3fr]' : 'md:grid-cols-[1fr_1fr]'}`}>
          <div className={`min-h-0 bg-sunken md:block md:border-r md:border-line ${showReview ? 'max-md:hidden' : ''}`}><Terminal t={t} /></div>
          <div className={`min-h-0 ${showReview ? '' : 'max-md:hidden'}`}><Review t={t} story={story} /></div>
        </div>
      </div>
      <ol className="mt-4 grid grid-cols-5 gap-2" aria-label="Steps">
        {CHAPTERS.map((c, k) => {
          const end = CHAPTERS[k + 1]?.at ?? END;
          const fill = Math.min(1, Math.max(0, (t - c.at) / (end - c.at)));
          return (
            <li key={c.id}>
              <button type="button" onClick={() => jump(c.at)} aria-label={`${k + 1}. ${c.label}`} aria-current={chapter.id === c.id ? 'step' : undefined} className="group grid w-full gap-2 py-2 text-left">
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
  // phones show one pane at a time, so there is a single scroll area
  const [pane, setPane] = useState<'files' | 'file'>('file');
  const tab = (k: 'files' | 'file', label: string) => (
    <button type="button" role="tab" aria-selected={pane === k} onClick={() => setPane(k)}
      className={`h-10 min-w-0 truncate rounded-control px-3 text-body-sm ${pane === k ? 'bg-raised text-ink shadow-edge ring-1 ring-line' : 'text-ink-muted'} ${k === 'file' ? 'font-mono text-code' : ''}`}>{label}</button>
  );
  const raw = all[open] ?? '';
  const text = useMemo(() => { if (!open.endsWith('.json')) return raw; try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; } }, [open, raw]);
  return (
    <div className="grid min-w-0 gap-3">
    <div role="tablist" aria-label="Folder view" className="grid grid-cols-2 gap-1 rounded-panel border border-line bg-sunken p-1 md:hidden">
      {tab('files', 'Files')}{tab('file', open.split('/').at(-1) ?? open)}
    </div>
    <div className="grid min-w-0 overflow-hidden rounded-sheet border border-line bg-panel shadow-md shadow-edge md:grid-cols-[15rem_1fr]">
      <ul className={`border-line py-2 md:max-h-[26rem] md:overflow-y-auto md:border-r ${pane === 'files' ? '' : 'max-md:hidden'}`}>
        {paths.map((p) => {
          const parts = p.split('/');
          const dir = parts.slice(1, -1).join('/');
          return (
            <li key={p}>
              <button type="button" onClick={() => { setOpen(p); setPane('file'); }} aria-current={open === p ? 'true' : undefined}
                className={`w-full truncate px-4 py-1 text-left max-md:py-2.5 font-mono text-code transition-colors duration-(--motion-duration-fast) ${open === p ? 'bg-selection text-ink' : 'text-ink-muted hover:text-ink'}`}>
                {dir && <span className="text-ink-faint">{dir}/</span>}{parts.at(-1)}
              </button>
            </li>
          );
        })}
      </ul>
      <div className={`min-w-0 ${pane === 'file' ? '' : 'max-md:hidden'}`}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2 font-mono text-code text-ink-faint">
          <span className="truncate">{open}</span><span className="shrink-0">{raw.length.toLocaleString()} bytes</span>
        </div>
        <pre className="max-h-[23.5rem] max-md:max-h-80 overflow-auto py-3 font-mono text-code leading-relaxed">
          {text.split('\n').slice(0, 160).map((l, i) => (
            <div key={i} className="flex"><span className="w-10 shrink-0 pr-3 text-right text-ink-faint select-none">{i + 1}</span><span className="pr-4 whitespace-pre text-ink">{l}</span></div>
          ))}
        </pre>
      </div>
    </div>
    </div>
  );
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-panel border border-line bg-panel py-1.5 pr-1.5 pl-4 shadow-edge">
      <code className="min-w-0 flex-1 py-1 font-mono text-code text-ink [overflow-wrap:anywhere]">{text}</code>
      <button type="button" aria-label={`Copy ${text}`} onClick={() => { void navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}
        className="h-8 shrink-0 rounded-control px-2 text-caption text-ink-muted hover:bg-sunken hover:text-ink">{done ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

/* ---------- page ---------- */

export function Landing({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <div className="min-h-dvh overflow-x-clip">
      <a href="#main" className="sr-only z-40 rounded-control bg-raised px-3 py-2 text-body-sm text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:px-6">
          <a href="/" className="inline-flex items-center gap-3 text-title-sm text-ink"><Mark size={22} />DesignHub</a>
          {/* same links, order and sizes as siteHeader() in scripts/docs.mjs */}
          <nav aria-label="Site" className="ml-auto flex items-center gap-1 text-body-sm">
            <a href="/docs/" className="inline-flex h-9 items-center rounded-control px-2 text-ink-muted hover:text-ink sm:px-3">Docs</a>
            <a href="/tools/contrast" className="hidden h-9 items-center rounded-control px-3 text-ink-muted hover:text-ink sm:inline-flex">Tools</a>
            <a href="/app?demo" className="inline-flex h-9 items-center rounded-control px-2 text-ink-muted hover:text-ink sm:px-3">Demo</a>
            <a href="https://github.com/bezdock/designhub" rel="noopener" className="hidden h-9 items-center rounded-control px-3 text-ink-muted hover:text-ink sm:inline-flex">GitHub</a>
            <a href={signedIn ? '/app' : '/app?signin'} className="ml-2 inline-flex h-9 items-center rounded-control border border-line bg-raised px-2 font-medium text-ink hover:bg-sunken sm:px-3">{signedIn ? 'Open app' : 'Sign in'}</a>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto max-w-6xl px-4 pt-14 pb-16 md:px-6 md:pt-20">
          <h1 className="max-w-3xl text-[clamp(2rem,5.2vw,3.5rem)] leading-[1.05] font-semibold tracking-[-0.035em] text-ink">Agents design it. You approve it. The code follows.</h1>
          <p className="mt-5 max-w-2xl text-body text-ink-muted md:text-title-sm md:font-normal md:leading-relaxed">
            Claude Code designs screens, tokens and components as files in your repo, with versions to compare. You and your team review them on the pull request and keep one. DesignHub builds approved screens as React, Expo or HTML, and stops agents from drifting off the system afterwards.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="/app?demo" className="inline-flex h-11 items-center rounded-control bg-ink px-5 text-body font-medium text-canvas hover:opacity-90">Open the demo</a>
            <a href="#install" className="inline-flex h-11 items-center rounded-control border border-line bg-raised px-5 text-body font-medium text-ink shadow-sm shadow-edge hover:bg-sunken">Install the plugin</a>
          </div>
          <div className="mt-12 md:mt-16"><Flow /></div>
          <p className="mt-3 text-caption text-ink-faint">Played from the sample repo. The manifest, hook messages, proposal result, contrast and committed files are DesignHub's real output.</p>
        </section>

        <section className="border-t border-line" aria-labelledby="generate">
          <div className="mx-auto max-w-6xl px-4 py-16 md:px-6 md:py-24">
            <h2 id="generate" className="max-w-xl text-title text-ink">From a prompt to versions to code.</h2>
            <p className="mt-3 max-w-2xl text-body text-ink-muted">Ask for a screen and the agent writes it to <code className="font-mono text-code text-ink">design/screens</code>, with its states, interactions and versions. You keep one. <code className="font-mono text-code text-ink">designhub gen</code> builds it without a model, so the same screen gives the same code every time. A shared brand repo keeps every product on one kit.</p>
            <div className="mt-10"><Generate /></div>
            <p className="mt-4 text-caption text-ink-faint">The sample repo's own screens and CLI output.</p>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto max-w-6xl px-4 py-16 md:px-6 md:py-24">
            <h2 className="max-w-xl text-title text-ink">What it checks, so you don't have to.</h2>
            <p className="mt-3 max-w-xl text-body text-ink-muted">Each part of DesignHub does one job. These are small and they loop while they're on screen.</p>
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
                <p className="mt-3 text-body text-ink-muted">Every proposal renders as the design itself, in each theme, with contrast measured. Approve, or reject with a note; each decision is a commit on the agent's pull request.<span className="max-md:hidden"> Below is the app, running on sample data.</span></p>
              </div>
              <span className="font-mono text-code text-ink-faint max-md:hidden">j k move · a approve · r reject</span>
            </div>
            <div className="mt-8 overflow-hidden rounded-sheet border border-line shadow-lg shadow-edge max-md:hidden">
              <iframe src="/app?demo" title="DesignHub Review, sample data" loading="lazy" className="block h-[42rem] w-full bg-canvas" />
            </div>
            <a href="/app?demo" className="mt-6 inline-flex h-11 items-center rounded-control bg-ink px-5 text-body font-medium text-canvas md:hidden">Open the demo</a>
          </div>
        </section>

        <section id="install" className="border-t border-line">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-16 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:px-6 md:py-24">
            <div>
              <h2 className="text-title text-ink">Install</h2>
              <p className="mt-3 text-body text-ink-muted">A Claude Code plugin: the MCP server, the hooks and two skills. With no <code className="font-mono text-code text-ink">design/</code> yet, Claude proposes one from your existing CSS.</p>
            </div>
            <div className="grid min-w-0 grid-cols-1 content-start gap-3">
              <Copy text="/plugin marketplace add bezdock/designhub" />
              <Copy text="/plugin install designhub@designhub" />
              <p className="mt-2 text-body-sm text-ink-muted">Then add the CI check, so approvals only count when they come from the review app:</p>
              <Copy text="uses: bezdock/designhub/check@v1" />
              <p className="mt-2 text-body-sm text-ink-muted">Or do both for the whole team in one step. Commit what it writes; Cursor, Codex CLI and Gemini CLI work with <code className="whitespace-nowrap font-mono text-code text-ink">--agent</code>.</p>
              <Copy text="npx @bezdock/designhub init" />
            </div>
          </div>
        </section>
        <section className="border-t border-line bg-panel">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 md:flex-row md:items-center md:justify-between md:px-6 md:py-20">
            <div className="max-w-xl">
              <h2 className="text-title text-ink">Try it on the sample repo.</h2>
              <p className="mt-2 text-body text-ink-muted">The demo runs the review app on 25 sample proposals. Nothing is written to GitHub.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a href="/app?demo" className="inline-flex h-11 items-center rounded-control bg-ink px-5 text-body font-medium text-canvas hover:opacity-90">Open the demo</a>
              <a href={signedIn ? '/app' : '/app?signin'} className="inline-flex h-11 items-center rounded-control border border-line bg-raised px-5 text-body font-medium text-ink shadow-sm shadow-edge hover:bg-sunken">{signedIn ? 'Open app' : 'Sign in with GitHub'}</a>
            </div>
          </div>
        </section>
      </main>

      {/* Bezdock footer (bezdock.com guidelines): trademark notice left, maker lockup right; .bz-footer type, colour, rule and spacing; stacks on phones */}
      <footer className="mx-auto max-w-6xl px-4 md:px-6">
        <div className="flex flex-col items-start gap-x-6 gap-y-3 border-t border-line pt-6 pb-9 text-body text-ink-muted sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <span>&copy; 2026 Bezdock&trade;. All rights reserved.</span>
          <div className="grid grid-cols-2 gap-x-8 gap-y-2 sm:flex sm:gap-x-4">
            <nav aria-label="Product" className="grid content-start gap-2 sm:flex sm:gap-x-4">
              <a href="/docs/" className="hover:text-ink">Docs</a>
              <a href="/tools/contrast" className="hover:text-ink">Contrast checker</a>
              <a href="/tools/tokens" className="hover:text-ink">Token checker</a>
              <a href="https://github.com/bezdock/designhub" rel="noopener" className="hover:text-ink">GitHub</a>
            </nav>
            <nav aria-label="Legal" className="grid content-start gap-2 sm:flex sm:gap-x-4">
              <a href="/privacy" className="hover:text-ink">Privacy</a>
              <a href="/terms" className="hover:text-ink">Terms</a>
              <a href="/security" className="hover:text-ink">Security</a>
            </nav>
          </div>
          <span className="inline-flex items-center gap-[0.35em]">DesignHub is a tool by <BezdockLockup className="text-title-sm" /></span>
        </div>
      </footer>
    </div>
  );
}
