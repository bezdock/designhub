import { brandViolations } from './brand.js';
import { contrast, flatten, hexOf, THRESHOLDS } from './color.js';
import { items, type Design } from './load.js';
import { buildManifest, GENERATOR_VERSION, manifestJson } from './manifest.js';
import { facesOf, isReactNative, textFace } from './react-native.js';
import { type ColorValue, type Contract, FontFaces, MANIFEST_MAX_BYTES, Manifest, type Pair, TOKEN_TYPES, type TokenType } from './schema.js';
import { checkSvg } from './svg.js';
import { aliasesIn, AliasError, aliasTarget, containsAlias, flattenFile, isAlias, resolveToken, type Token, type TokenSet, tokenSet } from './tokens.js';
import { utf8Bytes, type Violation } from './violation.js';

export const BRAND_MAX_LINES = 60;
const GENERIC_FONTS = ['inter', 'roboto', 'arial', 'helvetica', 'helvetica neue', 'system-ui', 'open sans', 'sans-serif'];
const INTERACTIVE_ROLES = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'option', 'textbox', 'combobox', 'slider', 'searchbox', 'spinbutton']);

/** Contract token-key properties whose values must be a given token type. */
export const PROP_TYPES: Record<string, TokenType> = {
  bg: 'color', fg: 'color', color: 'color', border: 'color', outline: 'color', 'icon-color': 'color', fill: 'color', stroke: 'color',
  radius: 'dimension', padding: 'dimension', 'padding-x': 'dimension', 'padding-y': 'dimension', gap: 'dimension', height: 'dimension',
  width: 'dimension', size: 'dimension', 'border-width': 'dimension', 'icon-size': 'dimension',
  type: 'typography', shadow: 'shadow', duration: 'duration', easing: 'cubicBezier',
};

export interface ContractKey { variant?: string; part: string; prop: string; state?: string }

/** `[variant.]part.prop[@state]` */
export function parseContractKey(key: string): ContractKey | undefined {
  const m = /^(?:([a-z0-9-]+)\.)?([a-z0-9-]+)\.([a-z0-9-]+)(?:@([a-z0-9-]+))?$/.exec(key);
  if (!m) return undefined;
  return { ...(m[1] ? { variant: m[1] } : {}), part: m[2]!, prop: m[3]!, ...(m[4] ? { state: m[4] } : {}) };
}

export interface ValidateOptions {
  /** compare manifest.json against a fresh build (default true) */
  drift?: boolean;
}

export function validateDesign(design: Design, opts: ValidateOptions = {}): Violation[] {
  const out: Violation[] = [...design.problems];
  const push = (v: Violation) => out.push(v);
  const exists = design.exists;

  // With a token file that is not JSON, every reference to its tokens looks broken in every other file.
  // Report the file and leave the reference checks until it parses.
  const unreadable = design.problems.some((p) => p.rule === 'json' && /\/tokens\//.test(p.path));

  /* tokens: shape, types */
  const all: Token[] = [];
  /** tokens reported for their own value: whatever uses them is not reported again */
  const invalid = new Set<string>();
  const id = (t: Token) => `${t.file}#${t.name}`;
  for (const f of design.tokenFiles) {
    for (const t of flattenFile(f, out)) {
      all.push(t);
      if (isAlias(t.value)) continue;
      if (!t.type) {
        push({ path: t.file, rule: 'token-type', severity: 'error', msg: `${t.name} has no $type (set it on the token or a parent group)` });
        continue;
      }
      const r = TOKEN_TYPES[t.type].safeParse(t.value);
      if (!r.success) {
        invalid.add(id(t));
        push({ path: t.file, rule: 'token-value', severity: 'error', msg: `${t.name}: ${r.error.issues[0]?.message ?? 'invalid'} for $type ${t.type}` });
      } else if (t.type === 'color' && (t.value as ColorValue).colorSpace !== 'oklch') {
        push({ path: t.file, rule: 'token-oklch', severity: 'warn', msg: `${t.name} uses ${(t.value as ColorValue).colorSpace}`, fix: 'store colors in oklch' });
      }
      const faces = facesOf(t);
      if (faces !== undefined) {
        const f = FontFaces.safeParse(faces);
        if (!f.success) { invalid.add(id(t)); push({ path: t.file, rule: 'font-face', severity: 'error', msg: `${t.name}: faces ${f.error.issues[0]?.message ?? 'invalid'}`, fix: 'faces: {"400": "Inter_400Regular", "600": "Inter_600SemiBold"}' }); }
      }
      if (t.override?.status === 'approved' && t.override.by === 'agent') {
        push({ path: t.file, rule: 'status-agent-approved', severity: 'error', msg: `${t.name} approved by agent`, fix: 'only a human can approve' });
      }
    }
  }

  /* themes: resolution, parity, contrast */
  const themes = design.themes.length ? design.themes : [undefined];
  const themeNames = new Map<string, Set<string>>();
  const sets = new Map<string | undefined, ReturnType<typeof tokenSet>>();
  // A broken alias is one mistake, however many tokens and themes lead to it: report it on the token that holds it.
  const broken = new Map<string, { path: string; msg: string; themes: string[] }>();
  for (const theme of themes) {
    const set = tokenSet(design, theme, theme === themes[0] ? out : []);
    sets.set(theme, set);
    if (theme) themeNames.set(theme, new Set(all.filter((t) => t.theme === theme).map((t) => t.name)));
    for (const t of set.values()) {
      if (theme !== themes[0] && !t.theme && !containsAlias(t.value)) continue;
      try {
        const r = resolveToken(set, t.name);
        const next = isAlias(t.value) ? set.get(aliasTarget(t.value)) : undefined;
        // when the next token in the chain claims the same type, the mismatch is further along and reported there
        if (t.type && r.type && t.type !== r.type && next?.type !== t.type) {
          push({ path: t.file, rule: 'token-alias-type', severity: 'error', msg: `${t.name} is ${t.type} but resolves to ${r.type}` });
        }
      } catch (e) {
        if (unreadable || (e as AliasError).source !== t.name) continue;
        const msg = `${t.name}: ${(e as Error).message}`;
        const seen = broken.get(`${t.file}|${msg}`);
        if (seen) seen.themes.push(theme!);
        else broken.set(`${t.file}|${msg}`, { path: t.file, msg, themes: theme ? [theme] : [] });
      }
    }
  }
  for (const b of broken.values()) {
    const some = b.themes.length && b.themes.length < themes.length;
    push({ path: b.path, rule: 'token-alias', severity: 'error', msg: `${b.msg}${some ? ` [${b.themes.join(', ')}]` : ''}` });
  }
  const [firstTheme, ...rest] = [...themeNames.keys()];
  for (const th of unreadable ? [] : rest) {
    const a = themeNames.get(firstTheme!)!;
    const b = themeNames.get(th)!;
    for (const n of a) if (!b.has(n)) push({ path: `design/tokens/themes/${th}.tokens.json`, rule: 'theme-parity', severity: 'error', msg: `missing ${n} (defined in ${firstTheme})` });
    for (const n of b) if (!a.has(n)) push({ path: `design/tokens/themes/${firstTheme}.tokens.json`, rule: 'theme-parity', severity: 'error', msg: `missing ${n} (defined in ${th})` });
  }

  for (const f of design.tokenFiles) {
    for (const pair of f.meta?.pairs ?? []) {
      for (const [theme, set] of sets) {
        const where = (fg: string, bg: string) => `${fg} on ${bg}${theme ? ` [${theme}]` : ''}`;
        const { fg, bg, over } = pairParts(pair);
        if ([fg, bg, over].some((n) => n && uses(set, n, (t) => invalid.has(id(t))))) continue;
        try {
          const r = pairContrast(set, pair);
          if (!r) continue;
          if (!r.ok) {
            push({
              path: f.path, rule: 'contrast', severity: 'error',
              msg: `${where(r.fg, r.bg)}: Lc ${r.lc} (min ${r.min.lc}), WCAG ${r.wcag} (min ${r.min.wcag})`,
              fix: 'adjust lightness of the foreground or surface',
            });
          }
        } catch (e) {
          // a broken alias inside one of the tokens is reported on that token
          if (unreadable || (e instanceof AliasError && e.source)) continue;
          push({ path: f.path, rule: 'contrast', severity: 'error', msg: `pair ${fg}/${bg}: ${(e as Error).message}` });
        }
      }
    }
  }

  const families = [...(sets.get(themes[0])?.values() ?? [])].filter((t) => t.type === 'fontFamily' && !isAlias(t.value));
  if (families.length) {
    const primaries = families.map((t) => String(Array.isArray(t.value) ? t.value[0] : t.value).toLowerCase());
    if (primaries.every((p) => GENERIC_FONTS.includes(p))) {
      push({ path: families[0]!.file, rule: 'generic-font', severity: 'warn', msg: `only generic families (${[...new Set(primaries)].join(', ')})`, fix: 'pick a typeface that fits brand.md, or get explicit human approval' });
    }
  }

  const text = sets.get(themes[0])!;
  for (const t of text.values()) {
    if (t.type !== 'typography' || uses(text, t.name, (x) => invalid.has(id(x)))) continue;
    try {
      const f = textFace(text, t.name);
      if (f && !f.faces[f.weight]) push({ path: t.file, rule: 'font-face', severity: 'error', msg: `${t.name} uses weight ${f.weight}, and ${f.family} has no font for it (${Object.keys(f.faces).join(', ')})`, fix: `add "${f.weight}" to the faces of ${f.family}, or use a weight it has` });
    } catch { /* broken alias, reported above */ }
  }

  const sizes = [...new Set([...(sets.get(themes[0])?.values() ?? [])].flatMap((t) => {
    try {
      const r = resolveToken(sets.get(themes[0])!, t.name);
      const fs = r.type === 'typography' ? (r.value as { fontSize: { value: number; unit: string } }).fontSize : undefined;
      return fs ? [fs.unit === 'rem' ? fs.value * 16 : fs.value] : [];
    } catch { return []; }
  }))].sort((a, b) => a - b);
  if (sizes.length >= 4) {
    const ratios = sizes.slice(1).map((s, i) => s / sizes[i]!);
    // a scale may skip steps (display sizes often do): compare each gap as a whole number of base steps
    const base = [...ratios].sort((x, y) => x - y)[Math.floor(ratios.length / 2)]!;
    const steps = ratios.map((r) => r ** (1 / Math.max(1, Math.round(Math.log(r) / Math.log(base)))));
    // App and web scales widen as they grow (a pixel or two between small sizes, a third between headings), which is
    // fine. A step that is much tighter than the one before it is a size squeezed into the scale.
    const squeeze = Math.max(...steps.slice(1).map((s, i) => steps[i]! - s));
    if (squeeze > 0.2) {
      const typeFile = design.tokenFiles.find((f) => f.group === 'type')?.path ?? design.tokenFiles[0]!.path;
      push({ path: typeFile, rule: 'type-scale', severity: 'warn', msg: `font sizes ${sizes.join('/')} use inconsistent steps (ratios ${ratios.map((r) => r.toFixed(2)).join(', ')})`, fix: 'derive sizes from one ratio' });
    }
  }

  /* components */
  const base = sets.get(themes[0]) ?? new Map<string, Token>();
  for (const c of design.contracts) {
    if (!c.data) continue;
    const vs = validateContract(c.path, c.name, c.data, base, c.inherited ? () => true : exists);
    out.push(...(unreadable ? vs.filter((v) => v.rule !== 'contract-token') : vs));
  }

  /* flows */
  for (const f of design.flows) {
    if (!f.data) continue;
    if (f.data.name !== f.name) push({ path: f.path, rule: 'name', severity: 'error', msg: `name "${f.data.name}" must match file name "${f.name}"` });
    const ids = new Set<string>();
    for (const n of f.data.nodes) {
      if (ids.has(n.id)) push({ path: f.path, rule: 'flow-node', severity: 'error', msg: `duplicate node id ${n.id}` });
      ids.add(n.id);
      if (n.screen && !exists(n.screen)) push({ path: f.path, rule: 'flow-screen', severity: 'warn', msg: `${n.id}: screen ${n.screen} not found` });
    }
    for (const e of f.data.edges) {
      for (const end of [e.from, e.to]) if (!ids.has(end)) push({ path: f.path, rule: 'flow-edge', severity: 'error', msg: `edge references unknown node ${end}` });
    }
  }

  /* icons */
  for (const i of design.icons) {
    out.push(...checkSvg(i.path, i.svg));
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(i.name)) push({ path: i.path, rule: 'name', severity: 'error', msg: 'icon file names must be kebab-case' });
  }

  /* brand */
  if (design.brand !== undefined) {
    const lines = design.brand.trimEnd().split('\n').length;
    if (lines > BRAND_MAX_LINES) push({ path: 'design/brand.md', rule: 'brand-length', severity: 'error', msg: `${lines} lines > ${BRAND_MAX_LINES}` });
  }

  out.push(...brandViolations(design));

  /* status metadata */
  for (const it of items(design)) {
    const m = it.meta;
    if (m.status === 'approved' && m.by === 'agent') push({ path: it.path, rule: 'status-agent-approved', severity: 'error', msg: 'approved by agent', fix: 'only a human can approve' });
    if (m.status === 'deprecated' && !m.replacedBy) push({ path: it.path, rule: 'status-deprecated', severity: 'warn', msg: 'deprecated without replacedBy' });
    if (m.note && !design.reviews.has(m.note)) push({ path: it.path, rule: 'status-note', severity: 'error', msg: `note ${m.note} not found` });
  }

  /* manifest */
  if (!design.manifestRaw) {
    push({ path: 'design/manifest.json', rule: 'manifest', severity: 'error', msg: 'missing', fix: 'run designhub build' });
  } else {
    const r = Manifest.safeParse(design.manifestRaw);
    if (!r.success) push({ path: 'design/manifest.json', rule: 'manifest', severity: 'error', msg: r.error.issues[0]?.message ?? 'invalid' });
    const gen = (design.manifestRaw as { gen?: unknown }).gen;
    if (gen !== GENERATOR_VERSION) {
      push({
        path: 'design/manifest.json', rule: 'generator-version', severity: 'error',
        msg: `written by DesignHub generator ${gen === undefined ? '0 (before versioning)' : `v${String(gen)}`}, this DesignHub is v${GENERATOR_VERSION}`,
        fix: 'use the same DesignHub release for the plugin, check action and review app, then rebuild (designhub build)',
      });
    }
    if (!isReactNative(design) && /\b(?:react-native|expo)\b/i.test(String(design.manifestRaw.stack))) {
      push({ path: 'design/manifest.json', rule: 'manifest-target', severity: 'warn', msg: `stack is ${String(design.manifestRaw.stack)}, but tokens.ts and the code check are set up for CSS`, fix: 'propose the manifest with "target": "react-native"' });
    }
    const bytes = utf8Bytes(JSON.stringify(design.manifestRaw));
    if (bytes > MANIFEST_MAX_BYTES) push({ path: 'design/manifest.json', rule: 'manifest-size', severity: 'error', msg: `${bytes} B > ${MANIFEST_MAX_BYTES} B` });
    // a file that does not parse changes the counts too, and it is already reported
    if (opts.drift !== false && !design.problems.some((p) => p.rule === 'json')) {
      if (r.success && manifestJson(buildManifest(design)) !== manifestJson(r.data)) {
        push({ path: 'design/manifest.json', rule: 'manifest-drift', severity: 'error', msg: 'out of date', fix: 'run designhub build' });
      }
    }
  }
  return dedupe(out);
}

/** Does a token, or anything it refers to, match? */
function uses(set: TokenSet, name: string, match: (t: Token) => boolean, seen = new Set<string>()): boolean {
  const t = set.get(name);
  if (!t || seen.has(name)) return false;
  seen.add(name);
  return match(t) || aliasesIn(t.value).some((n) => uses(set, n, match, seen));
}

export function validateContract(path: string, fileName: string, c: Contract, set: Map<string, Token>, exists: (p: string) => boolean): Violation[] {
  const out: Violation[] = [];
  const push = (rule: string, msg: string, fix?: string, severity: Violation['severity'] = 'error') =>
    out.push({ path, rule, severity, msg, ...(fix ? { fix } : {}) });
  if (c.name !== fileName) push('name', `name "${c.name}" must match file name "${fileName}"`);
  const parts = new Set(c.anatomy.map((a) => a.replace(/\?$/, '')));
  const variants = new Set(Object.values(c.props ?? {}).flatMap((v) => (Array.isArray(v) ? v : [])));
  const states = new Set(c.states);
  for (const [key, ref] of Object.entries(c.tokens)) {
    const k = parseContractKey(key);
    if (!k) { push('contract-key', `"${key}" must be [variant.]part.prop[@state]`); continue; }
    if (!parts.has(k.part)) push('contract-key', `"${key}": part "${k.part}" not in anatomy`);
    if (k.variant && !variants.has(k.variant)) push('contract-key', `"${key}": "${k.variant}" is not a prop value`);
    if (k.state && !states.has(k.state)) push('contract-key', `"${key}": state "${k.state}" not in states`);
    out.push(...checkRef(path, key, ref, set, PROP_TYPES[k.prop]));
  }
  if (c.a11y?.focusRing) out.push(...checkRef(path, 'a11y.focusRing', c.a11y.focusRing, set, 'color'));
  const interactive = (c.a11y?.role && INTERACTIVE_ROLES.has(c.a11y.role)) || states.has('hover');
  if (interactive) {
    for (const s of ['focus-visible', 'disabled']) if (!states.has(s)) push('contract-states', `interactive component must define "${s}"`);
    if (!c.a11y?.focusRing && !Object.keys(c.tokens).some((k) => k.endsWith('@focus-visible'))) push('contract-focus', 'no focus ring token', 'set a11y.focusRing', 'warn');
  }
  if (c.async && !states.has('loading')) push('contract-states', 'async component must define "loading"');
  if (c.impl && !exists(c.impl)) push('contract-impl', `impl ${c.impl} not found`, undefined, 'warn');
  return out;
}

function checkRef(path: string, key: string, ref: string, set: Map<string, Token>, want?: TokenType): Violation[] {
  const name = aliasTarget(ref);
  const t = set.get(name);
  if (!t) return [{ path, rule: 'contract-token', severity: 'error', msg: `${key}: unknown token ${ref}` }];
  const out: Violation[] = [];
  if (t.tier === 'primitive' && !containsAlias(t.value)) {
    out.push({ path, rule: 'contract-semantic', severity: 'error', msg: `${key}: ${ref} is a primitive`, fix: 'reference a semantic token (alias) instead' });
  }
  if (t.status === 'deprecated') out.push({ path, rule: 'contract-token', severity: 'error', msg: `${key}: ${ref} is deprecated` });
  if (want) {
    try {
      const r = resolveToken(set, name);
      if (r.type && r.type !== want) out.push({ path, rule: 'contract-type', severity: 'error', msg: `${key}: expects ${want}, ${ref} is ${r.type}` });
    } catch { /* reported by token validation */ }
  }
  return out;
}

function dedupe(vs: Violation[]): Violation[] {
  const seen = new Set<string>();
  return vs.filter((v) => {
    const k = `${v.path}|${v.line}|${v.rule}|${v.msg}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export const CONTRAST_MARGIN = 5;

/** A pair in object form, whichever way it was written. */
export function pairParts(p: Pair): { fg: string; bg: string; size: 'body' | 'large' | 'ui'; over?: string; exempt?: string } {
  return Array.isArray(p) ? { fg: p[0], bg: p[1], size: p[2] ?? 'body' } : { ...p, size: p.size ?? 'body' };
}

export interface PairContrast { fg: string; bg: string; size: 'body' | 'large' | 'ui'; fgHex: string; bgHex: string; lc: number; wcag: number; min: { lc: number; wcag: number }; ok: boolean }

/**
 * Contrast of a declared pair in one theme, with translucent colors composited first (fg over bg, bg over `over`).
 * Undefined for an exempt pair. Throws when the pair cannot be resolved.
 */
export function pairContrast(set: TokenSet, pair: Pair): PairContrast | undefined {
  const p = pairParts(pair);
  if (p.exempt) return undefined;
  const a = resolveToken(set, p.fg);
  const b = resolveToken(set, p.bg);
  if (a.type !== 'color' || b.type !== 'color') throw new Error('pair tokens must be colors');
  const bv = b.value as ColorValue;
  let bgHex = hexOf(bv);
  if ((bv.alpha ?? 1) < 1) {
    if (!p.over) throw new Error(`${p.bg} is translucent; name the opaque surface under it with "over"`);
    const u = resolveToken(set, p.over);
    if (u.type !== 'color' || ((u.value as ColorValue).alpha ?? 1) < 1) throw new Error(`${p.over} must be an opaque color`);
    bgHex = flatten(bv, hexOf(u.value as ColorValue));
  }
  const fgHex = flatten(a.value as ColorValue, bgHex);
  const c = contrast(fgHex, bgHex);
  const min = THRESHOLDS[p.size];
  return { fg: p.fg, bg: p.bg, size: p.size, fgHex, bgHex, ...c, min, ok: c.lc >= min.lc && c.wcag >= min.wcag };
}

/** Pairs that pass but sit within CONTRAST_MARGIN Lc of the minimum: worth a reviewer's look, not a failure. */
export function contrastMargins(design: Design): Violation[] {
  const out: Violation[] = [];
  const themes = design.themes.length ? design.themes : [undefined];
  for (const theme of themes) {
    const set = tokenSet(design, theme);
    for (const f of design.tokenFiles) {
      for (const pair of f.meta?.pairs ?? []) {
        let r: PairContrast | undefined;
        try { r = pairContrast(set, pair); } catch { continue; }
        if (r?.ok && r.lc < r.min.lc + CONTRAST_MARGIN) {
          out.push({ path: f.path, rule: 'contrast-margin', severity: 'warn', msg: `${r.fg} on ${r.bg}${theme ? ` [${theme}]` : ''}: Lc ${r.lc}, within ${CONTRAST_MARGIN} of the ${r.min.lc} minimum` });
        }
      }
    }
  }
  return out;
}
