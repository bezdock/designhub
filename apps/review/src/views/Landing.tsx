import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { BezdockLockup, Mark } from '../ui/Icon';
import { Out, Say, Screen, Tool, User } from './Cli';
import gen from './generate.json';
import { Split, useNear, useRenders } from './Rendered';
import story from './story.json';
import { LINE, PAGE } from './story-consts';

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
function Term({ title, children, className = '', right }: { title?: string; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <div data-theme="dark" className={`min-w-0 overflow-hidden rounded-sheet border border-line bg-sunken text-ink shadow-lg shadow-edge ${className}`}>
      <div className="flex h-10 items-center gap-1.5 border-b border-line px-4">
        {[0, 1, 2].map((i) => <i key={i} className="size-2 rounded-full bg-line" />)}
        {title && <span className="ml-2 truncate font-mono text-code text-ink-faint">{title}</span>}
        {right && <span className="ml-auto">{right}</span>}
      </div>
      {children}
    </div>
  );
}

/* ---------- hero: one screen, from a prompt to code ---------- */

const ASK = 'design a welcome screen: create a ledger or join one';
/** designhub-native output for the sample repo: `new screen welcome` and `gen welcome --target react`. */
const NEW_OUT = 'design/screens/welcome.screen rev c0bc49eb8183';
const GEN_OUT = ['src/screens/Welcome.tsx 32 lines', 'src/screens/dh.tsx 46 lines', 'src/screens/dh.css 10 lines'];
const REVIEW_MSG = 'design: review, approve 1';
const STEPS = [['Ask', 0], ['Files', 48], ['Review', 80], ['Approve', 112], ['Build', 132]] as const;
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
    <div className="flex min-h-80 flex-col gap-3 p-4">
      <Screen>
        {step >= 1 && <User>{ASK}</User>}
        {step >= 1 && <Say>I'll write it as a screen file, using your tokens and components.</Say>}
        {step >= 1 && <Tool name="designhub - design_screen (MCP)" args={'args: ["new", "screen", "welcome"]'}><Out>{NEW_OUT}</Out></Tool>}
        {step >= 2 && <Tool name="Bash" args="gh pr create --fill"><Out>Opened pull request #12</Out></Tool>}
        {step >= 2 && <Say>It's on PR #12, waiting for your review in DesignHub.</Say>}
        {step >= 4 && <Tool name="Bash" args="git pull && designhub gen welcome --target react"><Out>{GEN_OUT.map((l) => <div key={l}>{l}</div>)}</Out></Tool>}
      </Screen>
      <div className="mt-auto flex border-y border-line-strong py-1.5 font-mono text-code">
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
    <div className="flex min-h-80 flex-col bg-panel text-ink">
      <div className="flex gap-1.5 border-b border-line px-4 py-2.5 text-body-sm"><b className="font-medium">ledgerline</b><span className="text-ink-muted">· Code</span></div>
      <div className="flex flex-1 flex-col gap-2 p-4 text-body-sm">
        {step >= 1 && <div className="dh-enter self-end rounded-panel bg-sunken px-3 py-2">{ASK}</div>}
        {step >= 1 && <p className="dh-enter">I'll write it as a screen file, using your tokens and components.</p>}
        {step >= 1 && row('designhub · design_screen', '+14 lines')}
        {step >= 2 && row('gh pr create --fill', '#12')}
        {step >= 2 && <p className="dh-enter">It's on PR #12, waiting for your review in DesignHub.</p>}
        {step >= 4 && row('designhub gen welcome --target react', '3 files')}
      </div>
      <div className="m-3 flex items-center gap-2 rounded-panel border border-line px-3 py-2 text-body-sm text-ink-muted">
        <span className="min-w-0 flex-1 truncate text-ink">{step === 0 ? ASK.slice(0, Math.floor(t * 1.2)) : 'Reply to Claude'}</span>
      </div>
    </div>
  );
}

const TREE = [['brand.md', '', 0], ['components/', '', 0], ['flows/', '', 0], ['screens/', '', 0], ['ledgers.screen', '', 1], ['welcome.screen', '+14', 1], ['tokens/', '', 0], ['manifest.json', '', 0]] as const;

function Hero() {
  const { t, step, jump } = useRelay();
  const [view, setView] = useState<'term' | 'desk'>('term');
  const { ref, near } = useNear<HTMLDivElement>('0px');
  const render = useRenders(['welcome'], near);
  const live = (on: boolean) => `transition-[opacity,scale] duration-(--motion-duration-slow) ${on ? '' : 'lg:opacity-45 lg:scale-[.985]'}`;
  const seg = (on: boolean) => `h-6 rounded-sm px-2.5 text-caption ${on ? 'bg-raised text-ink' : 'text-ink-faint'}`;
  const lc = story.themes.map((x) => x.pairs[0]!.lc).join(' / ');
  return (
    <div ref={ref} className="mt-10">
      <div role="group" aria-label="Steps" className="flex gap-1.5 overflow-x-auto pb-1">
        {STEPS.map(([label], i) => (
          <button key={label} type="button" onClick={() => jump(i)} aria-pressed={i === step}
            className={`flex h-9 shrink-0 items-center gap-2 rounded-full border px-3 text-body-sm transition-colors duration-(--motion-duration-base) ${i === step ? 'border-ink bg-ink text-canvas' : i < step ? 'border-line text-ink' : 'border-line text-ink-muted'}`}>
            <span className="font-mono text-code">0{i + 1}</span>{label}
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,.8fr)_minmax(0,.95fr)] lg:gap-6">
        <Term className={live(step <= 1 || step === 4)} right={
          <span role="group" aria-label="View" className="flex gap-0.5 rounded-control bg-panel p-0.5">
            <button type="button" aria-pressed={view === 'term'} onClick={() => setView('term')} className={seg(view === 'term')}>Terminal</button>
            <button type="button" aria-pressed={view === 'desk'} onClick={() => setView('desk')} className={seg(view === 'desk')}>Desktop app</button>
          </span>
        }>
          {view === 'term' ? <Transcript step={step} t={t} /> : <Desktop step={step} t={t} />}
        </Term>
        <div className={`rounded-sheet border border-line bg-panel p-4 font-mono text-code shadow-md shadow-edge ${live(step >= 1 && step <= 2)}`}>
          <div className="font-medium text-ink">design/</div>
          {TREE.map(([n, d, depth]) => (
            <div key={n} className={`flex gap-3 leading-loose transition-opacity duration-(--motion-duration-slow) ${d && step < 1 ? 'opacity-0' : ''}`} style={{ paddingLeft: `calc(var(--spacing-4) * ${depth + 1})` }}>
              <span className={d ? 'text-accent' : 'text-ink-muted'}>{n}</span>
              <span className="ml-auto text-status-approved">{step >= 1 ? d : ''}</span>
            </div>
          ))}
        </div>
        <div className={`rounded-sheet border border-line bg-panel p-4 shadow-md shadow-edge ${live(step >= 2)}`}>
          <div className="flex items-center gap-2">
            <b className="text-body-sm font-medium text-ink">welcome</b>
            <span className="rounded-full border border-line px-2 text-caption text-ink-muted">screen</span>
            <span className={`ml-auto text-caption ${step >= 3 ? 'text-status-approved' : 'text-ink-muted'}`}>{step >= 3 ? 'Approved' : step >= 2 ? 'In review' : 'Nothing yet'}</span>
          </div>
          <Split className={`mx-auto my-4 w-[min(12rem,62%)] transition-opacity duration-(--motion-duration-slow) ${step >= 2 ? '' : 'opacity-15'}`} light={render('welcome', 'light')} dark={render('welcome', 'dark')} title="welcome" />
          <div className="flex justify-between gap-2 font-mono text-code text-ink-muted"><span>Lc {lc}</span><span><Kb hot={step === 3}>a</Kb> approve</span></div>
        </div>
      </div>
      <p className={`mt-4 rounded-panel border px-4 py-3 font-mono text-code transition-[opacity,border-color] duration-(--motion-duration-slow) ${step >= 4 ? 'border-line-strong' : 'border-dashed border-line opacity-40'}`}>
        <span className="text-accent">{sha(REVIEW_MSG)}</span> {REVIEW_MSG} <span className="text-ink-muted">· ledgerline#12 · then designhub gen builds it</span>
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
const SEED = ['design: review, approve 4', 'design: review, approve 2, reject 1'];

function ReviewDemo() {
  const { ref, near } = useNear<HTMLElement>();
  const render = useRenders(QUEUE.map((q) => q.id), near);
  const [cur, setCur] = useState(0);
  const [queued, setQueued] = useState<Record<string, Decision>>({});
  const [log, setLog] = useState(SEED);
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
    <section ref={ref} id="review" className="scroll-mt-20 pt-24 md:pt-32">
      <h2 className="text-[clamp(2rem,6vw,4rem)] leading-none font-semibold tracking-tight text-balance text-ink">Try it. This page takes the keys.</h2>
      <p className="mt-4 max-w-2xl text-body text-ink-muted">
        Press <Kb>j</Kb> <Kb>k</Kb> to move, <Kb>a</Kb> to approve, <Kb>r</Kb> to reject and <Kb>s</Kb> to submit. Decisions queue up; submitting writes one commit on the agent's pull request.
      </p>
      <div className="mt-8 grid grid-cols-1 items-start gap-3 lg:grid-cols-[17rem_minmax(0,1fr)_20rem] lg:gap-6">
        <ul aria-label="Screens in review" className="rounded-sheet border border-line bg-panel p-1.5 shadow-md shadow-edge">
          {QUEUE.map((q, i) => {
            const d = queued[q.id];
            return (
              <li key={q.id}>
                <button type="button" onClick={() => setCur(i)} aria-current={i === cur || undefined}
                  className={`flex w-full items-center gap-3 rounded-panel px-3 py-2.5 text-left transition-colors duration-(--motion-duration-fast) ${i === cur ? 'bg-selection' : 'hover:bg-sunken'}`}>
                  <span className="min-w-0 flex-1"><b className="block truncate font-mono text-body-sm font-medium text-ink">{q.id}</b><span className="block truncate text-caption text-ink-muted">{q.note}</span></span>
                  <span className={`shrink-0 text-caption ${d === 'approve' ? 'text-status-approved' : d === 'reject' ? 'text-reject' : 'text-status-review'}`}>{d === 'approve' ? 'Approve' : d === 'reject' ? 'Reject' : 'In review'}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="rounded-sheet border border-line bg-panel p-4 shadow-md shadow-edge">
          <Split className="mx-auto w-[min(14rem,70%)]" light={render(item.id, 'light')} dark={render(item.id, 'dark')} title={item.id} />
          <div className="mt-3 flex justify-between font-mono text-code text-ink-muted"><span>light</span><span>{item.id}</span><span>dark</span></div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => decide('approve')} className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-ink text-body-sm font-medium text-canvas hover:opacity-90">Approve <kbd className="font-mono text-code opacity-60">a</kbd></button>
            <button type="button" onClick={() => decide('reject')} className="inline-flex h-11 items-center justify-center gap-2 rounded-control border border-line bg-raised text-body-sm font-medium text-ink hover:bg-sunken">Reject <Kb>r</Kb></button>
          </div>
          <button type="button" onClick={submit} disabled={!count} className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-control border border-line text-body-sm font-medium text-ink hover:bg-sunken disabled:opacity-40">
            Submit review{count ? `, ${count} queued` : ''} <Kb>s</Kb>
          </button>
        </div>
        <Term title="git log --oneline">
          <div className="grid min-h-40 content-start gap-1 p-4 font-mono text-code">
            {log.map((l, i) => <div key={`${log.length - i}`} className={i === 0 && log.length > SEED.length ? 'dh-enter' : ''}><span className="text-accent">{sha(l + (log.length - i))}</span> {l}</div>)}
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
    <section className="pt-24 md:pt-32">
      <h2 className="text-[clamp(2rem,6vw,4rem)] leading-none font-semibold tracking-tight text-balance text-ink">Raw values never land.</h2>
      <p className="mt-4 max-w-2xl text-body text-ink-muted">Hooks check every edit the agent makes. Pick what it tries to write.</p>
      <div className="mt-8 grid grid-cols-1 items-start gap-3 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-6">
        <div role="group" aria-label="Value" className="flex flex-wrap gap-2 lg:flex-col lg:items-start">
          {story.guard.map((x, i) => (
            <button key={x.value} type="button" aria-pressed={i === pick} onClick={() => setPick(i)}
              className={`h-9 rounded-full border px-3 font-mono text-code transition-colors duration-(--motion-duration-fast) ${i === pick ? 'border-ink bg-ink text-canvas' : 'border-line text-ink hover:bg-sunken'}`}>{x.value}</button>
          ))}
        </div>
        <Term title="claude · ~/ledgerline">
          <div className="min-h-44 p-4">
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
  { id: 'react', label: 'React', file: gen.react, cmd: 'designhub gen landing --target react' },
  { id: 'expo', label: 'Expo', file: gen.expo, cmd: 'designhub gen ledgers --target expo' },
  { id: 'html', label: 'HTML', file: gen.html, cmd: 'designhub gen landing --target html' },
] as const;
/** designhub-native drift on the sample, with Welcome.tsx as generated and with its button label edited. */
const DRIFT = [
  { label: 'Create a ledger', out: ['drift: 0 errors, 0 warnings'] },
  { label: 'New ledger', out: ['src/screens/Welcome.tsx welcome copy: #page/stack-2/start copy "Create a ledger" not found', 'drift: 1 errors, 0 warnings'] },
] as const;

function Code() {
  const [target, setTarget] = useState(0);
  const [edit, setEdit] = useState(0);
  const t = TARGETS[target]!;
  const d = DRIFT[edit]!;
  return (
    <section id="code" className="scroll-mt-20 pt-24 md:pt-32">
      <h2 className="text-[clamp(2rem,6vw,4rem)] leading-none font-semibold tracking-tight text-balance text-ink">Approved means buildable.</h2>
      <p className="mt-4 max-w-2xl text-body text-ink-muted"><code className="font-mono text-code text-ink">designhub gen</code> writes components from the files with no model in the loop. <code className="font-mono text-code text-ink">designhub drift</code> tells you when code and design part ways.</p>
      <div className="mt-8 grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-6">
        <Term right={
          <span role="tablist" aria-label="Code target" className="flex gap-0.5">
            {TARGETS.map((x, i) => <button key={x.id} type="button" role="tab" aria-selected={i === target} onClick={() => setTarget(i)} className={`h-7 rounded-sm px-2.5 text-caption ${i === target ? 'bg-raised text-ink' : 'text-ink-faint hover:text-ink'}`}>{x.label}</button>)}
          </span>
        }>
          <div className="border-b border-line px-4 py-2 font-mono text-code text-ink-muted">$ {t.cmd}<div>{t.file.path} {t.file.lines} lines</div></div>
          <pre className="max-h-80 overflow-auto py-3 font-mono text-code leading-relaxed" tabIndex={0} aria-label={t.file.path}>
            {t.file.head.map((l, i) => <div key={i} className="flex"><span className="w-9 shrink-0 pr-3 text-right text-ink-faint select-none">{i + 1}</span><span className="pr-4 whitespace-pre">{l}</span></div>)}
          </pre>
        </Term>
        <div className="rounded-sheet border border-line bg-panel p-5 shadow-md shadow-edge">
          <div className="font-mono text-code text-ink-muted">$ designhub drift welcome</div>
          <p className="mt-4 text-body-sm text-ink">The button label in src/screens/Welcome.tsx</p>
          <div role="group" aria-label="Label in code" className="mt-2 flex gap-1 rounded-panel border border-line bg-sunken p-1">
            {DRIFT.map((x, i) => <button key={x.label} type="button" aria-pressed={i === edit} onClick={() => setEdit(i)} className={`h-9 flex-1 rounded-control text-body-sm ${i === edit ? 'bg-raised text-ink shadow-sm shadow-edge' : 'text-ink-muted'}`}>{x.label}</button>)}
          </div>
          <div className="mt-4 grid gap-1 font-mono text-code [overflow-wrap:anywhere]">
            {d.out.map((l) => <div key={l} className={edit ? 'text-reject' : 'text-status-approved'}>{l}</div>)}
          </div>
          <p className="mt-4 text-caption text-ink-muted">Drift also checks every node, component and link of the screen. It exits 1 on errors, so CI can fail the build.</p>
        </div>
      </div>
    </section>
  );
}

/* ---------- page ---------- */

const INSTALL = ['/plugin marketplace add bezdock/designhub', '/plugin install designhub@designhub', 'npx @bezdock/designhub init'];
const HOW = [
  { t: 'Ask your agent', d: 'Describe a screen in the tool you already code in.', code: '> design onboarding, 3 steps' },
  { t: 'It writes files', d: 'Screens, flows and tokens land in design/ as plain text, on a branch.', code: 'design/screens/onboarding.screen' },
  { t: 'You review', d: 'Light and dark side by side, contrast measured, on desktop or phone.', code: 'a approve · r reject · s submit' },
  { t: 'Build it', d: 'Approved screens generate React, Expo or HTML. No model involved.', code: '$ designhub gen onboarding' },
];

export function Landing({ signedIn = false }: { signedIn?: boolean }) {
  const { done, copy } = useCopy();
  const h2 = 'text-[clamp(2rem,6vw,4rem)] leading-none font-semibold tracking-tight text-balance text-ink';
  return (
    <div className="min-h-dvh overflow-x-clip">
      <a href="#main" className="sr-only z-40 rounded-control bg-raised px-3 py-2 text-body-sm text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:h-16 md:px-6">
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
          <a href="/docs/" className="ml-auto inline-flex h-9 items-center px-2 text-body-sm text-ink-muted hover:text-ink md:hidden">Docs</a>
          <a href={signedIn ? '/app' : '/app?signin'} className="inline-flex h-9 items-center rounded-control border border-line bg-raised px-3 text-body-sm font-medium text-ink hover:bg-sunken lg:ml-1">{signedIn ? 'Open app' : 'Sign in'}</a>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-6xl px-4 md:px-6">
        <section className="pt-12 md:pt-20">
          <p className="font-mono text-code text-ink-muted">runs inside your coding agent</p>
          <h1 className="mt-4 text-[clamp(3rem,11vw,7.5rem)] leading-[.92] font-semibold tracking-tighter text-balance text-ink">Design lives <br />in your repo.</h1>
          <p className="mt-5 max-w-xl text-body text-ink-muted md:text-title-sm md:font-normal">Your agent drafts screens as files. You review them in light and dark, with contrast checked. Approved screens build to React, Expo or HTML.</p>
          <Hero />
        </section>

        <section aria-label="Works with" className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-line py-5 text-body-sm">
          <span className="text-ink-muted">Works with</span>
          {['Claude Code', 'Cursor', 'Codex CLI', 'Gemini CLI'].map((x) => <span key={x} className="font-medium text-ink">{x}</span>)}
        </section>

        <section id="how" className="scroll-mt-20 pt-24 md:pt-32">
          <h2 className={h2}>No new place to keep things.</h2>
          <ol className="mt-8 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            {HOW.map((s, i) => (
              <li key={s.t} className="grid content-start gap-2 rounded-sheet border border-line bg-panel p-5 shadow-md shadow-edge">
                <span className="font-mono text-code text-ink-muted">0{i + 1}</span>
                <b className="mt-1 text-title-sm text-ink">{s.t}</b>
                <p className="text-body-sm text-ink-muted">{s.d}</p>
                <code data-theme="dark" className="mt-2 rounded-panel bg-sunken px-3 py-2 font-mono text-code text-ink [overflow-wrap:anywhere]">{s.code}</code>
              </li>
            ))}
          </ol>
        </section>

        <ReviewDemo />
        <Guard />
        <Code />

        <section id="start" data-theme="dark" className="mt-24 rounded-sheet bg-canvas px-5 py-10 text-ink md:mt-32 md:p-14">
          <h2 className={h2}>Yours, in git.</h2>
          <p className="mt-4 max-w-xl text-body text-ink-muted">Your design is plain files next to your code. Git history is the audit log. Install the Claude Code plugin, or set up the repo for your whole team with <code className="font-mono text-code text-ink">init</code>.</p>
          <ul className="mt-8 grid max-w-2xl gap-2">
            {INSTALL.map((c) => (
              <li key={c} className="flex min-w-0 items-center gap-3 rounded-panel border border-line bg-panel py-1.5 pr-1.5 pl-4">
                <code className="min-w-0 flex-1 overflow-x-auto font-mono text-code whitespace-nowrap">{c}</code>
                <button type="button" aria-label={`Copy ${c}`} onClick={() => copy(c)} className="h-8 shrink-0 rounded-control bg-raised px-3 text-caption text-ink-muted hover:text-ink">{done === c ? 'Copied' : 'Copy'}</button>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href="/docs/" className="inline-flex h-11 items-center rounded-control bg-ink px-5 text-body font-medium text-canvas hover:opacity-90">Read the docs</a>
            <a href="/app?demo" className="inline-flex h-11 items-center rounded-control border border-line px-5 text-body font-medium text-ink hover:bg-panel">Open the demo</a>
          </div>
        </section>
      </main>

      {/* Bezdock footer (bezdock.com guidelines): trademark notice left, maker lockup right; stacks on phones */}
      <footer className="mx-auto mt-16 max-w-6xl px-4 md:px-6">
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
