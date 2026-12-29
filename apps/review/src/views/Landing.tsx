import { type ReactNode, type Ref, useCallback, useEffect, useRef, useState } from 'react';
import { BezdockLockup, Mark } from '../ui/Icon';
import { ThemeSwitch } from '../ui/ThemeSwitch';
import { Out, Say, Screen, Tool, User } from './Cli';
import gen from './generate.json';
import { useNear } from '../lib/near';
import { Cloud } from './Cloud';
import { Mesh } from './Mesh';
import { Split, useRenders } from './Rendered';
import story from './story.json';
import { LINE, PAGE } from './story-consts';

const H2 = 'text-[clamp(2rem,calc((100vw-2.25rem)*.086),4rem)] leading-none font-[650] tracking-[-.045em] text-balance text-ink';
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Short commit ids for the demo, from the message, so the same decision gives the same id. */
function sha(s: string) {
  let h = 2166136261;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 7);
}

function Kb({ children, hot }: { children: string; hot?: boolean }) {
  return <kbd className={`inline-flex h-5 min-w-5 items-center justify-center rounded-sm border px-1 font-mono text-code transition-colors duration-(--motion-duration-fast) ${hot ? 'border-accent bg-accent text-on-approve' : 'border-line bg-raised text-ink'}`}>{children}</kbd>;
}

function useCopy() {
  const [done, setDone] = useState('');
  const copy = (text: string) => { void navigator.clipboard?.writeText(text); setDone(text); setTimeout(() => setDone(''), 1400); };
  return { done, copy };
}

/** A terminal window. Terminals stay dark in both themes, as they are on most screens. */
function Term({ title, children, className = '', right, tabs, ref }: { title?: string; children: ReactNode; className?: string; right?: ReactNode; tabs?: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} data-theme="dark" className={`flex min-w-0 flex-col overflow-hidden rounded-sheet border border-line bg-canvas text-ink shadow-lg shadow-edge ${className}`}>
      <div className="flex min-h-10 items-center gap-1.5 border-b border-line px-3.5 py-2.5">
        {tabs ?? [0, 1, 2].map((i) => <i key={i} className="size-2.25 rounded-full bg-line" />)}
        {title && <span className="ml-2 truncate font-mono text-code text-ink-faint">{title}</span>}
        {right && <span className="ml-auto">{right}</span>}
      </div>
      {children}
    </div>
  );
}

/* ---------- hero: one screen, from a prompt to code ---------- */

const ASK = 'design the ledger screen: balance, entries, add expense';
/** designhub-native output for the sample repo: the ledger screen's rev, and `gen ledger --target react`. */
const NEW_OUT = 'design/screens/ledger.screen rev 9dea14a4c280';
const GEN_OUT = ['src/screens/Ledger.tsx 73 lines', 'src/screens/dh.tsx 48 lines', 'src/screens/dh.css 10 lines'];
const HERO = 'ledger';
const REVIEW_MSG = 'design: review, approve 1';
const STEPS = [['Ask', 0], ['Files', 48], ['Review', 80], ['Approve', 112], ['Commit', 132]] as const;
/** Which hero pane each step is about: the agent, the design folder, the review card, the commit. */
const PANE = [0, 1, 2, 2, 3] as const;
const END = 175;
const TICK = 70;

function useRelay() {
  const [t, setT] = useState(calm() ? STEPS[4][1] + 20 : 0);
  const hold = useRef(0);
  useEffect(() => {
    if (calm()) return;
    const iv = setInterval(() => { if (Date.now() > hold.current) setT((x) => (x + 1) % END); }, TICK);
    return () => clearInterval(iv);
  }, []);
  const step = STEPS.reduce((a, [, at], i) => (t >= at ? i : a), 0);
  return { t, step, jump: (i: number) => { setT(STEPS[i]![1] + 1); hold.current = Date.now() + 5000; } };
}

function Transcript({ step, t }: { step: number; t: number }) {
  const typed = step === 0 ? ASK.slice(0, Math.floor(t * 1.2)) : '';
  return (
    <div className="flex min-h-75 flex-1 flex-col gap-3 p-4">
      <div className="rounded-panel border border-accent/45 px-2.5 py-2 font-mono text-code text-ink"><span className="text-accent">✻</span> Welcome to Claude Code <span className="text-ink-faint">· ~/ledgerline</span></div>
      <Screen>
        {step >= 1 && <User>{ASK}</User>}
        {step >= 1 && <Say>I'll write it as a screen file, using your tokens and components.</Say>}
        {step >= 1 && <Tool name="designhub - design_screen (MCP)" args={'args: ["new", "screen", "ledger"]'}><Out>{NEW_OUT}</Out></Tool>}
        {step >= 2 && <Tool name="Bash" args="gh pr create --fill"><Out>Opened pull request #7</Out></Tool>}
        {step >= 2 && <Say>It's on PR #7, waiting for your review in DesignHub.</Say>}
        {step >= 4 && <Tool name="Bash" args="git pull && designhub gen ledger --target react"><Out>{GEN_OUT.map((l) => <div key={l}>{l}</div>)}</Out></Tool>}
      </Screen>
      <div className="mt-auto flex rounded-panel border border-line-strong px-3 py-2 font-mono text-code">
        <span className="w-[2ch] shrink-0">&gt;</span><span className="min-w-0 flex-1">{typed}{step === 0 && <span className="dh-caret" />}</span>
      </div>
    </div>
  );
}

/** The same session in the desktop app's Code tab: your message, Claude's replies, tool calls as rows. */
function Desktop({ step, t }: { step: number; t: number }) {
  const row = (name: string, note: string) => (
    <div className="flex items-center gap-2 rounded-control border border-line px-3 py-2 font-mono text-code"><span className="min-w-0 flex-1 truncate">{name}</span><span className="shrink-0 text-status-approved">{note}</span></div>
  );
  return (
    <div className="flex min-h-75 flex-1 flex-col bg-panel text-ink">
      <div className="flex gap-1.5 border-b border-line px-4 py-2.5 text-body-sm"><b className="font-medium">ledgerline</b><span className="text-ink-muted">· Code</span></div>
      <div className="flex flex-1 flex-col gap-2 p-4 text-body-sm">
        {step >= 1 && <div className="dh-enter self-end rounded-panel bg-sunken px-3 py-2">{ASK}</div>}
        {step >= 1 && <p className="dh-enter">I'll write it as a screen file, using your tokens and components.</p>}
        {step >= 1 && row('designhub · design_screen', '+25 lines')}
        {step >= 2 && row('gh pr create --fill', '#7')}
        {step >= 2 && <p className="dh-enter">It's on PR #7, waiting for your review in DesignHub.</p>}
        {step >= 4 && row('designhub gen ledger --target react', '3 files')}
      </div>
      <div className="m-3 flex items-center gap-2 rounded-panel border border-line px-3 py-2 text-body-sm text-ink-muted">
        <span className="min-w-0 flex-1 truncate text-ink">{step === 0 ? ASK.slice(0, Math.floor(t * 1.2)) : 'Reply to Claude'}</span>
      </div>
    </div>
  );
}

const TREE = [['brand.md', '', 0], ['components/', '', 0], ['fixtures/', '', 0], ['ledger.json', '+12', 1], ['flows/', '', 0], ['screens/', '', 0], ['ledger.screen', '+25', 1], ['ledgers.screen', '', 1], ['tokens/', '', 0], ['manifest.json', '', 0]] as const;
const GLASS = 'rounded-sheet border border-line bg-panel/75 shadow-lg shadow-edge backdrop-blur-xl backdrop-saturate-150';
const PASS = story.themes.flatMap((x) => x.pairs).filter((x) => x.wcag >= 4.5).length;
const PAIRS = story.themes.flatMap((x) => x.pairs).length;

/** The line a change travels along between two panes. */
function Wire({ on }: { on: boolean }) {
  return <div aria-hidden className="dh-wire" data-on={on || undefined}><i /></div>;
}

function Hero() {
  const { t, step, jump } = useRelay();
  const [view, setView] = useState<'term' | 'desk'>('term');
  const { ref, near } = useNear<HTMLDivElement>('0px');
  const render = useRenders([HERO], near);
  const live = (on: boolean) => `transition-[opacity,scale] duration-(--motion-duration-slow) ${on ? '' : 'lg:opacity-70'}`;
  const seg = (on: boolean) => `h-6 rounded-sm px-2.5 text-caption ${on ? 'bg-raised text-ink' : 'text-ink-faint'}`;
  const lc = story.themes.map((x) => x.pairs[0]!.lc).join(' / ');
  const panes = useRef<(HTMLElement | null)[]>([]);
  const pane = (i: number) => (el: HTMLElement | null) => { panes.current[i] = el; };
  const steps = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="relative isolate mt-8">
      <Mesh step={PANE[step]!} panes={panes} avoid={steps} />
      <div ref={steps} role="group" aria-label="Steps" className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
        {STEPS.map(([label], i) => (
          <button key={label} type="button" onClick={() => jump(i)} aria-pressed={i === step}
            className={`flex h-9 shrink-0 items-center gap-2 rounded-full border px-3 text-body-sm transition-colors duration-(--motion-duration-base) ${i === step ? 'border-ink bg-ink text-canvas' : i < step ? 'border-line text-ink' : 'border-line text-ink-muted'}`}>
            <span className="font-mono text-caption">0{i + 1}</span>{label}
          </button>
        ))}
      </div>
      <div className="mt-3.5 grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_2.25rem_minmax(0,.8fr)_2.25rem_minmax(0,.95fr)]">
        <Term ref={pane(0)} className={live(step <= 1 || step === 4)} right={
          <span role="group" aria-label="View" className="flex gap-0.5 rounded-control bg-panel p-0.5">
            <button type="button" aria-pressed={view === 'term'} onClick={() => setView('term')} className={seg(view === 'term')}>Terminal</button>
            <button type="button" aria-pressed={view === 'desk'} onClick={() => setView('desk')} className={seg(view === 'desk')}>Desktop app</button>
          </span>
        }>
          {view === 'term' ? <Transcript step={step} t={t} /> : <Desktop step={step} t={t} />}
        </Term>
        <Wire on={step === 1} />
        <div ref={pane(1)} className={`${GLASS} p-4 font-mono text-code ${live(step >= 1 && step <= 2)}`}>
          <div className="font-medium text-ink">design/</div>
          {TREE.map(([n, d, depth]) => (
            <div key={n} className={`flex gap-3 leading-loose transition-opacity duration-(--motion-duration-slow) ${d && step < 1 ? 'opacity-30' : ''}`} style={{ paddingLeft: `calc(var(--spacing-4) * ${depth})` }}>
              <span className={d ? 'text-accent' : 'text-ink'}>{n}</span>
              <span className="ml-auto text-accent">{step >= 1 ? d : ''}</span>
            </div>
          ))}
        </div>
        <Wire on={step === 2} />
        <div ref={pane(2)} className={`${GLASS} p-4 ${live(step >= 2)}`}>
          <div className="flex items-center gap-2">
            <b className="text-body-sm font-semibold text-ink">{HERO}</b>
            <span className="rounded-full border border-line px-2 text-caption text-ink-muted">screen</span>
            <span className={`ml-auto text-caption ${step >= 3 ? 'text-status-approved' : 'text-ink-muted'}`}>{step >= 3 ? 'Approved' : step >= 2 ? 'In review' : 'Not proposed'}</span>
          </div>
          <Split className={`mx-auto my-4 w-[min(12.5rem,70%)] transition-opacity duration-(--motion-duration-slow) ${step >= 2 ? '' : 'opacity-35'}`} light={render(HERO, 'light')} dark={render(HERO, 'dark')} title={HERO} />
          <div className="flex items-center justify-between gap-2 font-mono text-code text-ink-muted"><span>Lc {lc} · {PASS} of {PAIRS} pass</span><span className="inline-flex items-center gap-1.5"><Kb hot={step === 3}>a</Kb> approve</span></div>
        </div>
      </div>
      <p ref={pane(3)} className={`mt-3.5 rounded-panel border px-4 py-3 font-mono text-code transition-[opacity,border-color] duration-(--motion-duration-slow) ${step >= 4 ? 'border-accent/45' : 'border-dashed border-line opacity-60'}`}>
        <span className="text-accent">{sha(REVIEW_MSG)}</span> {REVIEW_MSG} <span className="text-ink-muted">· ledgerline#7 · then designhub gen builds it</span>
      </p>
    </div>
  );
}

/* ---------- review demo: the page takes the keys ---------- */

const QUEUE = [
  { id: 'welcome', note: 'Create a ledger or join one' },
  { id: 'landing', note: 'Landing, version A' },
  { id: 'landing.b', note: 'Landing, version B' },
  { id: 'ledgers', note: 'Your ledgers, with empty and loading states' },
] as const;
type Decision = 'approve' | 'reject';
const SEED = ['design: review, approve 4', 'design: review, approve 2, reject 1', 'design: propose ledgers screen', 'design: review, approve 3', 'design: init'];

function ReviewDemo() {
  const { ref, near } = useNear<HTMLElement>();
  const render = useRenders(QUEUE.map((q) => q.id), near);
  const [cur, setCur] = useState(0);
  const [queued, setQueued] = useState<Record<string, Decision>>({});
  const [log, setLog] = useState(SEED);
  const [fresh, setFresh] = useState(false);
  const decide = useCallback((d: Decision) => {
    setQueued((q) => {
      const next = { ...q, [QUEUE[cur]!.id]: d };
      const open = QUEUE.findIndex((x) => !next[x.id]);
      if (open >= 0) setCur(open);
      return next;
    });
  }, [cur]);
  const submit = useCallback(() => {
    const n = Object.values(queued);
    if (!n.length) return;
    const a = n.filter((x) => x === 'approve').length, r = n.length - a;
    setLog((l) => [`design: review, ${[a ? `approve ${a}` : '', r ? `reject ${r}` : ''].filter(Boolean).join(', ')}`, ...l].slice(0, 5));
    setFresh(true);
    setQueued({});
    setCur(0);
  }, [queued]);
  useEffect(() => {
    if (!near) return;
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input,textarea')) return;
      const f = { j: () => setCur((c) => Math.min(QUEUE.length - 1, c + 1)), k: () => setCur((c) => Math.max(0, c - 1)), a: () => decide('approve'), r: () => decide('reject'), s: submit }[e.key];
      f?.();
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [near, decide, submit]);
  const item = QUEUE[cur]!;
  const count = Object.keys(queued).length;
  return (
    <section ref={ref} id="review" className="scroll-mt-20 pt-16 md:pt-28">
      <h2 className={H2}>Try it.<span className="max-md:hidden"> This page takes the keys.</span></h2>
      <p className="mt-4 max-w-2xl text-body text-ink-muted md:hidden">Pick a screen, then approve it or ask for changes. Decisions queue up; submitting writes one commit on the agent's pull request.</p>
      <p className="mt-4 max-w-2xl text-body text-ink-muted max-md:hidden">
        Press <Kb>j</Kb> <Kb>k</Kb> to move, <Kb>a</Kb> to approve, <Kb>r</Kb> to ask for changes and <Kb>s</Kb> to submit. Decisions queue up; submitting writes one commit on the agent's pull request.
      </p>
      <div className="mt-5.5 grid grid-cols-1 items-start gap-3 lg:grid-cols-[17.5rem_minmax(0,1fr)_20rem]">
        <ul aria-label="Screens in review" className={`p-1.5 ${GLASS}`}>
          {QUEUE.map((q, i) => {
            const d = queued[q.id];
            return (
              <li key={q.id}>
                <button type="button" onClick={() => setCur(i)} aria-current={i === cur || undefined}
                  className={`flex w-full items-center gap-3 rounded-panel px-3 py-2.5 text-left transition-colors duration-(--motion-duration-fast) ${i === cur ? 'bg-selection' : 'hover:bg-sunken'}`}>
                  <span className="min-w-0 flex-1"><b className="block truncate font-mono text-body-sm font-medium text-ink">{q.id}</b><span className="block truncate text-caption text-ink-muted">{q.note}</span></span>
                  <span className={`inline-flex h-6 shrink-0 items-center rounded-full border border-line px-2 text-caption ${d === 'approve' ? 'text-status-approved' : d === 'reject' ? 'text-reject' : 'text-ink-muted'}`}>{d === 'approve' ? 'Approve' : d === 'reject' ? 'Changes asked' : 'In review'}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className={`p-4 ${GLASS}`}>
          <Split className="mx-auto w-[min(12.5rem,70%)]" light={render(item.id, 'light')} dark={render(item.id, 'dark')} title={item.id} />
          <div className="mx-auto mt-3 flex w-[min(12.5rem,70%)] justify-between font-mono text-code text-ink-muted"><span>light</span><span>{item.id}</span><span>dark</span></div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => decide('approve')} className="inline-flex h-11 items-center justify-center gap-2 rounded-panel bg-ink text-body font-semibold text-canvas shadow-lg shadow-edge hover:opacity-90">Approve <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-current/40 px-1 font-mono text-code opacity-70">a</kbd></button>
            <button type="button" onClick={() => decide('reject')} className="inline-flex h-11 items-center justify-center gap-2 rounded-panel border border-line bg-raised text-body font-semibold text-ink hover:bg-sunken">Ask for changes <Kb>r</Kb></button>
          </div>
          <button type="button" onClick={submit} disabled={!count} className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-panel border border-line text-body-sm font-medium text-ink hover:bg-sunken disabled:text-ink-muted disabled:hover:bg-transparent">
            Submit review{count ? `, ${count} queued` : ''} <Kb>s</Kb>
          </button>
        </div>
        <Term title="git log --oneline">
          <div className="grid min-h-38 content-start gap-1 p-4 font-mono text-code">
            {log.map((l, i) => <div key={`${i}${l}`} className={i === 0 && fresh ? 'dh-enter' : ''}><span className="text-accent">{sha(l + (log.length - i))}</span> {l}</div>)}
          </div>
        </Term>
      </div>
    </section>
  );
}

/* ---------- the edit hook ---------- */

function Guard() {
  const [pick, setPick] = useState(0);
  const g = story.guard[pick]!;
  const ok = g.hook.length === 0;
  const [light, dark] = story.themes;
  return (
    <section className="pt-16 md:pt-28">
      <h2 className={H2}>Raw values never land.</h2>
      <p className="mt-4 max-w-2xl text-body text-ink-muted">Hooks check every edit the agent makes. Pick what it tries to write.</p>
      <div className="mt-5.5 grid max-w-4xl grid-cols-1 gap-3">
        <div role="group" aria-label="Value" className="flex flex-wrap gap-2">
          {story.guard.map((x, i) => (
            <button key={x.value} type="button" aria-pressed={i === pick} onClick={() => setPick(i)}
              className={`h-9 rounded-full border px-3 font-mono text-code transition-colors duration-(--motion-duration-fast) ${i === pick ? 'border-ink bg-ink text-canvas' : 'border-line text-ink hover:bg-sunken'}`}>{x.value}</button>
          ))}
        </div>
        <Term title="claude · ~/ledgerline">
          <div className="min-h-56 p-4">
            <Screen>
              <Tool name="Update" args={PAGE} tone={ok ? 'ok' : 'err'}>
                <Out><div className="text-ink">{LINE.replace('$', g.value)}</div></Out>
                {ok
                  ? <Out>Updated {PAGE} with 1 change</Out>
                  : <Out className="text-reject"><div>Error: PreToolUse:Edit hook denied this tool</div><div>Use design tokens, not raw values:</div>{g.hook.map((l) => <div key={l}>{l}</div>)}</Out>}
              </Tool>
              {!ok && <Say>color.action.primary is {light!.primary} in light and {dark!.primary} in dark. Using the token.</Say>}
            </Screen>
          </div>
        </Term>
      </div>
    </section>
  );
}

/* ---------- code and drift ---------- */

const TARGETS = [
  { id: 'react', label: 'React', file: gen.react, cmd: 'designhub gen welcome --target react' },
  { id: 'expo', label: 'Expo', file: gen.expo, cmd: 'designhub gen welcome --target expo' },
  { id: 'html', label: 'HTML', file: gen.html, cmd: 'designhub gen welcome --target html' },
] as const;
/** designhub-native drift on the sample, with Welcome.tsx as generated and with its button label edited. */
const DRIFT = [
  { label: 'Create a ledger', out: ['drift: 0 errors, 0 warnings'] },
  { label: 'New ledger', out: ['src/screens/Welcome.tsx welcome copy: #page/stack-2/start copy "Create a ledger" not found', 'drift: 1 errors, 0 warnings'] },
] as const;

/** The generated file without its header comment, as the reader cares about the component. */
const codeOf = (head: readonly string[]) => head.slice(head.findIndex((l) => !l.startsWith('//') && !l.startsWith('<!--')));
/** Imports quiet, markup plain, logic in the accent, as on the canvas. */
const tone = (l: string) => (!l.trim() || /^\s*(import|\$|✓|<link|\/\/)/.test(l) ? 'text-ink-faint' : /^\s*(<\/?[A-Za-z]|\/>)/.test(l) ? 'text-ink' : 'text-accent');

function Code() {
  const [target, setTarget] = useState(0);
  const [edit, setEdit] = useState(0);
  const t = TARGETS[target]!;
  const d = DRIFT[edit]!;
  return (
    <section id="code" className="scroll-mt-20 pt-16 md:pt-28">
      <h2 className={H2}>Approved means buildable.</h2>
      <p className="mt-2.5 max-w-2xl text-body-lg text-ink-muted">designhub gen writes components from the files with no model in the loop. designhub drift tells you when code and design part ways.</p>
      <div className="mt-5.5 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Term tabs={
          <span role="tablist" aria-label="Code target" className="flex gap-1">
            {TARGETS.map((x, i) => <button key={x.id} type="button" role="tab" aria-selected={i === target} onClick={() => setTarget(i)} className={`h-6.5 rounded-control px-2.5 text-caption ${i === target ? 'bg-ink/10 text-ink' : 'text-ink-faint hover:text-ink'}`}>{x.label}</button>)}
          </span>
        }>
          <pre className="max-h-80 min-h-57.5 overflow-auto px-4 py-3.5 [scrollbar-color:var(--color-line-strong)_transparent] [scrollbar-width:thin] font-mono text-code leading-[1.7]" tabIndex={0} aria-label={`${t.file.path}, from: ${t.cmd}`}>
            {codeOf(t.file.head).map((l, i) => <div key={i} className={`whitespace-pre ${tone(l)}`}>{l || ' '}</div>)}
          </pre>
        </Term>
        <div className={`flex flex-col p-4.5 ${GLASS}`}>
          <div className="truncate font-mono text-code text-ink-muted">$ designhub drift · src/screens/Welcome.tsx</div>
          <div className="mt-4 flex items-center gap-3.5">
            <span className="flex-1 text-body text-ink">Button label in code</span>
            <div role="group" aria-label="Label in code" className="flex gap-1 rounded-row border border-line bg-sunken p-1">
              {DRIFT.map((x, i) => <button key={x.label} type="button" aria-pressed={i === edit} onClick={() => setEdit(i)} className={`h-9 rounded-control px-3 text-body-sm ${i === edit ? 'bg-raised text-ink shadow-sm shadow-edge' : 'text-ink-muted'}`}>{x.label}</button>)}
            </div>
          </div>
          <div aria-hidden className="mt-5.5 mb-4 flex h-11.5 lg:my-auto items-center justify-center rounded-control text-body-lg font-semibold text-on-approve transition-colors duration-(--motion-duration-base)" style={{ background: story.themes[0]!.primary }}>{d.label}</div>
          <div className="grid gap-1 font-mono text-body-sm [overflow-wrap:anywhere]">
            {d.out.map((l) => <div key={l} className={edit ? 'text-status-review' : 'text-status-approved'}>{edit ? '✗ ' : '✓ '}{l}</div>)}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- page ---------- */

/** A command or path that may wrap only after a slash, dot, at or space, never inside a word. */
const soft = (s: string) => s.split(/(?<=[/.@ ])/).flatMap((part, i) => [<span key={i} className="whitespace-nowrap">{part}</span>, <wbr key={`w${i}`} />]);

const INSTALL = ['/plugin marketplace add bezdock/designhub', '/plugin install designhub@designhub', 'npx @bezdock/designhub init'];
const HOW = [
  { t: 'Ask your agent', d: 'Describe a screen in the tool you already code in.', code: '> design onboarding, 3 steps' },
  { t: 'It writes files', d: 'Screens, flows and tokens land in design/ as plain text, on a branch.', code: 'design/screens/onboarding.screen' },
  { t: 'You review', d: 'Light and dark side by side, contrast measured, on desktop or phone.', code: 'a approve · r changes · s submit' },
  { t: 'Build it', d: 'Approved screens generate React, Expo or HTML. No model involved.', code: '$ designhub gen onboarding' },
];

export function Landing({ signedIn = false }: { signedIn?: boolean }) {
  const { done, copy } = useCopy();
  const h2 = H2;
  return (
    <div className="min-h-dvh overflow-x-clip">
      <a href="#main" className="sr-only z-40 rounded-control bg-raised px-3 py-2 text-body-sm text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur-md">
        <div className="flex h-15 items-center gap-3 px-4.5 md:px-14 md:h-16">
          <a href="/" className="inline-flex items-center gap-2.5 text-title-sm text-ink"><Mark size={22} />DesignHub</a>
          <nav aria-label="Site" className="ml-6 hidden items-center gap-5 text-body-sm text-ink-muted md:flex">
            <a href="#how" className="hover:text-ink">How it works</a>
            <a href="#review" className="hover:text-ink">Review</a>
            <a href="#code" className="hover:text-ink">Code</a>
            <a href="/docs/" className="hover:text-ink">Docs</a>
          </nav>
          <button type="button" onClick={() => copy(INSTALL[2]!)} className="ml-auto hidden h-9 items-center gap-2 rounded-full border border-line bg-panel pr-1 pl-3 font-mono text-code text-ink lg:inline-flex">
            <span className="text-ink-muted">$</span>{INSTALL[2]}<span className="rounded-full bg-ink px-2.5 py-0.5 font-sans text-caption text-canvas">{done === INSTALL[2] ? 'Copied' : 'Copy'}</span>
          </button>
          <ThemeSwitch className="ml-auto lg:ml-1" />
          <a href={signedIn ? '/app' : '/app?signin'} className="inline-flex h-9 items-center rounded-control border border-line bg-raised px-3 text-body-sm font-medium text-ink hover:bg-sunken lg:ml-1">{signedIn ? 'Open app' : 'Sign in'}</a>
        </div>
      </header>

      <main id="main" className="px-4.5 md:px-14">
        <section className="pt-11 md:pt-18">
          <p className="font-mono text-code text-ink-muted">runs inside your coding agent</p>
          <h1 className="mt-4.5 text-[clamp(2.875rem,13.5vw,7.375rem)] leading-[.92] font-semibold tracking-[-.055em] text-balance text-ink">Design lives <br />in your repo.</h1>
          <p className="mt-4.5 max-w-[35rem] text-body text-ink-muted md:text-title-sm md:font-normal">Your agent drafts screens as files. You review them in light and dark, with contrast checked. Approved screens build to React, Expo or HTML.</p>
          <a href="/app?demo" className="mt-6 inline-flex h-11 items-center rounded-panel bg-ink px-5 text-body font-semibold text-canvas hover:opacity-90">Open the demo</a>
          <Hero />
        </section>

        <section aria-label="Works with" className="mt-8.5 flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-line py-5 text-body-sm">
          <span className="text-ink-muted">Works with</span>
          {['Claude Code', 'Cursor', 'Codex CLI', 'Gemini CLI'].map((x) => <span key={x} className="font-medium text-ink">{x}</span>)}
        </section>

        <Cloud h2={h2} />

        <section id="how" className="scroll-mt-20 pt-16 md:pt-28">
          <h2 className={h2}>No new place to keep things.</h2>
          <ol className="mt-6 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {HOW.map((s, i) => (
              <li key={s.t} className={`grid content-start gap-1.5 p-4.5 ${GLASS}`}>
                <span className="font-mono text-code text-ink-muted">0{i + 1}</span>
                <b className="mt-2.5 text-title-sm text-ink">{s.t}</b>
                <p className="text-body-sm text-ink-muted">{s.d}</p>
                <code data-theme="dark" className="mt-2 rounded-panel bg-canvas px-3 py-2.5 font-mono text-code text-ink">{soft(s.code)}</code>
              </li>
            ))}
          </ol>
        </section>

        <ReviewDemo />
        <Guard />
        <Code />

        <section id="start" data-theme="dark" className="mt-16 rounded-sheet border border-line bg-raised px-5 py-8 text-ink shadow-lg shadow-edge md:mt-28 md:p-14">
          <h2 className={h2}>Yours, in git.</h2>
          <p className="mt-4 max-w-[35rem] text-body text-ink-muted md:text-title-sm md:font-normal">Your design is plain files next to your code. Git history is the audit log. Install the Claude Code plugin, or set up the repo for your whole team with <code className="font-mono text-code whitespace-nowrap text-ink">init</code>.</p>
          <ul className="mt-5.5 grid max-w-2xl gap-2">
            {INSTALL.map((c) => (
              <li key={c} className="flex min-w-0 items-center gap-2.5 rounded-sheet border border-line bg-panel py-2.5 pr-2.5 pl-3.5">
                <code className="min-w-0 flex-1 font-mono text-code">{soft(c)}</code>
                <button type="button" aria-label={`Copy ${c}`} onClick={() => copy(c)} className="h-7 shrink-0 rounded-control bg-raised px-2.5 text-caption text-ink-muted hover:text-ink">{done === c ? 'Copied' : 'Copy'}</button>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href="/docs/" className="inline-flex h-11 items-center rounded-panel bg-ink px-5 text-body font-semibold text-canvas hover:opacity-90">Read the docs</a>
            <a href="/app?demo" className="inline-flex h-11 items-center rounded-panel border border-line-strong/60 px-5 text-body font-semibold text-ink hover:bg-panel">Open the demo</a>
          </div>
        </section>
      </main>

      {/* Bezdock footer (bezdock.com guidelines): trademark notice left, maker lockup right; stacks on phones */}
      <footer className="mt-10 px-4.5 md:px-14">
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
