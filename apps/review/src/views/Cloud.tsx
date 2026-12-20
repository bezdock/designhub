import { useEffect, useRef, useState } from 'react';
import { useNear } from '../lib/near';
import { usePageDark } from '../lib/theme';
import story from './story.json';

const STEP = 3200;
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const tone = (v: string) => (v === 'approved' ? 'text-status-approved' : v === 'in_review' ? 'text-status-review' : 'text-ink-muted');

/**
 * What design/ holds, as a cloud of points: one sheet per kind of file. A callout per sheet shows a real file from
 * the sample repo; the current one is joined to its sheet by an accent line. The canvas code loads near the screen.
 */
export function Cloud({ h2 }: { h2: string }) {
  const { ref, near } = useNear<HTMLElement>('600px');
  const canvas = useRef<HTMLCanvasElement>(null);
  const line = useRef<SVGLineElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const chips = useRef<(HTMLButtonElement | null)[]>([]);
  const engine = useRef<{ setActive: (i: number) => void; setColors: (a: string, b: string, d: boolean) => void; stop: () => void } | null>(null);
  const [cur, setCur] = useState(0);
  const [held, setHeld] = useState(false);
  const dark = usePageDark();
  const live = useRef(cur);
  live.current = cur;

  useEffect(() => {
    if (!near) return;
    let off = false;
    void import('./cloud-gl').then(({ startCloud }) => {
      const c = canvas.current, fig = ref.current;
      if (off || !c || !fig) return;
      const colors = () => ({ ink: getComputedStyle(c).color, accent: getComputedStyle(line.current!).color });
      engine.current = startCloud(c, {
        ...colors(), dark, still: calm(),
        view: () => {
          const W = c.clientWidth, H = c.clientHeight, side = chips.current[0]?.offsetWidth ?? 0;
          // phones: the cloud above, the callouts below it
          const top = chips.current[0]?.parentElement?.offsetTop ?? H;
          if (W < 768) return { cx: W / 2, cy: top * 0.47, size: Math.min(W * 0.4, top * 0.37) };
          const room = W - side;
          return { cx: side + room / 2, cy: H * 0.5, size: Math.min(H * 0.4, room * 0.36) };
        },
        onAnchor: (x, y) => {
          const chip = chips.current[live.current], l = line.current, d = dot.current;
          if (!chip || !l || !d) return;
          // on phones the callouts sit below the cloud, so the ring marks the sheet without a line
          const wide = (canvas.current?.clientWidth ?? 0) >= 768;
          const x1 = wide ? chip.offsetLeft + chip.offsetWidth : x, y1 = wide ? chip.offsetTop + chip.offsetHeight / 2 : y;
          l.setAttribute('x1', String(x1)); l.setAttribute('y1', String(y1)); l.setAttribute('x2', String(x)); l.setAttribute('y2', String(y));
          d.setAttribute('cx', String(x)); d.setAttribute('cy', String(y));
          l.parentElement!.style.opacity = '1';
        },
      });
      engine.current.setActive(live.current);
    });
    return () => { off = true; engine.current?.stop(); engine.current = null; };
    // the engine takes theme changes through setColors below, so a theme change does not restart it
  }, [near]);

  useEffect(() => {
    const c = canvas.current, l = line.current;
    if (c && l) engine.current?.setColors(getComputedStyle(c).color, getComputedStyle(l).color, dark);
  }, [dark]);

  useEffect(() => { engine.current?.setActive(cur); }, [cur]);

  useEffect(() => {
    if (held || !near || calm()) return;
    const id = setInterval(() => setCur((i) => (i + 1) % story.cloud.length), STEP);
    return () => clearInterval(id);
  }, [held, near]);

  return (
    <section id="files" className="scroll-mt-20 pt-16 md:pt-28">
      <h2 className={h2}>One folder holds the design.</h2>
      <p className="mt-4 max-w-2xl text-body text-ink-muted">Tokens, icons, components, screens and flows are plain text in design/. Agents read a short manifest first, then only the files a task needs.</p>
      <figure ref={ref} className="relative mt-6 h-[40rem] md:h-[32rem]">
        <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full text-ink" />
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible text-accent opacity-0 transition-opacity duration-(--motion-duration-base)">
          <line ref={line} stroke="currentColor" strokeWidth="1" />
          <circle ref={dot} r="4.5" className="fill-canvas" stroke="currentColor" strokeWidth="1.25" />
        </svg>
        <div role="group" aria-label="Files in design/" className="absolute inset-x-0 bottom-8 grid gap-2 md:top-0 md:right-auto md:bottom-0 md:w-80 md:content-center">
          {story.cloud.map((x, i) => (
            <button key={x.kind} ref={(el) => { chips.current[i] = el; }} type="button" aria-pressed={i === cur} onClick={() => { setCur(i); setHeld(true); }}
              className={`grid gap-0.5 rounded-sheet border bg-panel/75 px-3.5 py-2.5 text-left backdrop-blur-xl transition-colors duration-(--motion-duration-fast) ${i === cur ? 'border-line-strong shadow-lg shadow-edge' : 'border-line hover:bg-sunken'}`}>
              <span className="font-mono text-caption tracking-[.08em] text-ink-muted uppercase">{x.kind}</span>
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <b className="truncate font-mono text-body-sm font-medium text-ink">{x.name}</b>
                <span className={`font-mono text-body-sm ${tone(x.value)}`}>{x.value.replace('_', ' ')}</span>
              </span>
            </button>
          ))}
        </div>
        <figcaption className="absolute right-0 bottom-0 font-mono text-code text-ink-faint">design/ in the sample repo, Ledgerline</figcaption>
      </figure>
    </section>
  );
}
