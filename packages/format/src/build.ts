import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { checkCode, checkComponentUsage, codeContext, isUiFile } from './code-check.js';
import { buildOutputs, generateAll } from './generate.js';
import type { Design } from './load.js';
import { loadDesign } from './fs.js';
import { isReactNative } from './react-native.js';
import type { Manifest } from './schema.js';
import { validateDesign } from './validate.js';
import { type MigrateEdit, type Migration, migrateText, migrations } from './migrate.js';
import type { Violation } from './violation.js';

/** Regenerate design/manifest.json and design/generated/*. Returns what changed. */
export function buildDesign(root: string): { manifest: Manifest; changed: string[] } {
  const changed = new Set<string>();
  // Generated files read the manifest (DESIGN.md takes its name), so a pass that rewrites manifest.json
  // runs once more on the new manifest. Otherwise the first build leaves DESIGN.md out of date.
  for (let pass = 0; ; pass++) {
    const { manifest, files } = buildOutputs(loadDesign(root));
    let manifestChanged = false;
    for (const [p, content] of Object.entries(files)) {
      const abs = join(root, p);
      if (existsSync(abs) && readFileSync(abs, 'utf8') === content) continue;
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content);
      changed.add(p);
      if (p === 'design/manifest.json') manifestChanged = true;
    }
    if (!manifestChanged || pass === 1) return { manifest, changed: [...changed] };
  }
}

export function generatedDrift(design: Design): Violation[] {
  const out: Violation[] = [];
  // a rebuild from files that do not parse would drop their tokens, so ask for the fix first
  if (design.problems.some((p) => p.rule === 'json')) return out;
  for (const [p, content] of Object.entries(generateAll(design))) {
    const abs = join(design.root, p);
    const cur = existsSync(abs) ? readFileSync(abs, 'utf8') : undefined;
    if (cur !== content) out.push({ path: p, rule: 'generated-drift', severity: 'error', msg: cur === undefined ? 'missing' : 'out of date', fix: 'run designhub build' });
  }
  return out;
}

const toRel = (root: string, p: string) => {
  const r = p.startsWith('/') ? relative(root, p) : p;
  return r.split(sep).join('/');
};

/**
 * One entry point for MCP, hooks and CI.
 * No paths: validate all of design/ (+ generated drift). With paths: design/ paths are validated
 * as part of the whole system and filtered; UI files, and the ones in any folder named, get code rules.
 */
export function checkPaths(root: string, paths?: string[], opts: { drift?: boolean } = {}): Violation[] {
  const design = loadDesign(root);
  if (!paths?.length) {
    return [...validateDesign(design, { drift: opts.drift ?? true }), ...(opts.drift === false ? [] : generatedDrift(design))];
  }
  const rels = paths.map((p) => toRel(root, p));
  const out: Violation[] = [];
  const designPaths = rels.filter((p) => p.startsWith('design/') && !p.startsWith('design/generated/'));
  if (designPaths.length) {
    const all = validateDesign(design, { drift: false });
    out.push(...all.filter((v) => designPaths.some((p) => v.path === p || v.path.startsWith(`${p.replace(/\/$/, '')}/`))));
  }
  const native = isReactNative(design);
  const isDir = (p: string) => !!statSync(join(root, p), { throwIfNoEntry: false })?.isDirectory();
  const codePaths = rels.filter((p) => !/^design(?:\/|$)/.test(p)).flatMap((p) => (isDir(p) ? listUiFiles(root, native, p.replace(/^\.?\/*|\/+$/g, '')) : isUiFile(p, native) ? [p] : []));
  if (codePaths.length) {
    const ctx = codeContext(design);
    for (const p of codePaths) {
      const abs = join(root, p);
      if (!existsSync(abs)) {
        out.push({ path: p, rule: 'missing', severity: 'error', msg: 'file not found' });
        continue;
      }
      const text = readFileSync(abs, 'utf8');
      out.push(...checkCode(p, text, ctx), ...checkComponentUsage(p, text, design));
    }
  }
  return out;
}

const SKIP_DIR = /^(?:node_modules|\.git|dist|build|out|coverage|design|\.next|\.svelte-kit)$/;
/** UI source files under root (or one folder in it), repo-relative, skipping dependencies, build output and design/. */
export function listUiFiles(root: string, reactNative = false, dir = ''): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string) => {
    for (const f of readdirSync(abs, { withFileTypes: true })) {
      if (f.isDirectory()) { if (!SKIP_DIR.test(f.name)) walk(join(abs, f.name), rel ? `${rel}/${f.name}` : f.name); }
      else if (isUiFile(f.name, reactNative)) out.push(rel ? `${rel}/${f.name}` : f.name);
    }
  };
  walk(join(root, dir), dir);
  return out.sort();
}

/**
 * Rewrite UI code that uses deprecated tokens or components to their replacements. Dry run unless `write`.
 * No paths: every UI file under root.
 */
export function migrateCode(root: string, paths?: string[], write = false): { edits: MigrateEdit[]; files: string[]; migrations: Migration[] } {
  const ms = migrations(loadDesign(root));
  const rels = (paths?.length ? paths.map((p) => toRel(root, p)) : listUiFiles(root)).filter((p) => !p.startsWith('design/') && isUiFile(p));
  const edits: MigrateEdit[] = [];
  const files: string[] = [];
  if (!ms.length) return { edits, files, migrations: ms };
  for (const p of rels) {
    const abs = join(root, p);
    if (!existsSync(abs)) continue;
    const before = readFileSync(abs, 'utf8');
    const r = migrateText(p, before, ms);
    if (!r.edits.length) continue;
    edits.push(...r.edits);
    files.push(p);
    if (write) writeFileSync(abs, r.text);
  }
  return { edits, files, migrations: ms };
}
