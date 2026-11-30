import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { checkCode, checkComponentUsage, codeContext, UI_FILE_RE } from './code-check.js';
import { generateAll } from './generate.js';
import { type Design, loadDesign } from './load.js';
import { buildManifest, manifestJson } from './manifest.js';
import type { Manifest } from './schema.js';
import { validateDesign } from './validate.js';
import type { Violation } from './violation.js';

/** Regenerate design/manifest.json and design/generated/*. Returns what changed. */
export function buildDesign(root: string): { manifest: Manifest; changed: string[] } {
  const design = loadDesign(root);
  const manifest = buildManifest(design);
  const files: Record<string, string> = { 'design/manifest.json': `${manifestJson(manifest)}\n`, ...generateAll(design) };
  const changed: string[] = [];
  for (const [p, content] of Object.entries(files)) {
    const abs = join(root, p);
    if (existsSync(abs) && readFileSync(abs, 'utf8') === content) continue;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
    changed.push(p);
  }
  return { manifest, changed };
}

export function generatedDrift(design: Design): Violation[] {
  const out: Violation[] = [];
  for (const [p, content] of Object.entries(generateAll(design))) {
    const abs = join(design.root, p);
    const cur = existsSync(abs) ? readFileSync(abs, 'utf8') : undefined;
    if (cur !== content) out.push({ path: p, rule: 'generated-drift', severity: 'error', msg: cur === undefined ? 'missing' : 'out of date', fix: 'run designhub-format build' });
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
 * as part of the whole system and filtered; UI files get code rules.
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
  const codePaths = rels.filter((p) => !p.startsWith('design/') && UI_FILE_RE.test(p));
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
