import { useId, useMemo } from 'react';
import { camel, SafeSvg, SHAPE_ATTRS } from './SafeSvg';

type Pt = [number, number];
interface Shape { tag: string; props: Record<string, string>; closed: boolean; pts: Pt[] }

const NS = 'http://www.w3.org/2000/svg';
const SAMPLES = 32;

const pathOf = (d: string) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); return p; };

/** One `d` per subpath, each starting at an absolute point, since a relative move reads from where the last one ended. */
function subpaths(d: string): string[] {
  const parts = d.match(/[Mm][^Mm]*/g) ?? [];
  const out: string[] = [];
  let end: Pt = [0, 0];
  for (const part of parts) {
    const [, x, y, rest] = /^[Mm]\s*(-?\d*\.?\d+(?:e[-+]?\d+)?)[\s,]*(-?\d*\.?\d+(?:e[-+]?\d+)?)([\s\S]*)$/i.exec(part) ?? [];
    if (x === undefined || y === undefined) continue;
    const rel = part[0] === 'm';
    const at: Pt = rel ? [end[0] + Number(x), end[1] + Number(y)] : [Number(x), Number(y)];
    // numbers right after a move are lines, relative when the move was
    const tail = rest ?? '';
    const abs = `M${at[0]} ${at[1]}${/^[\s,]*[-.\d]/.test(tail) ? (rel ? 'l' : 'L') : ''}${tail}`;
    out.push(abs);
    const p = pathOf(abs);
    const e = p.getPointAtLength(p.getTotalLength());
    end = [e.x, e.y];
  }
  return out;
}

/** A basic shape as path data: browsers only measure paths that are not on the page. */
function dOf(tag: string, a: Record<string, string>): string {
  const n = (k: string, or = 0) => Number(a[k] ?? or);
  switch (tag) {
    case 'path': return a.d ?? '';
    case 'line': return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    case 'polyline': return `M${a.points ?? ''}`;
    case 'polygon': return `M${a.points ?? ''}Z`;
    case 'rect': return `M${n('x')} ${n('y')}h${n('width')}v${n('height')}h${-n('width')}Z`;
    default: {
      const rx = n('rx', n('r')), ry = n('ry', n('r'));
      return `M${n('cx') - rx} ${n('cy')}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
    }
  }
}

function shape(tag: string, props: Record<string, string>): Shape {
  const d = dOf(tag, props);
  const el = pathOf(d);
  const len = el.getTotalLength();
  const pts = Array.from({ length: SAMPLES + 1 }, (_, i): Pt => { const p = el.getPointAtLength((len * i) / SAMPLES); return [p.x, p.y]; });
  const a = pts[0]!, b = pts.at(-1)!;
  return { tag, props, closed: /z\s*$/i.test(d) || (len > 0 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01), pts };
}

const within = ([x, y]: Pt, poly: Pt[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inside = (s: Shape, outer: Shape) => s !== outer && s.pts.filter((p) => within(p, outer.pts)).length > s.pts.length * 0.8;

/**
 * Sorts a line icon into what a filled version needs: closed shapes to fill, detail inside them to cut out, and
 * open lines to keep as lines. Undefined when the file is not a plain line icon, so it is shown as drawn.
 */
function fillOf(svg: string) {
  try { return sort(svg); } catch { return undefined; } // path data the browser cannot measure
}

function sort(svg: string) {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  if (root.getAttribute('fill') !== 'none' || !root.getAttribute('stroke') || root.querySelector('g, [transform], [fill], [stroke]')) return undefined;
  const shapes: Shape[] = [];
  for (const el of Array.from(root.children)) {
    if (!['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'].includes(el.tagName)) continue;
    const props = Object.fromEntries(Array.from(el.attributes).filter((a) => SHAPE_ATTRS.has(a.name)).map((a) => [a.name, a.value]));
    if (el.tagName === 'path') for (const d of subpaths(props.d ?? '')) shapes.push(shape('path', { ...props, d }));
    else shapes.push(shape(el.tagName, props));
  }
  const closed = shapes.filter((s) => s.closed);
  const depth = (s: Shape) => closed.filter((o) => inside(s, o)).length;
  const solid = closed.filter((s) => depth(s) % 2 === 0);
  const cut = shapes.filter((s) => (s.closed ? depth(s) % 2 === 1 : depth(s) > 0));
  const lines = shapes.filter((s) => !s.closed && depth(s) === 0);
  const rootProps = Object.fromEntries(Array.from(root.attributes).filter((a) => SHAPE_ATTRS.has(a.name) || a.name === 'viewBox').map((a) => [camel(a.name), a.value]));
  return { solid, cut, lines, rootProps, box: root.getAttribute('viewBox') ?? '0 0 24 24', width: Number(root.getAttribute('stroke-width') ?? 1) };
}

/** Whether a filled version has anything to fill; a check or a plus is only lines, so it gets heavier ones. */
export const hasFill = (svg: string) => { const f = fillOf(svg); return !f || f.solid.length > 0; };

/** An icon from the repo: outline as drawn, or filled as a suggestion, with the detail cut out so any background shows through. */
export function Glyph({ svg, size, fill }: { svg: string; size: number; fill: boolean }) {
  const id = useId();
  const f = useMemo(() => (fill ? fillOf(svg) : undefined), [svg, fill]);
  if (!f) return <SafeSvg svg={svg} size={size} />;
  const draw = (s: Shape, i: number, extra: Record<string, string | number> = {}) => {
    const Tag = s.tag as 'path';
    return <Tag key={i} {...Object.fromEntries(Object.entries(s.props).map(([k, v]) => [camel(k), v]))} {...extra} />;
  };
  const [x, y, w, h] = f.box.split(/[\s,]+/);
  return (
    <svg {...f.rootProps} width={size} height={size} aria-hidden>
      {f.cut.length > 0 && (
        <mask id={id} maskUnits="userSpaceOnUse" x={x} y={y} width={w} height={h}>
          <rect x={x} y={y} width={w} height={h} fill="white" stroke="none" />
          {f.cut.map((s, i) => draw(s, i, { stroke: s.closed ? 'none' : 'black', fill: s.closed ? 'black' : 'none' }))}
        </mask>
      )}
      <g mask={f.cut.length ? `url(#${id})` : undefined}>{f.solid.map((s, i) => draw(s, i, { fill: 'currentColor' }))}</g>
      {f.lines.map((s, i) => draw(s, i, f.solid.length ? {} : { strokeWidth: f.width * 1.5 }))}
    </svg>
  );
}
