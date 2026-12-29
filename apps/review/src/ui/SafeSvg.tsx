import { createElement, type ReactNode } from 'react';

const TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
/** Presentation and geometry attributes a shape may carry. */
export const SHAPE_ATTRS = new Set([
  'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'height', 'points', 'transform',
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'fill-rule', 'clip-rule', 'opacity',
]);
const ATTRS = new Set([...SHAPE_ATTRS, 'viewBox', 'xmlns']);
export const camel = (a: string) => a.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function toReact(el: Element, key: number): ReactNode {
  const tag = el.tagName.toLowerCase() === 'svg' ? 'svg' : el.tagName;
  if (!TAGS.has(tag)) return null;
  const props: Record<string, string | number> = { key };
  for (const a of Array.from(el.attributes)) if (ATTRS.has(a.name) && !/^\s*(javascript|data):/i.test(a.value)) props[camel(a.name)] = a.value;
  return createElement(tag, props, ...Array.from(el.children).map((c, i) => toReact(c, i)));
}

/** Renders repo SVG through an allowlist, so icon files can never run script in the reviewer's session. */
export function SafeSvg({ svg, size, label }: { svg: string; size: number; label?: string }) {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.tagName.toLowerCase() !== 'svg') return null;
  const node = toReact(root, 0) as React.ReactElement<Record<string, unknown>>;
  return createElement('svg', {
    ...node.props,
    width: size,
    height: size,
    role: label ? 'img' : undefined,
    'aria-label': label,
    'aria-hidden': label ? undefined : true,
  });
}
