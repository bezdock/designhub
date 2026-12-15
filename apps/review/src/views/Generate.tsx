import { parseDesign, tokensCss } from '@designhub/format/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { core, designFiles } from '../lib/core';
import { fixtureFiles } from '../lib/demo';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Out, Say, Screen, Tool, User } from './Cli';
import gen from './generate.json';

const ASK = 'Design the Ledgerline landing page. Two versions, mobile first.';
const VERSIONS = ['landing', 'landing.b'] as const;
const TARGETS = [
  { id: 'react', label: 'React', file: gen.react, cmd: 'designhub gen landing --target react' },
  { id: 'expo', label: 'Expo', file: gen.expo, cmd: 'designhub gen ledgers --target expo' },
  { id: 'html', label: 'HTML', file: gen.html, cmd: 'designhub gen landing --target html' },
] as const;

/** True once the element scrolls near the viewport, so the 500 KB core loads only for people who reach this section. */
function useNear<T extends Element>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return { ref, near };
}

/** A 390px-wide render, scaled to fit its column. */
function Phone({ html, title }: { html?: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 390));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="relative aspect-[390/700] overflow-hidden rounded-control border border-line bg-canvas">
      {html && scale > 0 ? (
        <iframe title={title} srcDoc={html} sandbox="" tabIndex={-1} aria-hidden className="pointer-events-none absolute top-0 left-0 h-[700px] w-[390px] origin-top-left border-0" style={{ transform: `scale(${scale})` }} />
      ) : <div className="dh-shimmer size-full" />}
    </div>
  );
}

/** The sample's two landing versions, rendered by the same core the review app uses. */
function Versions({ near }: { near: boolean }) {
  const [html, setHtml] = useState<Record<string, string>>({});
  const [kept, setKept] = useState<string>();
  const files = useMemo(() => designFiles(fixtureFiles().files), []);
  useEffect(() => {
    if (!near) return;
    const css = tokensCss(parseDesign(files));
    for (const id of VERSIONS) void core<{ html: string }>({ cmd: 'render', files, id, platform: 'web', theme: 'dark', tokens_css: css, frame: false }).then((r) => setHtml((h) => ({ ...h, [id]: r.html })), () => undefined);
  }, [near, files]);
  return (
    <ul className="grid grid-cols-2 gap-3" aria-label="Versions of the landing screen">
      {VERSIONS.map((id) => (
        <li key={id} className={`grid min-w-0 gap-2 rounded-panel border p-2 transition-colors duration-(--motion-duration-fast) ${kept === id ? 'border-ink' : 'border-line'}`}>
          <Phone html={html[id]} title={`${id}, rendered`} />
          <span className="truncate font-mono text-code text-ink-muted">{id}</span>
          <Button variant={kept === id ? 'approve' : 'quiet'} onClick={() => setKept(id)} aria-pressed={kept === id}>{kept === id ? <><Icon name="check" size={16} />Keeping</> : 'Use this one'}</Button>
        </li>
      ))}
    </ul>
  );
}

function Code() {
  const [target, setTarget] = useState<(typeof TARGETS)[number]['id']>('react');
  const t = TARGETS.find((x) => x.id === target)!;
  return (
    <div className="grid min-w-0 gap-3">
      <div className="dh-code rounded-panel border border-line bg-sunken p-3">
        <Screen>
          <Tool name="Bash" args={t.cmd}><Out><div>{t.file.path} {t.file.lines} lines</div></Out></Tool>
        </Screen>
      </div>
      <div className="min-w-0 overflow-hidden rounded-panel border border-line bg-panel">
        <div role="tablist" aria-label="Code target" className="flex gap-1 border-b border-line p-1">
          {TARGETS.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={target === x.id} onClick={() => setTarget(x.id)}
              className={`h-8 rounded-control px-3 text-body-sm ${target === x.id ? 'bg-raised text-ink shadow-edge ring-1 ring-line' : 'text-ink-muted hover:text-ink'}`}>{x.label}</button>
          ))}
          <span className="ml-auto self-center truncate pr-2 font-mono text-code text-ink-faint max-sm:hidden">{t.file.path}</span>
        </div>
        <pre className="max-h-72 overflow-auto py-3 font-mono text-code leading-relaxed" tabIndex={0} aria-label={t.file.path}>
          {t.file.head.map((l, i) => (
            <div key={i} className="flex"><span className="w-9 shrink-0 pr-3 text-right text-ink-faint select-none">{i + 1}</span><span className="pr-4 whitespace-pre text-ink">{l}</span></div>
          ))}
        </pre>
      </div>
    </div>
  );
}

/** Prompt, versions, code: every output is the sample repo's, from the real CLI (generate.json) and core. */
export function Generate() {
  const { ref, near } = useNear<HTMLDivElement>();
  const step = 'mb-3 flex items-center gap-2 text-caption text-ink-muted';
  const n = (k: number) => <span className="inline-flex size-5 items-center justify-center rounded-full border border-line-strong font-mono text-code text-ink">{k}</span>;
  return (
    <div ref={ref} className="grid gap-8 md:grid-cols-3 md:gap-6">
      <div className="min-w-0">
        <p className={step}>{n(1)}Ask for a screen</p>
        <div className="dh-code rounded-panel border border-line bg-sunken p-3">
          <Screen>
            <User>{ASK}</User>
            <Tool name="Bash" args="designhub screens"><Out>{gen.screens.map((l) => <div key={l}>{l}</div>)}</Out></Tool>
            <Say>Two versions of landing are in design/screens, waiting for your review.</Say>
          </Screen>
        </div>
      </div>
      <div className="min-w-0">
        <p className={step}>{n(2)}Keep one version</p>
        <Versions near={near} />
      </div>
      <div className="min-w-0">
        <p className={step}>{n(3)}Build it as code</p>
        <Code />
      </div>
    </div>
  );
}
