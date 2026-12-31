import { formatHex } from 'culori';
import { colorDistance, cssColor, hexOf, parseCssColor } from './color.js';
import type { Design } from './load.js';
import { dp, isReactNative, millis, nativeRef, themedGroups } from './react-native.js';
import type { ColorValue, DimensionValue, DurationValue } from './schema.js';
import { cssVar, resolveToken, type Token, tokenSet } from './tokens.js';
import type { Violation } from './violation.js';

const UI_FILE_RE = /\.(css|scss|sass|less|tsx|jsx|vue|svelte|astro|html)$/;
/** Is this a file the code check reads? React Native keeps styles in plain .ts files too. */
export const isUiFile = (path: string, reactNative = false) => UI_FILE_RE.test(path) || (reactNative && /\.ts$/.test(path) && !/\.(?:d|test|spec)\.ts$/.test(path));
const IGNORE = 'designhub-ignore';
/** `designhub-ignore[rule,rule]: reason`, `designhub-ignore-next-line: reason` or `designhub-ignore-file: reason`. A reason is required. */
const IGNORE_RE = /designhub-ignore(-next-line|-file)?(?:\[([\w,-]+)\])?(?::\s*(\S[^*]*?))?\s*(?:\*\/\s*\}?|-->)?\s*$/;

export interface Ignore { line: number; nextLine: boolean; rules?: string[]; reason?: string; text: string }

/** Every designhub-ignore comment in a file, with its rules and reason. */
export function findIgnores(text: string): Ignore[] {
  const out: Ignore[] = [];
  text.split('\n').forEach((l, i) => {
    if (!l.includes(IGNORE)) return;
    const m = IGNORE_RE.exec(l.slice(l.indexOf(IGNORE)));
    const reason = m?.[3]?.trim();
    out.push({ line: i + 1, nextLine: m?.[1] === '-next-line', ...(m?.[2] ? { rules: m[2].split(',') } : {}), ...(reason && reason.length >= 3 ? { reason } : {}), text: l.trim() });
  });
  return out;
}

interface Scale { name: string; px: number; ok?: boolean }
export interface CodeContext {
  byVar: Map<string, Token>;
  colors: { name: string; css: string; semantic: boolean; ok?: boolean }[];
  space: Scale[];
  radius: Scale[];
  fontSize: Scale[];
  /** size.* tokens: control heights, tiles, icons */
  size: Scale[];
  durations: { name: string; ms: number; ok?: boolean }[];
  reactNative: boolean;
  /** how code refers to a token, for suggestions */
  ref: (name: string) => string;
}

export function codeContext(design: Design): CodeContext {
  const set = tokenSet(design);
  const reactNative = isReactNative(design);
  const themed = themedGroups(design);
  const ctx: CodeContext = {
    byVar: new Map(), colors: [], space: [], radius: [], fontSize: [], size: [], durations: [],
    reactNative, ref: reactNative ? (n) => nativeRef(n, themed) : (n) => `var(${cssVar(n)})`,
  };
  for (const t of set.values()) {
    ctx.byVar.set(cssVar(t.name), t);
    let r;
    try { r = resolveToken(set, t.name); } catch { continue; }
    const ns = t.name.split('.')[0];
    if (t.status === 'deprecated') continue;
    const ok = t.status === 'approved';
    if (r.type === 'color') ctx.colors.push({ name: t.name, css: hexOf(r.value as ColorValue), semantic: t.tier === 'semantic', ok });
    else if (r.type === 'dimension' && ns === 'space') ctx.space.push({ name: t.name, px: dp(r.value as DimensionValue), ok });
    else if (r.type === 'dimension' && ns === 'radius') ctx.radius.push({ name: t.name, px: dp(r.value as DimensionValue), ok });
    else if (r.type === 'dimension' && ns === 'size') ctx.size.push({ name: t.name, px: dp(r.value as DimensionValue), ok });
    else if (r.type === 'typography') ctx.fontSize.push({ name: t.name, px: dp((r.value as { fontSize: DimensionValue }).fontSize), ok });
    else if (r.type === 'duration') ctx.durations.push({ name: t.name, ms: millis(r.value as DurationValue), ok });
  }
  return ctx;
}

/** Closest token; approved tokens win over closer ones still in review, since code must ship on approved tokens. */
function nearest<T extends { name: string; ok?: boolean }>(list: T[], score: (x: T) => number): T | undefined {
  let best: T | undefined;
  let bs = Infinity;
  for (const x of list) {
    const s = score(x) + (x.ok === false ? 1e6 : 0);
    if (s < bs) { bs = s; best = x; }
  }
  return best;
}

export function suggestColor(ctx: CodeContext, css: string): string | undefined {
  const pool = ctx.colors.some((c) => c.semantic) ? ctx.colors.filter((c) => c.semantic) : ctx.colors;
  const n = nearest(pool, (c) => colorDistance(c.css, css));
  return n && ctx.ref(n.name);
}
const suggestScale = (ctx: CodeContext, list: Scale[], px: number) => {
  const n = nearest(list, (s) => Math.abs(s.px - px));
  return n && ctx.ref(n.name);
};
const suggestDuration = (ctx: CodeContext, ms: number) => suggestScale(ctx, ctx.durations.map((d) => ({ ...d, px: d.ms })), ms);

const COLOR_RE = /(?<![\w&/-])(#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\([^)]*\))/g;
const FONT_SIZE_RE = /(?:font-size\s*:\s*|fontSize\s*:\s*['"]?|text-\[)(\d+(?:\.\d+)?)(px|rem)/g;
const SPACE_RE = /(?:(?:padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left)(?:-(?:top|right|bottom|left|inline|block)(?:-start|-end)?)?\s*:\s*|(?:padding|margin|gap)(?:Top|Right|Bottom|Left|Inline|Block)?\s*:\s*['"]?|\b(?:p|m|px|py|pt|pr|pb|pl|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|space-x|space-y|inset|top|left|right|bottom)-\[)(-?\d+(?:\.\d+)?)(px|rem)/g;
const RADIUS_RE = /(?:border-radius\s*:\s*|borderRadius\s*:\s*['"]?|rounded(?:-[a-z]{1,2})?-\[)(\d+(?:\.\d+)?)(px|rem)/g;
const DURATION_RE = /(?:(?:transition|animation)(?:-duration)?\s*:[^;{}\n]*?|duration-\[|(?:transition|animation)Duration\s*:\s*['"]?)\b(\d+(?:\.\d+)?)(ms|s)\b/g;

/* React Native styles hold plain numbers: `paddingTop: 18`, `height: compact ? 52 : 56`, `duration: 300`. */
const NATIVE_VALUE = String.raw`\s*:\s*([^,{}\n]+)`;
const nativeProp = (names: string) => new RegExp(String.raw`(?<![\w$.])(${names})${NATIVE_VALUE}`, 'g');
const EDGES = '(?:Top|Bottom|Left|Right|Start|End|Horizontal|Vertical|Block|BlockStart|BlockEnd|Inline|InlineStart|InlineEnd)?';
type NativeKind = 'spacing' | 'font-size' | 'line-height' | 'letter-spacing' | 'radius' | 'size' | 'duration';
/** What to look for, and the smallest number that counts: a hairline, an icon's box or a one-frame delay is not a style choice. */
const NATIVE_RULES: { kind: NativeKind; re: RegExp; min: number }[] = [
  { kind: 'spacing', re: nativeProp(`(?:padding|margin)${EDGES}|gap|rowGap|columnGap`), min: 2 },
  { kind: 'font-size', re: nativeProp('fontSize'), min: 1 },
  { kind: 'line-height', re: nativeProp('lineHeight'), min: 1 },
  { kind: 'letter-spacing', re: nativeProp('letterSpacing'), min: 0.01 },
  { kind: 'radius', re: nativeProp('border(?:(?:Top|Bottom)(?:Left|Right|Start|End)|(?:Start|End)(?:Start|End))?Radius'), min: 1 },
  { kind: 'size', re: nativeProp('(?:min|max)?(?:Height|Width)|height|width'), min: 24 },
  { kind: 'duration', re: nativeProp('duration|delay'), min: 10 },
  // Reanimated's builders: FadeIn.duration(300).delay(100)
  { kind: 'duration', re: /\.(duration|delay)\(([^,(){}\n]+)\)/g, min: 10 },
];
/** Numbers typed into a value, leaving out strings, comments, token keys (space[3]), factors (* 2) and percentages. */
const typedNumbers = (value: string) =>
  [...value.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '').replace(/\/\*.*?\*\/|\/\/.*$/g, '').replace(/\[[^\]]*\]/g, '').replace(/[*/]\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*\*/g, '')
    .matchAll(/(?<![\w.$])\d+(?:\.\d+)?(?![\w.%])/g)].map((m) => Number(m[0]));

function* nativeNumbers(line: string): Generator<{ kind: NativeKind; prop: string; n: number }> {
  if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) return;
  for (const { kind, re, min } of NATIVE_RULES) {
    for (const m of line.matchAll(re)) for (const n of typedNumbers(m[2]!)) if (n >= min) yield { kind, prop: m[1]!, n };
  }
}
/** Imports that mean a file styles or animates views. A plain .ts file without one is data or logic, where `height: 175` is no style. */
const NATIVE_IMPORT_RE = /from\s+['"]react-native(?:-reanimated|-unistyles)?['"]/;

const VAR_RE = /var\(\s*(--[a-z0-9-]+)/g;

/** Hardcoded values and unapproved token usage in a UI source file. */
export function checkCode(path: string, text: string, ctx: CodeContext): Violation[] {
  // `designhub-ignore-file: reason` in the first lines skips a file that styles something other than this product
  const head = /designhub-ignore-file(?::\s*(\S[^*]*?))?\s*(?:\*\/|-->)?\s*$/m.exec(text.split('\n').slice(0, 3).join('\n'));
  if (head) return head[1] ? [] : [{ path, line: 1, rule: 'ignore-reason', severity: 'error', msg: 'designhub-ignore-file needs a reason', fix: 'designhub-ignore-file: why this file is not product UI' }];
  if (path.endsWith('.ts') && !NATIVE_IMPORT_RE.test(text)) return [];
  const out: Violation[] = [];
  const knownPrefixes = new Set([...ctx.byVar.keys()].map((v) => v.split('-').slice(0, 3).join('-')));
  const lines = text.split('\n');
  const ignores = new Map<number, Ignore>();
  for (const ig of findIgnores(text)) {
    if (!ig.reason) {
      out.push({ path, line: ig.line, rule: 'ignore-reason', severity: 'error', msg: 'designhub-ignore needs a reason', fix: 'designhub-ignore[rule]: why a raw value is needed here' });
      continue;
    }
    ignores.set(ig.nextLine ? ig.line + 1 : ig.line, ig);
  }
  lines.forEach((line, i) => {
    const at = { path, line: i + 1 };
    const ig = ignores.get(i + 1);
    const push = (rule: string, msg: string, fix?: string, severity: Violation['severity'] = 'error') => {
      if (ig && (!ig.rules || ig.rules.includes(rule))) return;
      out.push({ ...at, rule, severity, msg, ...(fix ? { fix } : {}) });
    };
    // custom property definitions are the token build's job, not app code
    if (/^\s*--[a-z0-9-]+\s*:/.test(line)) return;

    for (const m of line.matchAll(COLOR_RE)) {
      const raw = m[1]!;
      if (!parseCssColor(raw)) continue;
      push('hardcoded-color', raw, suggestColor(ctx, raw));
    }
    for (const m of line.matchAll(FONT_SIZE_RE)) {
      const px = Number(m[1]) * (m[2] === 'rem' ? 16 : 1);
      const n = nearest(ctx.fontSize, (s) => Math.abs(s.px - px));
      push('hardcoded-font-size', `${m[1]}${m[2]}`, n ? `use the ${n.name} type token` : undefined);
    }
    for (const m of line.matchAll(SPACE_RE)) {
      const v = Number(m[1]);
      if (v === 0 || (v === 1 && m[2] === 'px')) continue;
      push('hardcoded-spacing', `${m[1]}${m[2]}`, suggestScale(ctx, ctx.space, Math.abs(v) * (m[2] === 'rem' ? 16 : 1)));
    }
    for (const m of line.matchAll(RADIUS_RE)) {
      if (Number(m[1]) === 0) continue;
      push('hardcoded-radius', `${m[1]}${m[2]}`, suggestScale(ctx, ctx.radius, Number(m[1]) * (m[2] === 'rem' ? 16 : 1)));
    }
    for (const m of line.matchAll(DURATION_RE)) {
      const ms = Number(m[1]) * (m[2] === 's' ? 1000 : 1);
      if (ms === 0) continue;
      push('hardcoded-duration', `${m[1]}${m[2]}`, suggestDuration(ctx, ms));
    }
    if (ctx.reactNative) for (const { kind, prop, n } of nativeNumbers(line)) {
      if (kind === 'size' && !ctx.size.length) continue; // a system without a size scale leaves sizes to the layout
      const text = nearest(ctx.fontSize, (s) => Math.abs(s.px - n));
      const fix = kind === 'spacing' ? suggestScale(ctx, ctx.space, n)
        : kind === 'radius' ? suggestScale(ctx, ctx.radius, n)
        : kind === 'size' ? suggestScale(ctx, ctx.size, n)
        : kind === 'duration' ? suggestDuration(ctx, n)
        : kind === 'font-size' ? text && `...${ctx.ref(text.name)}`
        : 'it comes with the text style';
      push(`hardcoded-${kind}`, `${prop}: ${n}`, fix);
    }
    for (const m of line.matchAll(VAR_RE)) {
      const v = m[1]!;
      const t = ctx.byVar.get(v.replace(/-letter-spacing$/, ''));
      if (!t) {
        if (knownPrefixes.has(v.split('-').slice(0, 3).join('-'))) push('unknown-token', v, 'check design_tokens for the right name');
        continue;
      }
      if (t.status === 'deprecated') {
        const rep = t.override?.replacedBy;
        push('token-deprecated', t.name, rep ? `use var(${cssVar(rep)})` : 'ask for a replacement');
      } else if (t.status === 'draft') push('token-unapproved', `${t.name} is draft`, 'propose it for review or use an approved token');
      else if (t.status === 'in_review') push('token-unapproved', `${t.name} is in review`, 'ok behind a prototype flag only', 'warn');
    }
  });
  return out;
}

/** Component status check for code: imports of components whose contract is not approved. */
export function checkComponentUsage(path: string, text: string, design: Design): Violation[] {
  const out: Violation[] = [];
  for (const c of design.contracts) {
    const impl = c.data?.impl;
    const status = c.data?.$extensions.designhub.status;
    if (!impl || !status || status === 'approved' || path === impl) continue;
    const stem = impl.replace(/\.[jt]sx?$/, '').split('/').pop()!;
    const re = new RegExp(`from\\s+['"][^'"]*\\/${stem}(?:\\.[jt]sx?)?['"]`);
    text.split('\n').forEach((line, i) => {
      if (!re.test(line)) return;
      const replacedBy = c.data!.$extensions.designhub.replacedBy;
      out.push({
        path, line: i + 1, rule: status === 'deprecated' ? 'component-deprecated' : 'component-unapproved',
        severity: status === 'in_review' ? 'warn' : 'error',
        msg: `${c.name} is ${status}`,
        ...(replacedBy ? { fix: `use ${replacedBy}` } : {}),
      });
    });
  }
  return out;
}

export { cssColor };

export interface Extracted { colors: [string, number][]; fontSizes: [string, number][]; spacing: [string, number][]; radius: [string, number][]; durations: [string, number][] }

/** Count hardcoded values in existing code, as raw material for bootstrapping tokens. */
export function extractValues(texts: string[], top = 24): Extracted {
  const bins = { colors: new Map<string, number>(), fontSizes: new Map<string, number>(), spacing: new Map<string, number>(), radius: new Map<string, number>(), durations: new Map<string, number>() };
  const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const text of texts) {
    for (const m of text.matchAll(COLOR_RE)) {
      const c = parseCssColor(m[1]!);
      if (c) inc(bins.colors, formatHex(c) ?? m[1]!);
    }
    for (const m of text.matchAll(FONT_SIZE_RE)) inc(bins.fontSizes, `${m[1]}${m[2]}`);
    for (const m of text.matchAll(SPACE_RE)) if (Number(m[1]) !== 0) inc(bins.spacing, `${Math.abs(Number(m[1]))}${m[2]}`);
    for (const m of text.matchAll(RADIUS_RE)) inc(bins.radius, `${m[1]}${m[2]}`);
    for (const m of text.matchAll(DURATION_RE)) inc(bins.durations, `${m[1]}${m[2]}`);
    if (!NATIVE_IMPORT_RE.test(text)) continue;
    const bin = { spacing: bins.spacing, 'font-size': bins.fontSizes, radius: bins.radius, duration: bins.durations };
    for (const line of text.split('\n')) for (const { kind, n } of nativeNumbers(line)) if (kind in bin) inc(bin[kind as keyof typeof bin], String(n));
  }
  const sorted = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top);
  return { colors: sorted(bins.colors), fontSizes: sorted(bins.fontSizes), spacing: sorted(bins.spacing), radius: sorted(bins.radius), durations: sorted(bins.durations) };
}
