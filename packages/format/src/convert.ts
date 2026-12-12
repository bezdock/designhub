// The free token checker at /tools/tokens: upgrade older token files (Style Dictionary, Tokens Studio, early DTCG drafts)
// to DTCG 2025.10, and check a file against the format. Browser-safe.
import { converter, formatHex, parse } from 'culori';
import { parseDesign } from './load.js';
import { ALIAS_RE, TOKEN_TYPES, type TokenType } from './schema.js';
import { flattenFile, NAME_SEG_RE } from './tokens.js';
import { validateDesign } from './validate.js';
import type { Violation } from './violation.js';

/** Older type names, mostly Tokens Studio and Style Dictionary, and the DTCG type each becomes. */
export const LEGACY_TYPES: Record<string, TokenType> = {
  sizing: 'dimension', spacing: 'dimension', borderRadius: 'dimension', borderWidth: 'dimension', size: 'dimension',
  fontSizes: 'dimension', fontSize: 'dimension', letterSpacing: 'dimension', paragraphSpacing: 'dimension',
  fontFamilies: 'fontFamily', fontWeights: 'fontWeight', lineHeights: 'number', lineHeight: 'number', opacity: 'number',
  boxShadow: 'shadow', time: 'duration',
};
const LEGACY_KEYS = new Set(['value', 'type', 'description', 'comment', 'attributes', 'extensions', 'name', 'path', 'original', 'filePath', 'isSource']);
const TOOL_KEYS = new Set(['$themes', '$metadata']);

export interface Conversion {
  json: Record<string, unknown>;
  /** What changed, one line per kind of change, with counts. */
  changes: string[];
  /** What could not be converted, one line per token. */
  notes: string[];
  tokens: number;
}

const toOklch = converter('oklch');
const round = (n: number, d: number) => Number(n.toFixed(d));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** "fontSize", "Font Size" and "font_size" all become "font-size". Undefined when nothing usable is left. */
export function kebab(seg: string): string | undefined {
  if (NAME_SEG_RE.test(seg)) return seg;
  const k = seg.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return NAME_SEG_RE.test(k) ? k : undefined;
}
const kebabPath = (p: string) => p.split('.').map((s) => kebab(s) ?? s).join('.');

/** Convert one CSS color string to a DTCG color in oklch, keeping the sRGB hex as a fallback. */
export function dtcgColor(css: string): Record<string, unknown> | undefined {
  const c = parse(css.trim());
  if (!c) return undefined;
  const o = toOklch(c);
  const h = o.h === undefined || Number.isNaN(o.h) ? 'none' : round(o.h, 2);
  const out: Record<string, unknown> = { colorSpace: 'oklch', components: [round(o.l, 4), round(o.c, 4), h] };
  if (o.alpha !== undefined && o.alpha < 1) out.alpha = round(o.alpha, 3);
  out.hex = formatHex(c);
  return out;
}

export function convertTokens(input: Record<string, unknown>): Conversion {
  const counts = new Map<string, number>();
  const count = (k: string) => counts.set(k, (counts.get(k) ?? 0) + 1);
  const notes: string[] = [];
  let tokens = 0;

  const alias = (v: unknown, name: string): unknown => {
    if (typeof v !== 'string') return undefined;
    const s = v.trim();
    const tsStudio = /^\$([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_ -]+)*)$/.exec(s);
    const braced = /^\{([^{}]+)\}$/.exec(s);
    const target = tsStudio?.[1] ?? braced?.[1];
    if (target) {
      const out = `{${kebabPath(target)}}`;
      if (out !== v) count('Rewrote references to match the renamed tokens');
      return ALIAS_RE.test(out) ? out : (notes.push(`${name}: the reference ${s} has a name DTCG can't use`), v);
    }
    if (/[{}]/.test(s)) {
      notes.push(`${name}: "${s}" is a formula; DTCG has no math, so set the value by hand`);
      return v;
    }
    return undefined;
  };

  const dim = (v: unknown, name: string): unknown => {
    const a = alias(v, name);
    if (a !== undefined) return a;
    if (isObj(v)) return v;
    if (typeof v === 'number') { count('Gave bare numbers a px unit'); return { value: v, unit: 'px' }; }
    const m = typeof v === 'string' ? /^(-?\d*\.?\d+)(px|rem)?$/.exec(v.trim()) : null;
    if (m && (m[2] || Number(m[1]) === 0)) { count('Turned size strings like "16px" into DTCG dimensions'); return { value: Number(m[1]), unit: m[2] ?? 'px' }; }
    if (m) { count('Gave bare numbers a px unit'); return { value: Number(m[1]), unit: 'px' }; }
    notes.push(`${name}: "${String(v)}" isn't px or rem, which is all DTCG dimensions allow`);
    return v;
  };

  const color = (v: unknown, name: string): unknown => {
    const a = alias(v, name);
    if (a !== undefined) return a;
    if (typeof v !== 'string') return v;
    const c = dtcgColor(v);
    if (c) { count('Turned color strings into DTCG color objects (oklch, with the hex kept)'); return c; }
    notes.push(`${name}: "${v}" isn't a color this tool can read`);
    return v;
  };

  const num = (v: unknown, name: string): unknown => {
    const a = alias(v, name);
    if (a !== undefined) return a;
    if (typeof v === 'number') return v;
    const s = typeof v === 'string' ? v.trim() : '';
    if (/^-?\d*\.?\d+%$/.test(s)) { count('Turned percentages into plain numbers (150% is 1.5)'); return round(Number(s.slice(0, -1)) / 100, 4); }
    if (/^-?\d*\.?\d+$/.test(s)) { count('Turned number strings into numbers'); return Number(s); }
    notes.push(`${name}: "${String(v)}" isn't a plain number`);
    return v;
  };

  const weight = (v: unknown, name: string): unknown => {
    const a = alias(v, name);
    if (a !== undefined) return a;
    if (typeof v !== 'string') return v;
    if (/^\d+$/.test(v.trim())) { count('Turned font weights like "700" into numbers'); return Number(v); }
    const w = v.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/^(semi|demi|extra|ultra)(?=[a-z])/, '$1-');
    if (w !== v) count('Wrote font weight names the way DTCG spells them');
    return w;
  };

  const family = (v: unknown, name: string): unknown => {
    const a = alias(v, name);
    if (a !== undefined) return a;
    if (typeof v !== 'string' || !v.includes(',')) return v;
    count('Split font stacks into lists');
    return v.split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  };

  const duration = (v: unknown, name: string): unknown => {
    const a = alias(v, name);
    if (a !== undefined) return a;
    if (isObj(v)) return v;
    if (typeof v === 'number') { count('Turned durations into DTCG durations'); return { value: v, unit: 'ms' }; }
    const m = typeof v === 'string' ? /^(\d*\.?\d+)(ms|s)$/.exec(v.trim()) : null;
    if (m) { count('Turned durations into DTCG durations'); return { value: Number(m[1]), unit: m[2] }; }
    notes.push(`${name}: "${String(v)}" isn't a duration in ms or s`);
    return v;
  };

  const bezier = (v: unknown, name: string): unknown => {
    const a = alias(v, name);
    if (a !== undefined) return a;
    const m = typeof v === 'string' ? /^cubic-bezier\(([^)]+)\)$/.exec(v.trim()) : null;
    if (!m) return v;
    count('Turned cubic-bezier() strings into lists of four numbers');
    return m[1]!.split(',').map((n) => Number(n.trim()));
  };

  const shadowLayer = (v: unknown, name: string): unknown => {
    if (!isObj(v)) return v;
    const legacy = 'x' in v || 'y' in v || 'type' in v;
    const out: Record<string, unknown> = {
      color: color(v.color, `${name}.color`),
      offsetX: dim(legacy ? v.x : v.offsetX, `${name}.offsetX`),
      offsetY: dim(legacy ? v.y : v.offsetY, `${name}.offsetY`),
      blur: dim(v.blur ?? 0, `${name}.blur`),
      spread: dim(v.spread ?? 0, `${name}.spread`),
    };
    if (v.inset === true || v.type === 'innerShadow') out.inset = true;
    if (legacy) count('Rewrote Tokens Studio shadows in DTCG shadow fields');
    return out;
  };

  const TYPO_KEYS = new Set(['fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'lineHeight']);
  const typography = (v: unknown, name: string): unknown => {
    const a = alias(v, name);
    if (a !== undefined || !isObj(v)) return a ?? v;
    const out: Record<string, unknown> = {};
    if (v.fontFamily !== undefined) out.fontFamily = family(v.fontFamily, `${name}.fontFamily`);
    if (v.fontSize !== undefined) out.fontSize = dim(v.fontSize, `${name}.fontSize`);
    if (v.fontWeight !== undefined) out.fontWeight = weight(v.fontWeight, `${name}.fontWeight`);
    if (v.letterSpacing !== undefined) {
      const ls = String(v.letterSpacing).trim();
      if (/^-?0*\.?0+%?$/.test(ls)) out.letterSpacing = { value: 0, unit: 'px' };
      else if (ls.endsWith('%')) notes.push(`${name}.letterSpacing: "${ls}" is a percentage; DTCG needs px or rem, so it was left out`);
      else out.letterSpacing = dim(v.letterSpacing, `${name}.letterSpacing`);
    }
    if (v.lineHeight !== undefined) {
      if (String(v.lineHeight).toLowerCase() === 'auto') notes.push(`${name}.lineHeight: "auto" has no DTCG value; set a number like 1.5`);
      else out.lineHeight = num(v.lineHeight, `${name}.lineHeight`);
    }
    const dropped = Object.keys(v).filter((k) => !TYPO_KEYS.has(k));
    if (dropped.length) notes.push(`${name}: left out ${dropped.join(', ')}, which DTCG typography doesn't have`);
    return out;
  };

  const value = (type: TokenType | undefined, v: unknown, name: string): unknown => {
    switch (type) {
      case 'color': return color(v, name);
      case 'dimension': return dim(v, name);
      case 'number': return num(v, name);
      case 'fontWeight': return weight(v, name);
      case 'fontFamily': return family(v, name);
      case 'duration': return duration(v, name);
      case 'cubicBezier': return bezier(v, name);
      case 'shadow': return Array.isArray(v) ? v.map((l, i) => shadowLayer(l, `${name}[${i}]`)) : alias(v, name) ?? shadowLayer(v, name);
      case 'typography': return typography(v, name);
      default: return alias(v, name) ?? v;
    }
  };

  const mapType = (raw: unknown, name: string): TokenType | string | undefined => {
    if (raw === undefined) return undefined;
    const s = String(raw);
    if (s in TOKEN_TYPES) return s as TokenType;
    const t = LEGACY_TYPES[s];
    if (t) { count(`Renamed older types (${s} and the like) to DTCG types`); return t; }
    notes.push(`${name}: DTCG has no "${s}" type; it was kept, so set a DTCG type`);
    return s;
  };

  const isLegacyToken = (n: Record<string, unknown>) => 'value' in n && !('$value' in n) && Object.keys(n).every((k) => LEGACY_KEYS.has(k) || k.startsWith('$'));

  const walk = (node: Record<string, unknown>, path: string[], inherited?: TokenType): Record<string, unknown> => {
    const name = path.join('.') || '(root)';
    const legacy = isLegacyToken(node);
    if (legacy || '$value' in node) {
      tokens++;
      if (legacy) count('Renamed value, type and description to $value, $type and $description');
      const rawType = node.$type ?? (legacy ? node.type : undefined);
      const type = mapType(rawType, name);
      const known = type && type in TOKEN_TYPES ? (type as TokenType) : undefined;
      const out: Record<string, unknown> = { $value: value(known ?? (type ? undefined : inherited), legacy ? node.value : node.$value, name) };
      if (type) out.$type = type;
      const desc = node.$description ?? (legacy ? node.description ?? node.comment : undefined);
      if (desc !== undefined) out.$description = desc;
      if (node.$deprecated !== undefined) out.$deprecated = node.$deprecated;
      if (node.$extensions !== undefined) out.$extensions = node.$extensions;
      else if (legacy && node.extensions !== undefined) out.$extensions = node.extensions;
      return out;
    }
    const out: Record<string, unknown> = {};
    const type = mapType(node.$type, name);
    const known = type && type in TOKEN_TYPES ? (type as TokenType) : inherited;
    // Rename every child first, so a name that two children would share stays as it was.
    const keys = Object.keys(node).filter((k) => !k.startsWith('$'));
    const target = new Map(keys.map((k) => [k, kebab(k) ?? k]));
    const uses = new Map<string, number>();
    for (const t of target.values()) uses.set(t, (uses.get(t) ?? 0) + 1);
    for (const [k, v] of Object.entries(node)) {
      if (k === '$type') { if (type) out.$type = type; continue; }
      if (TOOL_KEYS.has(k)) { count(`Left out Tokens Studio's ${k}, which isn't part of a DTCG file`); continue; }
      if (k.startsWith('$')) { out[k] = v; continue; }
      let key = target.get(k)!;
      if (!kebab(k)) notes.push(`${[...path, k].join('.')}: no usable kebab-case name; kept as is`);
      else if (key !== k && uses.get(key)! > 1) {
        notes.push(`${[...path, k].join('.')}: renaming it to "${key}" would clash with another name; kept as is`);
        key = k;
      }
      if (key !== k) count('Renamed groups and tokens to lowercase kebab-case');
      out[key] = isObj(v) ? walk(v, [...path, key], known) : v;
    }
    return out;
  };

  const json = walk(input, []);
  const changes = [...counts].map(([k, n]) => (n > 1 ? `${k} (${n})` : k));
  return { json, changes, notes, tokens };
}

export interface TokenCheck { violations: Violation[]; tokens: number; json?: Record<string, unknown>; syntax?: { msg: string; line?: number; column?: number } }

/** Parse JSON text, with the line and column of a syntax error when the engine reports a position. */
export function parseJson(text: string): { json?: unknown; error?: TokenCheck['syntax'] } {
  try { return { json: JSON.parse(text) }; } catch (e) {
    const msg = (e as Error).message;
    const pos = /position (\d+)/.exec(msg);
    const lc = /line (\d+) column (\d+)/.exec(msg);
    if (lc) return { error: { msg, line: Number(lc[1]), column: Number(lc[2]) } };
    if (!pos) return { error: { msg } };
    const before = text.slice(0, Number(pos[1])).split('\n');
    return { error: { msg, line: before.length, column: before.at(-1)!.length + 1 } };
  }
}

/** DesignHub's own status line, which plain DTCG files don't have. Its absence isn't a DTCG problem. */
const DESIGNHUB_ONLY = new Set(['status']);

/** Check one token file against DTCG 2025.10 and DesignHub's naming rules. Only checks that apply to a single file run. */
export function checkTokenFile(json: unknown): Pick<TokenCheck, 'violations' | 'tokens'> {
  const path = 'design/tokens/tokens.tokens.json';
  if (!isObj(json)) return { violations: [{ path, rule: 'token-shape', severity: 'error', msg: 'a token file is a JSON object of groups and tokens' }], tokens: 0 };
  const design = parseDesign({ [path]: JSON.stringify(json) });
  // A file on its own can't see tokens that its other files define, so a reference outside it is only a warning.
  const violations = validateDesign(design).filter((v) => v.path === path && !DESIGNHUB_ONLY.has(v.rule)).map((v) => {
    const m = /unknown token \{([^}]+)\}/.exec(v.msg);
    return m ? { ...v, severity: 'warn' as const, msg: v.msg.replace(m[0], `${m[1]} isn't in this file`), fix: 'fine if another of your token files defines it' } : v;
  });
  const entry = design.tokenFiles[0];
  return { violations, tokens: entry ? flattenFile(entry).length : 0 };
}
