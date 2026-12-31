import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { Contract, Design, TokenSet } from '../lib/model';
import { paintOf } from '../lib/paint';
import { type Cell, componentMatrix, type PartPreview } from '../lib/preview';
import { arcPath, choiceOf, fillOf, isOpenRing, partsOf, shapeOf } from '../lib/shape';
import { SafeSvg } from './SafeSvg';

const px = (v: CSSProperties[keyof CSSProperties] | undefined, or: number) => { const n = parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : or; };
const title = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1).replace(/[-_]/g, ' ')}`;
const paintIn = (s: CSSProperties | undefined, or = 'currentColor') => String(s?.color ?? s?.background ?? or);
const WORDS: Record<string, string> = {
  title: 'Title', name: 'Name', heading: 'Heading', body: 'Body text goes here, over two lines when it needs them.', content: 'Content', description: 'A line of description', sub: 'Second line', subtitle: 'Second line', text: 'Message',
  action: 'Action', value: '64.0', below: 'Text under the ring', hint: 'A hint', placeholder: 'Placeholder', status: 'Status', kind: 'Kind', count: '3', badge: '3',
};
const SHAPES = new Set(['dot', 'divider', 'handle', 'chevron', 'icon', 'leading', 'trailing', 'avatar']);

export interface SpecimenProps {
  c: Contract; set: TokenSet; design: Design; variant: string | undefined; state: string;
  /** the words a screen gives it, when one does */
  label?: string | undefined; text?: string; wide?: boolean;
  /** how wide a component that fills its container is drawn, in its own px */
  room?: number;
  /** leave out the text under a ring, for a small copy beside a full one */
  bare?: boolean;
}

/** A component drawn from its contract: the shape its parts make, in the contract's own colours, sizes and type. */
export function Specimen({ room = 320, ...rest }: SpecimenProps) {
  const p = { ...rest, room };
  const m = componentMatrix(p.c, p.set);
  const cell = m.cell(p.variant, p.state);
  const part = (n: string) => cell.parts.find((x) => x.name === n);
  const shape = shapeOf(p.c);
  if (shape === 'ring') return <Ring {...p} cell={cell} />;
  if (shape === 'bar') return <Bar {...p} cell={cell} />;
  if (shape === 'choices') return <Choices {...p} cell={cell} rest={m.cell(p.variant, 'default')} />;
  if (shape === 'overlay') return <Overlay {...p} cell={cell} />;
  const Show = (x: PartPreview) => <Part key={x.name} p={p} x={x} loading={cell.loading} />;
  if (shape === 'stack') return <span style={{ ...cell.root, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: cell.root.gap ?? px(part('title')?.style.gap, 4), width: room, textAlign: 'left' }}>{cell.parts.map(Show)}</span>;
  if (shape === 'field') return <span style={{ ...cell.root, display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: 220, textAlign: 'left' }}>{cell.parts.map(Show)}</span>;
  if (shape === 'row') {
    const lead = cell.parts.filter((x) => ['icon', 'leading', 'avatar', 'dot'].includes(x.name));
    const tail = cell.parts.filter((x) => ['value', 'amount', 'trailing', 'badge', 'status', 'count', 'chevron'].includes(x.name));
    const line = part('divider');
    const words = cell.parts.filter((x) => ![...lead, ...tail].includes(x) && x !== line);
    return (
      <span style={{ ...cell.root, display: 'flex', position: 'relative', width: room, boxSizing: 'border-box', textAlign: 'left' }}>
        {lead.map(Show)}
        <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, gap: px(part('sub')?.style.gap, 0) }}>{words.map(Show)}</span>
        {tail.map(Show)}
        {p.c.anatomy.includes('chevron?') && !part('chevron') && <Glyph kind="chevron" size={16} />}
        {line && <span aria-hidden style={{ position: 'absolute', insetInline: 0, bottom: 0, height: 1, background: paintIn(line.style) }} />}
      </span>
    );
  }
  return (
    <span style={{ justifyContent: 'center', ...cell.root, ...(p.wide ? { maxWidth: 260, whiteSpace: 'normal', textAlign: 'center' } : { whiteSpace: 'nowrap' }) }}>
      {cell.parts.length ? cell.parts.map(Show) : p.text ?? p.label ?? title(p.c.name)}
      {cell.loading && <span aria-hidden className="dh-spinner absolute inset-0 m-auto size-3.5 rounded-full border-2 border-current border-r-transparent" style={{ color: part('label')?.style.color }} />}
    </span>
  );
}

const LEAD = ['label', 'title', 'name', 'text', 'heading'];
/** One part: a shape when its name says so, otherwise the words a screen or the part's name gives it. */
function Part({ p, x, loading = false }: { p: SpecimenProps; x: PartPreview; loading?: boolean }) {
  const hidden = loading ? { visibility: 'hidden' as const } : {};
  if (SHAPES.has(x.name)) {
    const { gap: _gap, ...style } = x.style;
    if (x.name === 'dot') return <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, background: 'currentColor', flex: 'none', ...style }} />;
    if (x.name === 'handle') return <span aria-hidden style={{ width: 36, height: 4, borderRadius: 999, background: 'currentColor', opacity: x.style.background ? 1 : 0.25, alignSelf: 'center', flex: 'none', ...style }} />;
    const icon = p.design.icons[0];
    return <span aria-hidden style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none', ...style, ...hidden }}>
      {x.name === 'icon' && icon ? <SafeSvg svg={icon.svg} size={px(x.style.width, 16)} /> : <Glyph kind={x.name === 'leading' ? 'back' : x.name === 'chevron' ? 'chevron' : 'round'} size={x.name === 'icon' ? px(x.style.width, 20) : 20} />}
    </span>;
  }
  const invalid = p.state === 'invalid';
  const own: Record<string, string> = { field: invalid ? '-12.00' : '36.20', input: invalid ? '-12.00' : '36.20', error: invalid ? 'Enter an amount above zero' : '', meta: 'Ana paid, split 3 ways', amount: '€36.20' };
  const first = p.c.anatomy.map((a) => a.replace(/\?$/, '')).find((a) => LEAD.includes(a));
  const said = x.name === first ? p.text ?? p.label : undefined;
  const words = said ?? own[x.name] ?? (x.name === 'label' ? title(p.variant && !/^(default|sm|md|lg)$/.test(p.variant) ? p.variant : p.c.name) : WORDS[x.name] ?? title(x.name));
  if (!words) return null;
  const { gap: _gap, ...style } = x.style;
  return <span style={{ ...style, ...hidden }}>{words}</span>;
}

const GLYPH = { back: 'M15 5l-7 7 7 7', chevron: 'M9 5l7 7-7 7', round: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16', square: 'M5 5h14v14H5z', peak: 'M12 5l8 14H4z' };
const Glyph = ({ kind, size }: { kind: keyof typeof GLYPH; size: number }) => <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d={GLYPH[kind]} /></svg>;

type Drawn = SpecimenProps & { cell: Cell; room: number };

function Ring({ c, set, design, variant, state, cell, bare }: Drawn) {
  const get = (n: string) => cell.parts.find((x) => x.name === n);
  const track = get('track'), arc = get('arc') ?? get('ring'), dot = get('dot'), centre = get('centre') ?? get('center') ?? get('value'), below = bare ? undefined : get('below') ?? get('label');
  const { width: _w, height: _h, background, ...root } = cell.root;
  const size = px(cell.root.width, 160), stroke = px(track?.style.width ?? arc?.style.width, size / 12);
  const open = isOpenRing(c), f = fillOf(variant ?? state), r = (size - stroke) / 2 - 1, mid = size / 2;
  const end = ((open ? 135 + 270 * f : -90 + 360 * f) * Math.PI) / 180;
  const { body, muted } = paintOf(design, set);
  // an open ring ends above its box, so the text under it moves up to sit `gap` below the end caps
  const caps = open ? mid + r * Math.SQRT1_2 + stroke / 2 : size;
  return (
    <span style={{ ...root, display: 'flex', flexDirection: 'column', gap: 0, borderRadius: 24, width: size }}>
      <span style={{ position: 'relative', width: size, height: size, borderRadius: '50%', background }}>
        <svg aria-hidden width={size} height={size} style={{ position: 'absolute', inset: 0 }} fill="none" strokeLinecap="round" strokeWidth={stroke}>
          <path data-part="track" d={arcPath(mid, r, 1, open)} stroke={paintIn(track?.style, 'color-mix(in oklch, currentColor 14%, transparent)')} />
          {f > 0 && <path data-part="arc" d={arcPath(mid, r, f, open)} stroke={paintIn(arc?.style)} />}
          {dot && f > 0 && <circle data-part="dot" cx={mid + r * Math.cos(end)} cy={mid + r * Math.sin(end)} r={stroke / 3} strokeWidth="0" style={{ fill: paintIn(dot.style) }} />}
        </svg>
        {centre && (
          <span style={{ position: 'absolute', inset: stroke + px(centre.style.gap, 8), display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
            {(centre.lines.length ? centre.lines : [{ name: 'value', style: centre.style }]).map((l) => <span key={l.name} style={{ ...l.style, ...(l.name === 'value' ? {} : { color: muted.css }) }}>{l.name === 'value' ? (f ? '64.0' : '0') : title(l.name)}</span>)}
          </span>
        )}
      </span>
      {below && <span style={{ font: body, ...below.style, marginTop: caps - size + px(below.style.gap, 12), textAlign: 'center' }}>{WORDS.below}</span>}
    </span>
  );
}

function Bar({ c, variant, state, cell, ...p }: Drawn) {
  const get = (...ns: string[]) => cell.parts.find((x) => ns.includes(x.name));
  const track = get('track'), band = get('band'), fill = get('fill'), mark = get('marker', 'thumb', 'knob', 'needle');
  const f = fillOf(variant ?? state), { padding: _p, paddingInline: _pi, minHeight, background, borderRadius, ...root } = cell.root;
  const line = track ?? { style: { background, minHeight, borderRadius } };
  const high = px(line.style.minHeight ?? track?.style.height, 6), round = line.style.borderRadius ?? borderRadius ?? 999;
  const knob = px(mark?.style.width ?? mark?.style.minHeight, high + 8);
  const words = cell.parts.filter((x) => ![track, band, fill, mark].includes(x));
  return (
    <span style={{ ...root, display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: p.room }}>
      {words.length > 0 && <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>{words.map((x) => <Part key={x.name} p={{ c, variant, state, ...p }} x={x} />)}</span>}
      <span style={{ position: 'relative', height: Math.max(high, knob) }}>
        <span data-part="track" style={{ position: 'absolute', insetInline: 0, top: `calc(50% - ${high / 2}px)`, height: high, borderRadius: round, background: paintIn(line.style, 'color-mix(in oklch, currentColor 14%, transparent)') }} />
        {(band ?? fill) && <span data-part={band ? 'band' : 'fill'} style={{ position: 'absolute', left: band ? '30%' : 0, width: band ? '36%' : `${f * 100}%`, top: `calc(50% - ${high / 2}px)`, height: high, borderRadius: round, background: paintIn((band ?? fill)!.style) }} />}
        {mark && <span data-part="marker" style={{ position: 'absolute', left: `${band ? 48 : f * 100}%`, top: `calc(50% - ${knob / 2}px)`, width: knob, height: knob, marginLeft: -knob / 2, borderRadius: 999, background: paintIn(mark.style), boxShadow: mark.style.boxShadow }} />}
      </span>
    </span>
  );
}

function Choices({ c, variant, state, cell, rest, text, label, ...p }: Drawn & { rest: Cell }) {
  const one = choiceOf(partsOf(c))!;
  const { outline, outlineOffset, ...root } = cell.root;
  const bare = root.background !== undefined && root.padding === undefined && root.paddingInline === undefined;
  const glyphs = ['round', 'peak', 'square'] as const;
  return (
    <span style={{ ...root, display: 'flex', alignItems: 'center', width: p.room, boxSizing: 'border-box', gap: root.gap === 6 ? 4 : root.gap, ...(bare ? { padding: 4 } : {}) }}>
      {[0, 1, 2].map((i) => {
        // the state is one choice's own, unless the whole set is off
        const from = i === 0 || state === 'disabled' ? cell : rest;
        const box = from.parts.find((x) => x.name === one)!;
        const inner = from.parts.filter((x) => x !== box);
        const said = i === 0 && text ? text : ['One', 'Two', 'Three'][i]!;
        return (
          <span key={i} data-part={one} style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: root.borderRadius, textAlign: 'center', ...box.style, ...(i === 0 ? { outline, outlineOffset } : {}) }}>
            {inner.length ? inner.map((x) => (x.name === 'icon' ? <span key="icon" style={{ display: 'flex', color: x.style.color ?? inner.find((y) => y.name === 'label')?.style.color }}><Glyph kind={glyphs[i]!} size={px(x.style.width, 20)} /></span> : <span key={x.name} style={x.style}>{x.name === 'label' ? said : <Part p={{ c, variant, state, label, ...p }} x={x} />}</span>)) : said}
          </span>
        );
      })}
    </span>
  );
}

function Overlay({ c, set, design, variant, state, text, cell }: Drawn) {
  const paint = paintOf(design, set);
  const scrim = cell.parts.find((x) => ['scrim', 'backdrop', 'overlay'].includes(x.name));
  const { borderRadius, ...root } = cell.root;
  const button = design.contracts.find((x) => x.data?.name === 'button')?.data;
  const lines = [0.5, 0.86, 0.7];
  return (
    <span style={{ position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', width: 360, height: 380, overflow: 'hidden', borderRadius: 20, background: paint.paper.css, outline: `1px solid color-mix(in oklch, ${paint.ink.css} 12%, transparent)` }}>
      <span aria-hidden style={{ position: 'absolute', inset: '28px 24px auto', display: 'flex', flexDirection: 'column', gap: 12 }}>{lines.map((w) => <span key={w} style={{ width: `${w * 100}%`, height: 12, borderRadius: 6, background: paint.muted.css, opacity: 0.4 }} />)}</span>
      <span data-part="scrim" style={{ position: 'absolute', inset: 0, background: paintIn(scrim?.style, 'transparent') }} />
      <span style={{ ...root, position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'stretch', textAlign: 'left', gap: px(cell.parts.find((x) => x.name === 'body')?.style.gap ?? cell.parts.find((x) => x.name === 'title')?.style.gap, 12), borderRadius: `${borderRadius ?? 0} ${borderRadius ?? 0} 0 0` }}>
        {cell.parts.filter((x) => x !== scrim).map((x) => (/^(actions?|footer)$/.test(x.name) && button
          ? <span key={x.name} style={{ display: 'flex', flexDirection: 'column' }}><Specimen c={button} set={set} design={design} variant={componentMatrix(button, set).variants[0]} state="default" label="Save" /></span>
          : <Part key={x.name} p={{ c, set, design, variant, state, ...(text ? { text } : {}) }} x={x} />))}
      </span>
    </span>
  );
}

/** Scales every specimen inside by one amount so the largest fits `w` by `h`, and says by how much and how tall that makes it. */
export function useFit(w: number, h: number, most: number) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ k: 1, high: h });
  useLayoutEffect(() => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>('[data-fit]') ?? [])];
    if (!all.length) return;
    const wide = Math.max(...all.map((e) => e.offsetWidth), 1), high = Math.max(...all.map((e) => e.offsetHeight), 1);
    const k = Math.round(Math.min(w / wide, h / high, most) * 100) / 100, drawn = Math.ceil(high * k);
    setFit((f) => (f.k === k && f.high === drawn ? f : { k, high: drawn }));
  });
  return { box, ...fit };
}
export const Fitted = ({ k, w, h, children }: { k: number; w: number; h: number; children: ReactNode }) => (
  <span className="flex items-center justify-center" style={{ width: w, height: h }}>
    <span data-fit className="flex w-max shrink-0" style={{ transform: `scale(${k})` }}>{children}</span>
  </span>
);
