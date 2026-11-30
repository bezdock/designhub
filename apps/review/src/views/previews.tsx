import { contrast, type Flow, flattenFile, type ReviewItem, THRESHOLDS, utf8Bytes } from '@designhub/format/core';
import { Background, Controls, type Edge, MarkerType, type Node, Position, ReactFlow } from '@xyflow/react';
import { type CSSProperties, useEffect, useState } from 'react';
import type { Row } from '../lib/diff';
import { type Contract, cssOf, type Design, hex, resolveCss, themeSets, type TokenSet } from '../lib/model';
import { componentMatrix } from '../lib/preview';
import { Icon, type IconName } from '../ui/Icon';
import { SafeSvg } from '../ui/SafeSvg';
import { StatusChip } from '../ui/StatusChip';

/* ---------- helpers ---------- */

const pick = (set: TokenSet, patterns: RegExp[]) => {
  for (const re of patterns) {
    for (const t of set.values()) {
      if (!re.test(t.name)) continue;
      const r = resolveCss(set, t.name);
      if (r?.type === 'color') return hex(r.value);
    }
  }
  return undefined;
};
const SURFACE = [/^color\.(surface|bg|background)\.(default|page)$/, /^color\.(canvas|page|background|surface)$/, /^color\..*surface/];
const INK = [/^color\.(text|fg|foreground)\.default$/, /^color\.(ink|text|fg)$/];
const BRAND = [/^color\.action\.primary$/, /^color\.(primary|brand|accent|approve)$/, /^color\.action/];

/** The proposed system's own page and text colors for a theme, so previews sit on real surfaces. */
export function surfaceOf(set: TokenSet, dark: boolean): CSSProperties {
  return { background: pick(set, SURFACE) ?? 'Canvas', color: pick(set, INK) ?? 'CanvasText' };
}

export function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="mt-8 first:mt-0">
      <header className="mb-3 flex items-baseline justify-between gap-4">
        <h3 className="text-title-sm text-ink">{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

/* ---------- diff ---------- */

export function DiffRows({ rows }: { rows: Row[] }) {
  if (!rows.length) return null;
  return (
    <Section title="What changed">
      <ul className="divide-y divide-line rounded-panel border border-line bg-panel shadow-edge">
        {rows.map((r) => (
          <li key={r.key} className="grid gap-1 px-4 py-3 md:grid-cols-[minmax(10rem,16rem)_1fr] md:gap-4">
            <span className="font-mono text-code break-all text-ink-muted">{r.key}</span>
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-body-sm">
              {r.before === undefined ? <span className="text-caption text-status-approved">added</span> : <del className="break-all text-ink-muted">{r.before}</del>}
              {r.before !== undefined && r.after !== undefined && <span aria-hidden className="text-ink-muted">→</span>}
              {r.after === undefined ? <span className="text-caption text-status-deprecated">removed</span> : <ins className="break-all text-ink no-underline">{r.after}</ins>}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* ---------- tokens ---------- */

function TokenSample({ set, name }: { set: TokenSet; name: string }) {
  const r = resolveCss(set, name);
  if (!r) return <span className="text-caption text-status-deprecated">unresolved</span>;
  switch (r.type) {
    case 'color':
      return <span className="inline-block h-7 w-11 rounded-control border border-line shadow-edge" style={{ background: r.css }} title={hex(r.value)} />;
    case 'typography': {
      const ls = / ls=(\S+)$/.exec(r.text)?.[1];
      return <span style={{ font: cssOf(r.type, r.value), letterSpacing: ls }}>Settle the March ledger</span>;
    }
    case 'dimension': {
      const isRadius = name.startsWith('radius.');
      return isRadius
        ? <span className="inline-block size-8 border border-line-strong" style={{ borderRadius: r.css }} />
        : <span className="inline-block h-2 bg-ink-muted" style={{ width: r.css }} />;
    }
    case 'duration':
    case 'cubicBezier':
      return <MotionSample set={set} name={name} />;
    case 'fontFamily':
      return <span style={{ fontFamily: r.css }}>Aa 0123456789</span>;
    default:
      return <span className="font-mono text-code">{r.text}</span>;
  }
}

function MotionSample({ set, name }: { set: TokenSet; name: string }) {
  const [on, setOn] = useState(false);
  const r = resolveCss(set, name)!;
  const style: CSSProperties = r.type === 'duration'
    ? { transitionDuration: r.css, transitionTimingFunction: 'ease-out' }
    : { transitionDuration: '600ms', transitionTimingFunction: r.css }; // designhub-ignore: fixed length to show the proposed easing curve
  return (
    <button type="button" onClick={() => setOn(!on)} className="relative h-4 w-24 rounded-full bg-sunken" aria-label={`Play ${name}`}>
      <span className="absolute top-0.5 left-0.5 size-3 rounded-full bg-ink transition-transform" style={{ ...style, transform: on ? 'translateX(5rem)' : 'none' }} />
    </button>
  );
}

/** One token across themes, on the system's own surfaces. */
export function TokenPreview({ design, name }: { design: Design; name: string }) {
  return (
    <div className="dh-canvas grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-3 rounded-panel border border-line p-3">
      {themeSets(design).map(({ theme, set }) => {
        const r = resolveCss(set, name);
        return (
          <figure key={theme} className="rounded-control border border-line p-4 shadow-sm" style={surfaceOf(set, theme === 'dark')}>
            <TokenSample set={set} name={name} />
            <figcaption className="mt-3 font-mono text-code opacity-80">{theme || 'default'} · {r?.text ?? 'unresolved'}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

/** Every token in a file, values per theme. Rows on wide screens, cards on phones. */
export function TokenTable({ design, path }: { design: Design; path: string }) {
  const file = design.tokenFiles.find((f) => f.path === path);
  if (!file) return null;
  const sets = themeSets(design);
  const tokens = flattenFile(file);
  const fileStatus = file.meta?.status;
  const cols = { gridTemplateColumns: `minmax(12rem,1.2fr) repeat(${sets.length}, minmax(0,1fr))` };
  if (tokens.length && tokens.every((t) => resolveCss(sets[0]!.set, t.name)?.type === 'color')) return <SwatchGrid tokens={tokens} sets={sets} fileStatus={fileStatus} />;
  return (
    <div className="rounded-panel border border-line bg-panel shadow-edge">
      <div className="hidden gap-4 border-b border-line px-4 py-2 text-caption text-ink-muted md:grid" style={cols}>
        <span>Token</span>
        {sets.map((s) => <span key={s.theme}>{s.theme || 'value'}</span>)}
      </div>
      <ul className="divide-y divide-line">
        {tokens.map((t) => (
          <li key={t.name} className="grid gap-2 px-4 py-3 md:items-center md:gap-4 md:[grid-template-columns:var(--cols)]" style={{ '--cols': cols.gridTemplateColumns } as CSSProperties}>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 font-mono text-code break-all text-ink">
                {t.name}
                {t.status !== fileStatus && <StatusChip status={t.status} />}
              </div>
              {t.description && <div className="mt-0.5 text-caption text-ink-muted">{t.description}</div>}
            </div>
            {sets.map(({ theme, set }) => (
              <div key={theme} className="flex min-w-0 items-center gap-3">
                <span className="w-10 shrink-0 text-caption text-ink-muted md:hidden">{theme || 'value'}</span>
                <TokenSample set={set} name={t.name} />
                <span className="min-w-0 truncate font-mono text-code text-ink-muted" title={resolveCss(set, t.name)?.text}>{resolveCss(set, t.name)?.text}</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Color tokens as tiles: light value on top, dark below when it differs. */
function SwatchGrid({ tokens, sets, fileStatus }: { tokens: ReturnType<typeof flattenFile>; sets: ReturnType<typeof themeSets>; fileStatus?: string }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {tokens.map((t) => {
        const vals = sets.map(({ theme, set }) => ({ theme, r: resolveCss(set, t.name) }));
        const distinct = new Set(vals.map((v) => v.r?.css)).size > 1;
        return (
          <li key={t.name} className="overflow-hidden rounded-panel border border-line bg-panel shadow-sm shadow-edge">
            <div className="flex h-20 flex-col">
              {(distinct ? vals : vals.slice(0, 1)).map(({ theme, r }) => (
                <span key={theme} className="flex flex-1 items-end justify-end px-2 pb-1" style={{ background: r?.css }} title={`${theme}: ${r?.text}`}>
                  {distinct && <span className="rounded-sm bg-canvas/70 px-1 font-mono text-code text-ink backdrop-blur-sm">{theme}</span>}
                </span>
              ))}
            </div>
            <div className="border-t border-line p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-code font-medium text-ink" title={t.name}>{t.name.replace(/^color\./, '')}</span>
                {t.status !== fileStatus && <StatusChip status={t.status} />}
              </div>
              <div className="truncate font-mono text-code text-ink-faint">{vals[0]?.r?.text}</div>
              {t.description && <div className="mt-1 line-clamp-2 text-caption text-ink-muted">{t.description}</div>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** APCA Lc and WCAG ratio for every declared pair, per theme, rendered on the real pair. */
export function ContrastTable({ design, path }: { design: Design; path: string }) {
  const pairs = design.tokenFiles.find((f) => f.path === path)?.meta?.pairs ?? [];
  if (!pairs.length) return null;
  const sets = themeSets(design);
  return (
    <Section title="Contrast pairs" aside={<span className="text-caption text-ink-muted">APCA Lc · WCAG 2</span>}>
      <div className="grid gap-2">
        {pairs.map(([fg, bg, size = 'body']) => (
          <div key={`${fg}/${bg}`} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(10rem,1fr)_repeat(auto-fit,minmax(11rem,1fr))]">
            <div className="font-mono text-code text-ink-muted">{fg.replace('color.', '')} / {bg.replace('color.', '')} <span className="opacity-70">({size})</span></div>
            {sets.map(({ theme, set }) => {
              const a = resolveCss(set, fg);
              const b = resolveCss(set, bg);
              if (a?.type !== 'color' || b?.type !== 'color') return <div key={theme} className="text-caption text-status-deprecated">unresolved</div>;
              const c = contrast(hex(a.value), hex(b.value));
              const min = THRESHOLDS[size];
              const ok = c.lc >= min.lc && c.wcag >= min.wcag;
              return (
                <div key={theme} className="flex items-center justify-between gap-3 rounded-control border border-line px-3 py-2" style={{ background: b.css, color: a.css }}>
                  <span className={size === 'large' ? 'text-title-sm' : 'text-body-sm'}>{theme} sample</span>
                  <span className="font-mono text-code">{ok ? '' : '✕ '}Lc {c.lc} · {c.wcag}:1</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Section>
  );
}

/* ---------- components ---------- */

export function ComponentPreview({ design, contract }: { design: Design; contract: Contract }) {
  return (
    <div className="dh-canvas grid gap-3 rounded-panel border border-line p-3">
      {themeSets(design).map(({ theme, set }) => {
        const m = componentMatrix(contract, set);
        const variants = m.variants.length ? m.variants : [undefined];
        return (
          <div key={theme} data-noswipe className="overflow-x-auto rounded-panel border border-line p-4 shadow-sm" style={surfaceOf(set, theme === 'dark')}>
            <div className="mb-3 font-mono text-code opacity-70">{theme || 'default'}{m.axis ? ` · rows: ${m.axis}` : ''}</div>
            <table className="border-separate border-spacing-x-4 border-spacing-y-3">
              <thead>
                <tr>
                  <th />
                  {m.states.map((s) => <th key={s} className="text-left font-mono text-code font-normal opacity-70">{s}</th>)}
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => (
                  <tr key={v ?? 'base'}>
                    <th className="pr-2 text-left font-mono text-code font-normal opacity-70">{v ?? ''}</th>
                    {m.states.map((s) => {
                      const cell = m.cell(v, s);
                      return (
                        <td key={s} className="align-middle">
                          <Cell design={design} cell={cell} testId={`cell-${theme}-${v ?? 'base'}-${s}`} />
                          {!cell.styled && <div className="mt-1 text-caption opacity-60">no {s} tokens</div>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

type MatrixCell = ReturnType<ReturnType<typeof componentMatrix>['cell']>;

function Cell({ design, cell, testId }: { design: Design; cell: MatrixCell; testId?: string }) {
  return (
    <span style={cell.root} data-testid={testId}>
      {cell.parts.map((p) => (
        <span key={p.name} style={p.style}>
          {p.name === 'icon' && design.icons[0] ? <SafeSvg svg={design.icons[0].svg} size={16} /> : p.name === 'label' ? 'Label' : p.name}
        </span>
      ))}
    </span>
  );
}

/* ---------- thumbnails: the actual design, wherever an item is listed ---------- */

export function Thumb({ design, item, size = 'md' }: { design: Design; item: ReviewItem; size?: 'md' | 'lg' }) {
  const sets = themeSets(design);
  const set = (sets.find((x) => x.theme === 'light') ?? sets[0]!).set;
  const box = `relative flex shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-sunken text-ink-muted ${size === 'lg' ? 'size-16' : 'size-10'}`;
  const glyph = (name: IconName) => <span className={box}><Icon name={name} size={size === 'lg' ? 24 : 18} /></span>;
  switch (item.kind) {
    case 'token': {
      const r = item.token ? resolveCss(set, item.token) : undefined;
      if (r?.type === 'color') return <span className={box} style={{ background: r.css }} />;
      if (r?.type === 'typography') return <span className={`${box} text-ink`}><span style={{ font: cssOf(r.type, r.value), fontSize: size === 'lg' ? '1.5rem' : '1rem', lineHeight: 1 }}>Aa</span></span>;
      if (r?.type === 'dimension') return <span className={box}><span className="h-1 rounded-full bg-ink" style={{ width: `min(70%, ${r.css})` }} /></span>;
      return glyph('tokens');
    }
    case 'tokens': {
      const file = design.tokenFiles.find((f) => f.path === item.path);
      const colors = file ? flattenFile(file).map((t) => resolveCss(set, t.name)).filter((r) => r?.type === 'color').slice(-4) : [];
      if (colors.length < 2) return glyph(file?.group === 'type' ? 'components' : 'tokens');
      return <span className={`${box} grid grid-cols-2 grid-rows-2`}>{colors.map((r, i) => <span key={i} className="size-full" style={{ background: r!.css }} />)}</span>;
    }
    case 'icon': {
      const svg = design.icons.find((i) => i.path === item.path)?.svg;
      return svg ? <span className={`${box} bg-panel text-ink`}><SafeSvg svg={svg} size={size === 'lg' ? 28 : 18} /></span> : glyph('icons');
    }
    case 'component': {
      const c = design.contracts.find((x) => x.path === item.path)?.data;
      if (!c) return glyph('components');
      const m = componentMatrix(c, set);
      const cell = m.cell(m.variants[0], m.states[0]!);
      return (
        <span className={box} style={surfaceOf(set, false)}>
          <span className={`origin-center ${size === 'lg' ? 'scale-75' : 'scale-[0.4]'}`}><Cell design={design} cell={cell} /></span>
        </span>
      );
    }
    case 'flow':
      return glyph('flows');
  }
}

export function ContractFacts({ contract }: { contract: Contract }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-body-sm sm:grid-cols-[8rem_1fr] sm:gap-y-2 [&>dd]:mb-2 sm:[&>dd]:mb-0 [&>dd]:break-words">
      {contract.description && (<><dt className="text-ink-muted">Purpose</dt><dd className="text-ink">{contract.description}</dd></>)}
      <dt className="text-ink-muted">Anatomy</dt><dd className="font-mono text-code text-ink">{contract.anatomy.join(' · ')}</dd>
      {contract.props && (<><dt className="text-ink-muted">Props</dt><dd className="font-mono text-code text-ink">{Object.entries(contract.props).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' | ') : v}`).join('; ')}</dd></>)}
      {contract.a11y && (<><dt className="text-ink-muted">Accessibility</dt><dd className="font-mono text-code text-ink">{Object.entries(contract.a11y).map(([k, v]) => `${k}=${String(v)}`).join(' ')}</dd></>)}
      {contract.rules?.length ? (<><dt className="text-ink-muted">Rules</dt><dd className="text-ink"><ul className="list-disc pl-4">{contract.rules.map((r) => <li key={r}>{r}</li>)}</ul></dd></>) : null}
      {contract.impl && (<><dt className="text-ink-muted">Code</dt><dd className="font-mono text-code text-ink">{contract.impl}</dd></>)}
    </dl>
  );
}

/* ---------- icons ---------- */

export function IconPreview({ design, svg, name }: { design: Design; svg: string; name: string }) {
  const sets = themeSets(design);
  const light = sets[0]!.set;
  const dark = (sets.find((s) => s.theme === 'dark') ?? sets[0]!).set;
  const surfaces: { label: string; style: CSSProperties }[] = [
    { label: 'light', style: surfaceOf(light, false) },
    { label: 'dark', style: surfaceOf(dark, true) },
  ];
  const brand = pick(light, BRAND);
  if (brand) surfaces.push({ label: 'brand', style: { background: brand, color: surfaceOf(light, false).background as string } });
  return (
    <div>
      <div className="dh-canvas flex flex-wrap gap-3 rounded-panel border border-line p-3">
        {surfaces.map((s) => (
          <div key={s.label} className="flex items-end gap-4 rounded-control border border-line px-4 py-3 shadow-sm" style={s.style}>
            {[16, 20, 24].map((n) => <SafeSvg key={n} svg={svg} size={n} label={`${name} ${n}px on ${s.label}`} />)}
            <span className="font-mono text-code opacity-70">{s.label}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 text-caption text-ink-muted">{utf8Bytes(svg)} B</div>
    </div>
  );
}

/* ---------- flows ---------- */

export function FlowGraph({ flow, onPick }: { flow: Flow; onPick?: (id: string) => void }) {
  const wide = useWide();
  const depth = new Map<string, number>([[flow.nodes[0]!.id, 0]]);
  for (let i = 0; i < flow.nodes.length; i++) {
    for (const e of flow.edges) if (depth.has(e.from) && !depth.has(e.to)) depth.set(e.to, depth.get(e.from)! + 1);
  }
  const lanes = new Map<number, number>();
  const nodes: Node[] = flow.nodes.map((n) => {
    const d = depth.get(n.id) ?? 0;
    const lane = lanes.get(d) ?? 0;
    lanes.set(d, lane + 1);
    return {
      id: n.id,
      position: wide ? { x: d * 330, y: lane * 120 } : { x: lane * 200, y: d * 150 },
      sourcePosition: wide ? Position.Right : Position.Bottom,
      targetPosition: wide ? Position.Left : Position.Top,
      className: 'dh-node',
      data: {
        label: (
          <span className="grid gap-1 text-left">
            <span className="text-body-sm font-medium">{n.label ?? n.id}</span>
            {n.states?.length ? <span className="flex flex-wrap gap-1">{n.states.map((s) => <span key={s} className="rounded-sm bg-sunken px-1.5 text-caption text-ink-muted">{s}</span>)}</span> : null}
          </span>
        ),
      },
    };
  });
  const edges: Edge[] = flow.edges.map((e, i) => ({
    id: `e${i}`, source: e.from, target: e.to, type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed },
    ...(e.on ? { label: e.on, labelBgPadding: [6, 3] as [number, number], labelBgBorderRadius: 4, labelBgStyle: { fill: 'var(--color-panel)' }, labelStyle: { fill: 'var(--color-ink-muted)', fontFamily: 'var(--type-family-mono)' } } : {}),
  }));
  const span = Math.max(...lanes.values(), 1);
  const height = wide ? `${Math.max(16, span * 8 + 6)}rem` : `${Math.max(20, lanes.size * 9.5 + 2)}rem`;
  return (
    <div className="dh-flow overflow-hidden rounded-panel border border-line bg-sunken" style={{ height }} data-testid="flow-graph">
      <ReactFlow key={wide ? 'h' : 'v'} nodes={nodes} edges={edges} fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} minZoom={0.3} nodesDraggable={false} nodesConnectable={false}
        panOnScroll={false} zoomOnScroll={false} preventScrolling={false} onNodeClick={(_, n) => onPick?.(n.id)} proOptions={{ hideAttribution: true }}>
        <Background gap={16} size={1} color="var(--color-line-strong)" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  );
}

function useWide() {
  const q = '(min-width: 48rem)';
  const [wide, setWide] = useState(() => typeof matchMedia === 'undefined' || matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}
