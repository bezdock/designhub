import { contrast, THRESHOLDS } from '@designhub/format/core';
import { type CSSProperties, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { hex } from '../lib/model';
import { Icon, type IconName, Mark } from '../ui/Icon';

const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fades a block in the first time it scrolls into view. */
function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setShown(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setShown(true); io.disconnect(); } }, { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`transition-[opacity,translate] duration-(--motion-duration-slow) ease-out ${shown ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/* ---------- hero: a live review deck ---------- */

interface Card { kind: string; name: string; note: string; art: ReactNode }
const DECK: Card[] = [
  { kind: 'Token', name: 'color.accent', note: 'oklch(72% 0.15 285)', /* designhub-ignore: label text, not a style */ art: <span className="size-full bg-accent" /> },
  { kind: 'Component', name: 'button', note: 'primary · hover · focus', art: <span className="rounded-control bg-approve px-4 py-2 text-body-sm font-medium text-on-approve shadow-sm">Approve</span> },
  { kind: 'Icon', name: 'search', note: '20 grid · 1.5 stroke', art: <span className="text-ink"><svg aria-hidden width="44" height="44" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="9" cy="9" r="5.5" /><path d="m13 13 3.5 3.5" /></svg></span> },
  { kind: 'Token', name: 'radius.panel', note: '12px', art: <span className="size-16 rounded-panel border-2 border-ink-muted" /> },
  { kind: 'Flow', name: 'onboarding', note: 'welcome → sign up → ledger', art: <span className="flex items-center gap-1.5">{[0, 1, 2].map((i) => <span key={i} className="flex items-center gap-1.5"><span className="h-5 w-8 rounded-sm border border-line-strong bg-panel" />{i < 2 && <span className="h-px w-3 bg-line-strong" />}</span>)}</span> },
  { kind: 'Token', name: 'type.display', note: 'Geist 600 · 24/1.1', art: <span className="text-display text-ink">Aa</span> },
];

function Deck() {
  const [i, setI] = useState(0);
  const [fly, setFly] = useState<0 | 1 | -1>(0);
  const [dx, setDx] = useState(0);
  const [log, setLog] = useState<{ id: number; ok: boolean; name: string }[]>([]);
  const [paused, setPaused] = useState(false);
  const drag = useRef<number | null>(null);
  const card = (n: number) => DECK[(i + n) % DECK.length]!;

  const decide = (dir: 1 | -1) => {
    if (fly) return;
    setFly(dir);
    const name = card(0).name;
    setTimeout(() => {
      setI((x) => x + 1);
      setFly(0);
      setDx(0);
      setLog((l) => [{ id: Date.now(), ok: dir > 0, name }, ...l].slice(0, 3));
    }, calm() ? 0 : 320);
  };

  useEffect(() => {
    if (paused || calm()) return;
    const t = setTimeout(() => decide(i % 4 === 2 ? -1 : 1), 2400);
    return () => clearTimeout(t);
  });

  const onDown = (e: PointerEvent) => { drag.current = e.clientX; setPaused(true); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  const onMove = (e: PointerEvent) => { if (drag.current !== null) setDx(e.clientX - drag.current); };
  const onUp = () => { if (drag.current === null) return; drag.current = null; if (Math.abs(dx) > 80) decide(dx > 0 ? 1 : -1); else setDx(0); };

  const off = fly ? fly * 140 : 0;
  const topStyle: CSSProperties = fly
    ? { transform: `translateX(${off}%) rotate(${fly * 14}deg)`, opacity: 0, transition: 'transform var(--motion-duration-slow) var(--motion-ease-out), opacity var(--motion-duration-slow)' }
    : dx
      ? { transform: `translateX(${dx}px) rotate(${dx / 30}deg)` }
      : { transition: 'transform var(--motion-duration-slow) var(--motion-ease-out)' };
  const right = Math.min(1, Math.max(0, (fly > 0 ? 1 : dx / 80)));
  const left = Math.min(1, Math.max(0, (fly < 0 ? 1 : -dx / 80)));

  return (
    <div className="relative mx-auto w-full max-w-sm" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="relative h-80">
        {[2, 1].map((n) => (
          <div key={`${i}-${n}`} aria-hidden className="absolute inset-0 rounded-sheet border border-line bg-raised shadow-md shadow-edge transition-transform duration-(--motion-duration-slow) ease-out"
            style={{ transform: `translateY(${n * 14}px) scale(${1 - n * 0.05})`, opacity: 1 - n * 0.3 }} />
        ))}
        <div key={i} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} style={topStyle}
          className="absolute inset-0 cursor-grab touch-pan-y overflow-hidden rounded-sheet border border-line bg-raised shadow-lg shadow-edge select-none active:cursor-grabbing">
          <div className="dh-canvas flex h-44 items-center justify-center overflow-hidden border-b border-line">{card(0).art}</div>
          <div className="p-5">
            <p className="text-caption text-ink-muted">{card(0).kind} · proposed by agent</p>
            <p className="mt-1 font-mono text-title text-ink">{card(0).name}</p>
            <p className="mt-1 font-mono text-code text-ink-faint">{card(0).note}</p>
          </div>
          <span aria-hidden className="absolute top-4 left-4 -rotate-6 rounded-control border-2 border-approve px-2 py-0.5 text-title-sm text-status-approved uppercase" style={{ opacity: right }}>Approve</span>
          <span aria-hidden className="absolute top-4 right-4 rotate-6 rounded-control border-2 border-reject px-2 py-0.5 text-title-sm text-status-deprecated uppercase" style={{ opacity: left }}>Reject</span>
        </div>
      </div>
      <div className="mt-10 flex items-center justify-center gap-3">
        <button type="button" onClick={() => { setPaused(true); decide(-1); }} aria-label="Reject this card"
          className="inline-flex size-12 items-center justify-center rounded-full border border-line bg-raised text-status-deprecated shadow-md shadow-edge transition-transform duration-(--motion-duration-fast) hover:scale-105 active:scale-95"><Icon name="x" /></button>
        <span className="w-28 text-center text-caption text-ink-faint">drag, or tap</span>
        <button type="button" onClick={() => { setPaused(true); decide(1); }} aria-label="Approve this card"
          className="inline-flex size-12 items-center justify-center rounded-full bg-approve text-on-approve shadow-md shadow-edge transition-transform duration-(--motion-duration-fast) hover:scale-105 active:scale-95"><Icon name="check" /></button>
      </div>
      <ol aria-live="polite" className="mt-5 grid h-20 content-start gap-1.5">
        {log.map((l) => (
          <li key={l.id} className="flex items-center justify-center gap-2 font-mono text-code text-ink-muted">
            <Icon name={l.ok ? 'check' : 'x'} size={14} className={l.ok ? 'text-status-approved' : 'text-status-deprecated'} />
            {l.ok ? 'committed' : 'note sent'} · {l.name}
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ---------- how it works: three steps that play in order ---------- */

const STEPS: { icon: IconName; title: string; body: string; screen: ReactNode }[] = [
  {
    icon: 'components', title: 'Agents propose', body: 'Claude reads a 150-token manifest of your system, then proposes tokens, components, icons and flows through the DesignHub MCP. Every proposal is validated before it lands.',
    screen: <Typed lines={['> design_propose tokens color.accent', '  validate: contrast Lc 74 on panel ✓', '  validate: in scale, no duplicates ✓', '  → design/tokens/color.tokens.json (in review)']} />,
  },
  {
    icon: 'inbox', title: 'You review it visually', body: 'Each change shows up as the real thing: swatches in both themes, every component state, icons at 16 to 24px, flows as a graph. Approve or reject with a note, on a laptop or your phone.',
    screen: (
      <div className="grid gap-2 p-4">
        {['color.accent', 'button', 'search'].map((n, k) => (
          <div key={n} className="flex items-center gap-3 rounded-control border border-line bg-raised p-2 shadow-sm">
            <span className={`size-8 rounded-control border border-line ${k === 0 ? 'bg-accent' : 'dh-canvas'}`} />
            <span className="flex-1 font-mono text-code text-ink">{n}</span>
            <span className="rounded-full bg-approve px-2 text-caption text-on-approve">approved</span>
          </div>
        ))}
      </div>
    ),
  },
  {
    icon: 'flows', title: 'It ships through git', body: 'Decisions are commits on the pull request, with generated CSS, Tailwind and DESIGN.md kept in sync. You merge on GitHub. No database, no second source of truth.',
    screen: <Typed lines={['$ git log --oneline -3', 'a41f0c2 design: approve token color.accent', '9d27e11 design: reject icon minus', '  Reviewed in DesignHub by @you']} />,
  },
];

function Typed({ lines }: { lines: string[] }) {
  const full = lines.join('\n');
  const [n, setN] = useState(calm() ? full.length : 0);
  useEffect(() => {
    if (calm()) return;
    setN(0);
    const t = setInterval(() => setN((x) => { if (x >= full.length) { clearInterval(t); return x; } return x + 2; }), 18);
    return () => clearInterval(t);
  }, [full]);
  return (
    <pre className="h-full overflow-hidden p-4 font-mono text-code whitespace-pre-wrap text-ink-muted">
      {full.slice(0, n).split('\n').map((l, k) => <span key={k} className={`block ${l.includes('✓') || l.startsWith('  Reviewed') ? 'text-status-approved' : l.startsWith('>') || l.startsWith('$') ? 'text-ink' : ''}`}>{l || ' '}</span>)}
      <span className="inline-block h-3.5 w-1.5 animate-pulse bg-accent align-middle" />
    </pre>
  );
}

function Steps() {
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto || calm()) return;
    const t = setTimeout(() => setAt((x) => (x + 1) % STEPS.length), 5200);
    return () => clearTimeout(t);
  }, [at, auto]);
  return (
    <div className="grid gap-6 md:grid-cols-[1fr_1.1fr] md:gap-10">
      <ol className="grid gap-2">
        {STEPS.map((s, k) => (
          <li key={s.title}>
            <button type="button" onClick={() => { setAt(k); setAuto(false); }} aria-current={at === k ? 'step' : undefined}
              className={`relative w-full overflow-hidden rounded-panel border p-4 text-left transition-colors duration-(--motion-duration-base) ${at === k ? 'border-line bg-raised shadow-md shadow-edge' : 'border-transparent hover:bg-panel'}`}>
              <span className="flex items-center gap-3">
                <span className={`inline-flex size-8 items-center justify-center rounded-control border border-line ${at === k ? 'bg-accent text-on-accent' : 'bg-panel text-ink-muted'}`}><Icon name={s.icon} size={16} /></span>
                <span className="text-title-sm text-ink">{k + 1}. {s.title}</span>
              </span>
              <span className={`mt-2 block text-body text-ink-muted ${at === k ? '' : 'max-md:hidden md:line-clamp-1'}`}>{s.body}</span>
              {at === k && auto && !calm() && <span key={at} aria-hidden className="dh-progress absolute bottom-0 left-0 h-0.5 bg-accent" />}
            </button>
          </li>
        ))}
      </ol>
      <div className="dh-canvas min-h-64 overflow-hidden rounded-sheet border border-line shadow-lg shadow-edge">
        <div className="flex items-center gap-1.5 border-b border-line bg-panel px-4 py-2.5">
          {[0, 1, 2].map((d) => <span key={d} className="size-2.5 rounded-full bg-line" />)}
          <span className="ml-2 font-mono text-code text-ink-faint">{['claude-code', 'designhub review', 'terminal'][at]}</span>
        </div>
        <div key={at} className="dh-enter">{STEPS[at]!.screen}</div>
      </div>
    </div>
  );
}

/* ---------- guardrails: the hook catching a raw value ---------- */

function Guardrail() {
  const [fixed, setFixed] = useState(false);
  useEffect(() => {
    if (calm()) return;
    const t = setInterval(() => setFixed((f) => !f), 3200);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="overflow-hidden rounded-sheet border border-line bg-panel shadow-lg shadow-edge">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="font-mono text-code text-ink-faint">src/components/Card.tsx</span>
        <button type="button" onClick={() => setFixed(!fixed)} className="rounded-full border border-line bg-raised px-3 py-1 text-caption text-ink shadow-sm hover:bg-sunken">{fixed ? 'Show the mistake' : 'Apply the fix'}</button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-code leading-6 text-ink-muted">
        <span className="block">{'<div className="rounded-panel p-4"'}</span>
        <span className="block">{'  style={{ background: '}
          {fixed
            ? <span className="rounded-sm bg-approve/15 px-1 text-status-approved">{'var(--color-accent)'}</span>
            : <span className="rounded-sm bg-reject/15 px-1 text-status-deprecated underline decoration-wavy">{"'#7c6cf2'"}</span>/* designhub-ignore: shown as an example mistake */}
          {' }}>'}
        </span>
      </pre>
      <div className={`flex items-start gap-2 border-t border-line px-4 py-3 text-body-sm transition-colors duration-(--motion-duration-base) ${fixed ? 'text-status-approved' : 'text-status-deprecated'}`}>
        <Icon name={fixed ? 'check' : 'x'} size={16} className="mt-0.5" />
        <span className="font-mono text-code">{fixed ? 'designhub: ok · 0 violations' : 'PreToolUse denied: raw color, use token color.accent (ΔE 0.4)'}</span>
      </div>
    </div>
  );
}

/* ---------- contrast playground: the real validator, live ---------- */

function Contrast() {
  const [l, setL] = useState(55);
  const [h, setH] = useState(285);
  const bg = hex({ colorSpace: 'oklch', components: [l / 100, 0.15, h] });
  const fg = l > 62 ? '#111111' : '#ffffff'; // designhub-ignore: sample text colors for the demo
  const c = contrast(fg, bg);
  const lc = Math.abs(c.lc);
  const ok = lc >= THRESHOLDS.body.lc && c.wcag >= THRESHOLDS.body.wcag;
  return (
    <div className="overflow-hidden rounded-sheet border border-line bg-panel shadow-lg shadow-edge">
      <div className="flex h-40 items-center justify-center text-title transition-colors duration-(--motion-duration-fast)" style={{ background: bg, color: fg }}>Settle the March ledger</div>
      <div className="grid gap-4 p-5">
        <label className="grid gap-1.5 text-caption text-ink-muted">
          <span className="flex justify-between"><span>Lightness</span><span className="font-mono">{l}%</span></span>
          <input type="range" min={20} max={90} value={l} onChange={(e) => setL(Number(e.target.value))} className="accent-(--color-accent)" />
        </label>
        <label className="grid gap-1.5 text-caption text-ink-muted">
          <span className="flex justify-between"><span>Hue</span><span className="font-mono">{h}°</span></span>
          <input type="range" min={0} max={360} value={h} onChange={(e) => setH(Number(e.target.value))} className="accent-(--color-accent)" />
        </label>
        <div className="flex items-center justify-between rounded-control border border-line bg-sunken px-3 py-2">
          <span className="font-mono text-code text-ink">APCA Lc {lc.toFixed(1)} · WCAG {c.wcag.toFixed(2)}:1</span>
          <span className={`rounded-full px-2 text-caption ${ok ? 'bg-approve text-on-approve' : 'bg-reject text-on-reject'}`}>{ok ? 'passes body text' : 'blocked'}</span>
        </div>
      </div>
    </div>
  );
}

/* ---------- token budget bars ---------- */

function Budget() {
  const ref = useRef<HTMLDivElement>(null);
  const [go, setGo] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setGo(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setGo(true); io.disconnect(); } }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const rows = [
    { label: 'Pasting the whole design system', n: 12000, cls: 'bg-ink-faint' },
    { label: 'A typical component spec', n: 2400, cls: 'bg-ink-faint' },
    { label: 'DesignHub manifest', n: 150, cls: 'bg-accent' },
  ];
  return (
    <div ref={ref} className="grid gap-4">
      {rows.map((r, k) => (
        <div key={r.label}>
          <div className="flex justify-between text-body-sm"><span className="text-ink">{r.label}</span><span className="font-mono text-ink-muted">{r.n.toLocaleString()} tokens</span></div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunken">
            <div className={`h-full rounded-full ${r.cls} transition-[width] duration-1000 ease-out`} style={{ width: go ? `${Math.max(1.5, (r.n / 12000) * 100)}%` : '0%', transitionDelay: `${k * 150}ms` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- page ---------- */

const FOCUS = ['Lives in your repo', 'Agents follow it', 'Humans approve it', 'Cheap on tokens'];

export function Landing({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/75 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 md:px-6">
          <Mark /><span className="text-title-sm text-ink">DesignHub</span>
          <nav className="ml-auto flex items-center gap-1">
            <button type="button" onClick={onSignIn} className="hidden h-9 items-center rounded-control px-3 text-body-sm text-ink-muted hover:text-ink sm:inline-flex">Use a token</button>
            <a href="/api/auth/login" className="inline-flex h-9 items-center rounded-control border border-line bg-raised px-3 text-body-sm font-medium text-ink shadow-sm shadow-edge hover:bg-sunken">Sign in</a>
          </nav>
        </div>
      </header>

      <section className="dh-glow">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-4 pt-16 pb-20 md:grid-cols-[1.1fr_1fr] md:px-6 md:pt-24 md:pb-28">
          <Reveal>
            <p className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1 text-caption text-ink-muted shadow-edge">
              <span className="size-1.5 rounded-full bg-accent" />Design systems for Claude Code
            </p>
            <h1 className="mt-6 text-[clamp(2.25rem,6vw,4rem)] leading-[1.02] font-semibold tracking-[-0.035em] text-ink">
              Your agents design.<br /><span className="text-ink-faint">You approve.</span>
            </h1>
            <p className="mt-6 max-w-lg text-body text-ink-muted md:text-title-sm md:font-normal md:leading-relaxed">
              DesignHub keeps a real design system inside your repo. Claude reads it, follows it and proposes changes to it. You review every change as the actual design and ship it with a commit.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="/?demo" className="inline-flex h-11 items-center gap-2 rounded-control bg-accent px-5 text-body font-medium text-on-accent shadow-md shadow-edge hover:opacity-90">Try the live demo<Icon name="back" size={16} className="rotate-180" /></a>
              <a href="/api/auth/login" className="inline-flex h-11 items-center rounded-control border border-line bg-raised px-5 text-body font-medium text-ink shadow-sm shadow-edge hover:bg-sunken">Sign in with GitHub</a>
            </div>
            <ul className="mt-10 flex flex-wrap gap-2">
              {FOCUS.map((f) => <li key={f} className="rounded-full border border-line px-3 py-1 text-caption text-ink-muted">{f}</li>)}
            </ul>
          </Reveal>
          <Reveal delay={120}><Deck /></Reveal>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-20 md:px-6 md:py-28">
          <Reveal>
            <p className="font-mono text-code text-accent">How it works</p>
            <h2 className="mt-3 max-w-2xl text-[clamp(1.75rem,4vw,2.5rem)] leading-tight font-semibold tracking-[-0.03em] text-ink">From proposal to merged in three moves.</h2>
          </Reveal>
          <Reveal className="mt-10" delay={80}><Steps /></Reveal>
        </div>
      </section>

      <section className="border-t border-line bg-panel">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 md:grid-cols-2 md:px-6 md:py-28">
          <Reveal>
            <p className="font-mono text-code text-accent">Guardrails</p>
            <h2 className="mt-3 text-[clamp(1.5rem,3.5vw,2.25rem)] leading-tight font-semibold tracking-[-0.03em] text-ink">Agents can't sneak in a hex code.</h2>
            <p className="mt-4 text-body text-ink-muted">Claude Code hooks check every edit before it is written. Raw colors, off-scale spacing and unapproved components are stopped with the exact token to use instead, in one line, so the agent fixes it itself.</p>
            <div className="mt-8"><Guardrail /></div>
          </Reveal>
          <Reveal delay={120}>
            <p className="font-mono text-code text-accent">Validated</p>
            <h2 className="mt-3 text-[clamp(1.5rem,3.5vw,2.25rem)] leading-tight font-semibold tracking-[-0.03em] text-ink">Contrast is checked, not hoped for.</h2>
            <p className="mt-4 text-body text-ink-muted">Every color pair is measured with APCA and WCAG in every theme before it reaches you. Move the sliders; this is the same validator.</p>
            <div className="mt-8"><Contrast /></div>
          </Reveal>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-20 md:grid-cols-2 md:px-6 md:py-28">
          <Reveal>
            <p className="font-mono text-code text-accent">Token-light</p>
            <h2 className="mt-3 text-[clamp(1.5rem,3.5vw,2.25rem)] leading-tight font-semibold tracking-[-0.03em] text-ink">Context for the agent, not a novel.</h2>
            <p className="mt-4 text-body text-ink-muted">Agents start with a tiny manifest and pull only the slice they need. Your context window goes to the work, and the system still wins every argument.</p>
          </Reveal>
          <Reveal delay={120}><Budget /></Reveal>
        </div>
      </section>

      <section className="dh-glow border-t border-line">
        <div className="mx-auto max-w-3xl px-4 py-24 text-center md:py-32">
          <Reveal>
            <h2 className="text-[clamp(1.75rem,4.5vw,3rem)] leading-tight font-semibold tracking-[-0.035em] text-ink">See it with a sample repo.</h2>
            <p className="mt-4 text-body text-ink-muted">Eight proposals are waiting. Nothing is written to GitHub.</p>
            <a href="/?demo" className="mt-8 inline-flex h-11 items-center gap-2 rounded-control bg-accent px-5 text-body font-medium text-on-accent shadow-md shadow-edge hover:opacity-90">Open the demo<Icon name="back" size={16} className="rotate-180" /></a>
          </Reveal>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-6 text-caption text-ink-faint md:px-6">
          <Mark size={18} />DesignHub<span className="ml-auto">Private beta</span>
        </div>
      </footer>
    </div>
  );
}
