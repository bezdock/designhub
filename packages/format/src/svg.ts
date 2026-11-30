import { METADATA_RE, parseIconMeta } from './load.js';
import type { IconMeta } from './schema.js';
import { utf8Bytes, type Violation } from './violation.js';

export const ICON_MAX_BYTES = 1536;

/** Deterministic icon rules from spec 3.5. */
export function checkSvg(path: string, svg: string): Violation[] {
  const out: Violation[] = [];
  const v = (rule: string, msg: string, fix?: string, severity: Violation['severity'] = 'error') =>
    out.push({ path, rule, severity, msg, ...(fix ? { fix } : {}) });
  const { error } = parseIconMeta(svg);
  if (error) v('icon-meta', error, '<metadata>{"designhub":{"status":"draft","by":"agent"}}</metadata>');
  const root = /<svg\b[^>]*>/.exec(svg)?.[0];
  if (!root) return v('icon-svg', 'not an <svg> document'), out;
  if (!/viewBox="0 0 24 24"/.test(root)) v('icon-grid', 'viewBox must be "0 0 24 24"');
  if (/\s(width|height)="/.test(root)) v('icon-dimensions', 'remove width/height from <svg>', 'size with CSS');
  if (/\sstyle="|<style\b/.test(svg)) v('icon-style', 'inline styles are not allowed');
  if (/<image\b|data:image\//.test(svg)) v('icon-raster', 'embedded raster image');
  if (/<script\b|\son[a-z]+="/i.test(svg)) v('icon-script', 'scripts and event handlers are not allowed');
  const body = svg.replace(METADATA_RE, '');
  for (const m of body.matchAll(/\s(fill|stroke)="([^"]+)"/g)) {
    if (!['currentColor', 'none'].includes(m[2]!)) {
      v('icon-color', `${m[1]}="${m[2]}" is hardcoded`, `${m[1]}="currentColor"`);
      break;
    }
  }
  if (/\sid="/.test(body)) v('icon-id', 'ids can collide when icons are inlined', 'remove id attributes', 'warn');
  const bytes = utf8Bytes(svg);
  if (bytes > ICON_MAX_BYTES) v('icon-size', `${bytes} B > ${ICON_MAX_BYTES} B`, 'simplify paths');
  return out;
}

/** Replace (or insert) the <metadata> block. */
export function setIconMeta(svg: string, meta: IconMeta): string {
  const block = `<metadata>${JSON.stringify(meta)}</metadata>`;
  if (METADATA_RE.test(svg)) return svg.replace(METADATA_RE, block);
  return svg.replace(/(<svg\b[^>]*>)/, `$1${block}`);
}

/** SVG without metadata, whitespace collapsed. */
export function iconBody(svg: string): string {
  return svg.replace(METADATA_RE, '').replace(/>\s+</g, '><').trim();
}

const camel = (a: string) => a.replace(/[-:]([a-z])/g, (_, c: string) => c.toUpperCase());

/** React component source for an icon. */
export function iconJsx(name: string, svg: string): string {
  const comp = name.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase());
  const jsx = iconBody(svg)
    .replace(/\s([a-z]+[-:][a-z-]+)=/g, (_, a: string) => ` ${camel(a)}=`)
    .replace(/\sclass=/g, ' className=')
    .replace(/<svg\b/, '<svg aria-hidden="true" focusable="false" {...props}');
  return `export const ${comp}Icon = (props: React.SVGProps<SVGSVGElement>) => (${jsx});`;
}
