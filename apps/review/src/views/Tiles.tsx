import { type ReactNode, useEffect, useRef, useState } from 'react';
import story from './story.json';
import { Icon } from '../ui/Icon';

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

function Tile({ title, body, children, className = '' }: { title: string; body: string; children: ReactNode; className?: string }) {
  return (
    <article className={`flex flex-col overflow-hidden rounded-sheet border border-line bg-panel shadow-edge ${className}`}>
      <div className="dh-canvas relative flex h-48 items-center justify-center overflow-hidden border-b border-line">{children}</div>
      <div className="p-5">
        <h3 className="text-title-sm text-ink">{title}</h3>
        <p className="mt-1.5 text-body-sm text-ink-muted">{body}</p>
      </div>
    </article>
  );
}

/* 1. contrast, measured with the real checker (precomputed in story.ts) */
function ContrastViz() {
  const i = useStep(story.contrast.length, 1800);
  const c = story.contrast[i]!;
  const { l, bg, fg, lc } = c;
  const ok = lc >= 60 && c.wcag >= 4.5;
  return (
    <div className="flex items-center gap-4">
      <div className="flex size-24 items-center justify-center rounded-panel text-display shadow-md transition-colors duration-(--motion-duration-slow)" style={{ background: bg, color: fg }}>Aa</div>
      <div className="grid gap-1.5 font-mono text-code">
        <span className="text-ink-faint">oklch({Math.round(l * 100)}% 0.14 45)</span>
        <span className="text-ink">APCA Lc {lc.toFixed(1)}</span>
        <span className="text-ink">WCAG {c.wcag.toFixed(2)}:1</span>
        <span className={`w-fit rounded-full px-2 font-sans text-caption transition-colors duration-(--motion-duration-base) ${ok ? 'bg-approve text-on-approve' : 'bg-reject text-on-reject'}`}>{ok ? 'passes body text' : 'blocked'}</span>
      </div>
    </div>
  );
}

/* 2. a raw value replaced by its token */
function HookViz() {
  return (
    <div className="w-[min(22rem,88%)] rounded-panel border border-line bg-panel p-4 font-mono text-code shadow-md">
      <div className="text-ink-faint">LedgerRow.tsx</div>
      <div className="mt-2 text-ink-muted">
        color:{' '}
        <span className="inline-grid align-baseline">
          <span className="dh-swap-old col-start-1 row-start-1 text-status-deprecated underline decoration-wavy">#c2410c</span>{/* designhub-ignore: example mistake shown as text */}
          <span className="dh-swap-new col-start-1 row-start-1 text-status-approved">var(--color-danger)</span>{/* designhub-ignore: sample-repo token shown as text */}
        </span>
      </div>
      <div className="mt-3 grid">
        <span className="dh-swap-old col-start-1 row-start-1 text-caption text-status-deprecated">✕ hardcoded-color</span>
        <span className="dh-swap-new col-start-1 row-start-1 text-caption text-status-approved">✓ designhub: ok</span>
      </div>
    </div>
  );
}

/* 3. one component, light and dark, with a sweeping divider */
function MiniCard() {
  return (
    <div className="w-56 rounded-panel border border-line bg-panel p-4 text-ink shadow-md">
      <div className="flex items-center justify-between"><span className="text-body-sm font-medium">March ledger</span><span className="rounded-full bg-sunken px-2 text-caption text-ink-muted">draft</span></div>
      <div className="mt-3 h-1.5 w-3/4 rounded-full bg-line" />
      <div className="mt-1.5 h-1.5 w-1/2 rounded-full bg-line" />
      <div className="mt-4 flex gap-2"><span className="rounded-control bg-approve px-3 py-1 text-caption text-on-approve">Settle</span><span className="rounded-control border border-line px-3 py-1 text-caption text-ink-muted">Later</span></div>
    </div>
  );
}
function ThemeViz() {
  return (
    <div className="relative">
      <div data-theme="light" className="rounded-panel"><MiniCard /></div>
      <div data-theme="dark" className="dh-wipe absolute inset-0 rounded-panel"><MiniCard /></div>
      <span aria-hidden className="dh-wipe-line absolute -inset-y-3 w-px bg-accent" />
    </div>
  );
}

/* 4. icons drawn on the grid at three sizes */
const DRAW = ['M10 13.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18', 'M4.5 10.5 8 14l7.5-8', 'M3 11.5 5.2 4.6A1.5 1.5 0 0 1 6.6 3.5h6.8a1.5 1.5 0 0 1 1.4 1.1L17 11.5V15a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15Z'];
function IconsViz() {
  return (
    <div className="flex items-end gap-6 text-ink">
      {[16, 24, 40].map((size, k) => (
        <div key={size} className="grid justify-items-center gap-2">
          <svg aria-hidden width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="dh-draw" style={{ animationDelay: `calc(var(--motion-duration-slow) * ${k * 2})` }}>
            <path d={DRAW[k]!} pathLength={1} />
          </svg>
          <span className="font-mono text-code text-ink-faint">{size}</span>
        </div>
      ))}
    </div>
  );
}

/* 5. a flow with a token of attention travelling along it */
function FlowViz() {
  const nodes = ['Welcome', 'Sign up', 'Ledger'];
  return (
    <div className="relative flex w-[min(22rem,90%)] items-center justify-between">
      <span aria-hidden className="absolute inset-x-8 top-1/2 h-px bg-line-strong" />
      <span aria-hidden className="dh-travel absolute top-1/2 left-8 size-2 -translate-y-1/2 rounded-full bg-accent shadow-sm" />
      {nodes.map((n, k) => (
        <span key={n} className="dh-node-pulse relative rounded-control border border-line bg-panel px-2.5 py-1.5 text-caption text-ink shadow-sm" style={{ animationDelay: `calc(var(--motion-duration-slow) * ${k * 6})` }}>{n}</span>
      ))}
    </div>
  );
}

/* 6. keyboard first: keys drive the list */
const KEYS = ['j', 'j', 'a', 'k', 'r', 'j'] as const;
function KeysViz() {
  const step = useStep(KEYS.length, 1000);
  const [row, setRow] = useState(0);
  const [done, setDone] = useState<Record<number, 'a' | 'r'>>({});
  const prev = useRef(-1);
  useEffect(() => {
    if (prev.current === step) return;
    prev.current = step;
    const k = KEYS[step]!;
    if (step === 0) { setRow(0); setDone({}); return; }
    if (k === 'j') setRow((r) => Math.min(3, r + 1));
    if (k === 'k') setRow((r) => Math.max(0, r - 1));
    if (k === 'a' || k === 'r') setDone((d) => ({ ...d, [row]: k }));
  }, [step, row]);
  const items = ['color.accent', 'button', 'search', 'radius.panel'];
  return (
    <div className="grid w-[min(20rem,88%)] gap-3">
      <ul className="grid gap-0.5 rounded-panel border border-line bg-panel p-1 shadow-md">
        {items.map((n, k) => (
          <li key={n} className={`flex items-center justify-between rounded-control px-2.5 py-1 font-mono text-code transition-colors duration-(--motion-duration-fast) ${row === k ? 'bg-selection text-ink' : 'text-ink-muted'}`}>
            {n}
            {done[k] && <Icon name={done[k] === 'a' ? 'check' : 'x'} size={14} className={done[k] === 'a' ? 'text-status-approved' : 'text-status-deprecated'} />}
          </li>
        ))}
      </ul>
      <div className="flex justify-center gap-1.5">
        {['j', 'k', 'a', 'r'].map((k) => (
          <kbd key={k} className={`inline-flex size-8 items-center justify-center rounded-control border font-mono text-code transition-all duration-(--motion-duration-fast) ${KEYS[step] === k ? 'translate-y-px border-accent bg-accent text-on-accent' : 'border-line bg-raised text-ink-muted shadow-sm'}`}>{k}</kbd>
        ))}
      </div>
    </div>
  );
}

/* 7. decisions land as commits, then merge */
function GitViz() {
  const commits = ['propose badge', 'approve badge', 'reject minus', 'approve card'];
  return (
    <svg aria-hidden viewBox="0 0 320 120" className="w-full max-w-md overflow-visible font-mono text-code">
      <path d="M10 90 H310" className="stroke-line-strong" strokeWidth="1.5" fill="none" />
      <path d="M40 90 C70 90 60 40 90 40 H250 C280 40 270 90 300 90" className="dh-draw-line stroke-accent" strokeWidth="1.5" fill="none" pathLength={1} />
      {commits.map((c, k) => (
        <g key={c} className="dh-pop" style={{ animationDelay: `calc(var(--motion-duration-slow) * ${2 + k * 2})`, transformOrigin: `${100 + k * 45}px 40px` }}>
          <circle cx={100 + k * 45} cy={40} r={5} className="fill-panel stroke-accent" strokeWidth="1.5" />
          <text x={100 + k * 45} y={k % 2 ? 66 : 22} textAnchor="middle" className="fill-ink-muted" fontSize="11">{c}</text>
        </g>
      ))}
      <circle cx={300} cy={90} r={5} className="dh-pop fill-approve" style={{ animationDelay: 'calc(var(--motion-duration-slow) * 12)', transformOrigin: '300px 90px' }} />
      <text x={300} y={110} textAnchor="end" className="fill-ink-faint" fontSize="11">main</text>
    </svg>
  );
}

/* 8. phone: swipe the card */
function PhoneViz() {
  return (
    <div className="relative h-56 w-32 translate-y-8 rounded-sheet border border-line-strong bg-canvas p-1.5 shadow-lg">
      <div className="relative h-full overflow-hidden rounded-panel bg-panel">
        <div className="mx-auto mt-1.5 h-1 w-8 rounded-full bg-line" />
        <div className="absolute inset-x-2 top-5 h-28 rounded-panel border border-line bg-raised" />
        <div className="dh-swipe absolute inset-x-2 top-5 h-28 overflow-hidden rounded-panel border border-line bg-raised shadow-md">
          <div className="dh-canvas flex h-16 items-center justify-center border-b border-line"><span className="size-7 rounded-control bg-accent" /></div>
          <div className="p-2 font-mono text-[0.5rem] leading-tight text-ink">color.accent</div>{/* designhub-ignore: miniature label inside a phone illustration */}
          <span className="dh-stamp absolute top-2 left-2 -rotate-12 rounded-sm border border-approve px-1 text-[0.5rem] font-semibold text-status-approved uppercase">Approve</span>{/* designhub-ignore: miniature label */}
        </div>
        <div className="absolute inset-x-2 bottom-2 grid grid-cols-2 gap-1">
          <span className="h-5 rounded-control border border-line" />
          <span className="h-5 rounded-control bg-approve" />
        </div>
      </div>
    </div>
  );
}

export function Tiles() {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setLive(true); return; }
    const io = new IntersectionObserver(([e]) => setLive(!!e?.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} data-live={live || undefined} className="dh-tiles grid gap-4 md:grid-cols-6">
      <Tile className="md:col-span-3" title="Contrast is measured, not guessed" body="Every color pair is checked with APCA and WCAG in each theme before a proposal reaches you. These numbers come from the same checker."><ContrastViz /></Tile>
      <Tile className="md:col-span-3" title="Raw values bounce" body="Hooks check each edit before it is written and answer with the token to use, in one line, so the agent fixes it on its own."><HookViz /></Tile>
      <Tile className="md:col-span-2" title="Both themes, always" body="Proposals render on the system's own light and dark surfaces."><ThemeViz /></Tile>
      <Tile className="md:col-span-2" title="Icons on the grid" body="SVGs are checked for viewBox, stroke and size, then previewed at 16 to 40px."><IconsViz /></Tile>
      <Tile className="md:col-span-2" title="Flows you can follow" body="Screens, states and transitions are a graph, linked to the files that implement them."><FlowViz /></Tile>
      <Tile className="md:col-span-2" title="Keyboard first" body="j and k move, a approves, r rejects with a note. No modals."><KeysViz /></Tile>
      <Tile className="md:col-span-2" title="Every decision is a commit" body="Approvals land on the agent's pull request with generated CSS kept in sync. You merge."><GitViz /></Tile>
      <Tile className="md:col-span-2" title="Swipe on your phone" body="Each proposal is a card: right approves, left asks for a change."><PhoneViz /></Tile>
    </div>
  );
}

const TIPS = [
  { title: 'Keyboard first', body: 'j and k move, a approves, r rejects with a note.', Viz: KeysViz },
  { title: 'Raw values bounce', body: 'Hooks answer a hardcoded value with the token to use.', Viz: HookViz },
  { title: 'Contrast is measured', body: 'Every color pair is checked with APCA and WCAG, per theme.', Viz: ContrastViz },
  { title: 'Every decision is a commit', body: 'Approvals land on the agent\'s pull request. You merge.', Viz: GitViz },
];

/** One tile at a time, shown while the app reads your repos. */
export function LoadingTip() {
  const i = useStep(TIPS.length, 6000);
  const { title, body, Viz } = TIPS[i]!;
  return (
    <div className="dh-tiles w-full max-w-md" data-live="">
      <article key={title} className="dh-enter overflow-hidden rounded-sheet border border-line bg-panel shadow-md shadow-edge">
        <div className="dh-canvas flex h-56 items-center justify-center overflow-hidden border-b border-line"><Viz /></div>
        <div className="flex items-start justify-between gap-4 p-4">
          <div>
            <h2 className="text-title-sm text-ink">{title}</h2>
            <p className="mt-1 text-body-sm text-ink-muted">{body}</p>
          </div>
          <span className="flex shrink-0 gap-1 pt-2" aria-hidden>
            {TIPS.map((t, k) => <span key={t.title} className={`h-1 rounded-full transition-all duration-(--motion-duration-base) ${k === i ? 'w-4 bg-accent' : 'w-1 bg-line-strong'}`} />)}
          </span>
        </div>
      </article>
    </div>
  );
}
