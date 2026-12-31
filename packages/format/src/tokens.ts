import { cssColor } from './color.js';
import type { Design, TokenFileEntry } from './load.js';
import { ALIAS_RE, type ColorValue, type DimensionValue, type DurationValue, type Meta, type Status, TOKEN_TYPES, type TokenType } from './schema.js';
import type { Violation } from './violation.js';

export interface Token {
  name: string;
  type?: TokenType;
  value: unknown;
  description?: string;
  /** repo-relative path of the file that defines it */
  file: string;
  theme?: string;
  /** effective status: per-token override, else the file status */
  status: Status;
  /** per-token designhub override, when present */
  override?: Partial<Meta>;
  tier: 'primitive' | 'semantic';
  deprecated?: boolean | string;
}

export const NAME_SEG_RE = /^[a-z0-9][a-z0-9-]*$/;
export const cssVar = (name: string) => `--${name.replace(/\./g, '-')}`;
export const isAlias = (v: unknown): v is string => typeof v === 'string' && ALIAS_RE.test(v);
export const aliasTarget = (v: string) => ALIAS_RE.exec(v)![1]!;

/** Names of the tokens a value refers to, at any depth. */
export function aliasesIn(v: unknown): string[] {
  if (isAlias(v)) return [aliasTarget(v)];
  return v && typeof v === 'object' ? Object.values(v).flatMap(aliasesIn) : [];
}
export const containsAlias = (v: unknown): boolean => aliasesIn(v).length > 0;

/** Flatten one DTCG file into tokens; group $type is inherited. */
export function flattenFile(f: TokenFileEntry, problems: Violation[] = []): Token[] {
  const out: Token[] = [];
  const fileStatus: Status = f.meta?.status ?? 'draft';
  const walk = (node: Record<string, unknown>, path: string[], inherited?: TokenType) => {
    const type = (node.$type as TokenType | undefined) ?? inherited;
    if (node.$type !== undefined && !(String(node.$type) in TOKEN_TYPES)) {
      problems.push({ path: f.path, rule: 'token-type', severity: 'error', msg: `${path.join('.') || '(root)'}: unknown $type ${String(node.$type)}` });
    }
    if ('$value' in node) {
      const name = path.join('.');
      const ext = (node.$extensions as { designhub?: Partial<Meta> } | undefined)?.designhub;
      const t: Token = {
        name,
        value: node.$value,
        file: f.path,
        status: ext?.status ?? fileStatus,
        tier: f.theme || containsAlias(node.$value) ? 'semantic' : 'primitive',
      };
      if (type) t.type = type;
      if (typeof node.$description === 'string') t.description = node.$description;
      if (f.theme) t.theme = f.theme;
      if (ext) t.override = ext;
      if (node.$deprecated !== undefined) t.deprecated = node.$deprecated as boolean | string;
      out.push(t);
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith('$')) continue;
      if (!NAME_SEG_RE.test(k)) {
        problems.push({ path: f.path, rule: 'token-name', severity: 'error', msg: `"${[...path, k].join('.')}" segment must be lowercase kebab-case` });
        continue;
      }
      if (!v || typeof v !== 'object' || Array.isArray(v)) {
        problems.push({ path: f.path, rule: 'token-shape', severity: 'error', msg: `${[...path, k].join('.')}: expected a token ({"$value":...}) or a group` });
        continue;
      }
      walk(v as Record<string, unknown>, [...path, k], type);
    }
  };
  walk(f.json, []);
  return out;
}

export type TokenSet = Map<string, Token>;
const isBrand = (file: string) => file.startsWith('design/brand/');

/** All base tokens plus the given theme's overrides (default: first theme). */
export function tokenSet(design: Design, theme: string | undefined = design.themes[0], problems: Violation[] = []): TokenSet {
  const set: TokenSet = new Map();
  for (const f of design.tokenFiles) {
    if (f.theme) continue;
    for (const t of flattenFile(f, problems)) {
      const prev = set.get(t.name);
      // a local token overrides the brand's; two definitions in the same layer are a mistake
      if (prev && !(isBrand(prev.file) && !isBrand(t.file))) problems.push({ path: t.file, rule: 'token-duplicate', severity: 'error', msg: `${t.name} also defined in ${prev.file}` });
      set.set(t.name, t);
    }
  }
  for (const tf of design.tokenFiles.filter((f) => f.theme === theme)) for (const t of flattenFile(tf, problems)) set.set(t.name, t);
  return set;
}

export interface Resolved { type?: TokenType; value: unknown }

/** A reference that leads nowhere. `source` is the token that holds it, which may be several aliases away from the one being resolved. */
export class AliasError extends Error {
  constructor(message: string, readonly source?: string) { super(message); }
}

/** Resolve aliases deeply. Throws an AliasError on missing targets or cycles. */
export function resolveToken(set: TokenSet, name: string, seen: string[] = []): Resolved {
  if (seen.includes(name)) {
    const cycle = seen.slice(seen.indexOf(name));
    throw new AliasError(`alias cycle: ${[...cycle, name].join(' -> ')}`, [...cycle].sort()[0]);
  }
  const t = set.get(name);
  if (!t) throw new AliasError(`unknown token {${name}}${seen.length ? ` (from ${seen.at(-1)})` : ''}`, seen.at(-1));
  const chain = [...seen, name];
  if (isAlias(t.value)) {
    const r = resolveToken(set, aliasTarget(t.value), chain);
    return { type: t.type ?? r.type, value: r.value };
  }
  return { ...(t.type ? { type: t.type } : {}), value: resolveDeep(set, t.value, chain) };
}

function resolveDeep(set: TokenSet, v: unknown, chain: string[]): unknown {
  if (isAlias(v)) return resolveToken(set, aliasTarget(v), chain).value;
  if (Array.isArray(v)) return v.map((x) => resolveDeep(set, x, chain));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveDeep(set, x, chain)]));
  return v;
}

/* ---------- compact text formatting ---------- */

const fmtNum = (n: number) => String(Number(n.toFixed(4)));
const dim = (v: unknown) => (isAlias(v) ? v : `${fmtNum((v as DimensionValue).value)}${(v as DimensionValue).unit}`);
const family = (v: unknown) =>
  isAlias(v) ? v : (Array.isArray(v) ? v : [v]).map((f: string) => (/[\s\d]/.test(f) && !/^[a-z-]+$/.test(f) ? `"${f}"` : f)).join(', ');

/** Compact, CSS-like rendering of a raw or resolved value. Aliases render as {name}. */
export function formatValue(type: TokenType | undefined, v: unknown): string {
  if (isAlias(v)) return v;
  switch (type) {
    case 'color': return cssColor(v as ColorValue);
    case 'dimension': return dim(v);
    case 'duration': return `${fmtNum((v as DurationValue).value)}${(v as DurationValue).unit}`;
    case 'cubicBezier': return `cubic-bezier(${(v as number[]).map(fmtNum).join(', ')})`;
    case 'fontFamily': return family(v);
    case 'fontWeight':
    case 'number': return String(v);
    case 'typography': {
      const t = v as Record<string, unknown>;
      const ls = t.letterSpacing !== undefined ? ` ls=${dim(t.letterSpacing)}` : '';
      return `${String(t.fontWeight)} ${dim(t.fontSize)}/${String(t.lineHeight)} ${family(t.fontFamily)}${ls}`;
    }
    case 'shadow': {
      const layers = (Array.isArray(v) ? v : [v]) as Record<string, unknown>[];
      return layers
        .map((l) => `${l.inset ? 'inset ' : ''}${dim(l.offsetX)} ${dim(l.offsetY)} ${dim(l.blur)} ${dim(l.spread)} ${isAlias(l.color) ? l.color : cssColor(l.color as ColorValue)}`)
        .join(', ');
    }
    case 'transition': {
      const t = v as Record<string, unknown>;
      return `${formatValue('duration', t.duration)} ${formatValue('cubicBezier', t.timingFunction)}${t.delay !== undefined ? ` +${formatValue('duration', t.delay)}` : ''}`;
    }
    case 'gradient':
      return `gradient(${(v as Record<string, unknown>[]).map((x) => `${isAlias(x.color) ? x.color : cssColor(x.color as ColorValue)} ${String(x.position)}`).join(', ')})`;
    default: return JSON.stringify(v);
  }
}

/** Minimal glob: `*` matches one or more segments' worth of characters, e.g. color.text.* */
export function globToRe(glob: string): RegExp {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${esc}$`);
}
