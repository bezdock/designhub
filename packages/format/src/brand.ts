// A shared brand: one repo holds the brand's design/, and each product repo inherits it.
// `designhub brand pull` copies the brand's approved files into design/brand/ and pins the commit in
// design/brand.lock.json. Local files override the brand's: a token or component of the same name wins.
// No server: the brand is a repo, and inheriting it is a reviewed commit like any other design change.
import { BRAND_DIR, BRAND_LOCK, type BrandLock, type Design } from './load.js';
import { hashString } from './manifest.js';
import type { Violation } from './violation.js';

/** Content hash of design/brand/, recorded in the lock so hand edits to the copy are caught. */
export function brandHash(files: Record<string, string>): string {
  const parts = Object.keys(files).filter((p) => p.startsWith(BRAND_DIR)).sort().map((p) => `${p}\0${files[p]}`);
  return hashString(parts.join('\0'), 16);
}

type Json = Record<string, unknown>;
const statusOf = (j: unknown) => ((j as { $extensions?: { designhub?: { status?: string } } } | undefined)?.$extensions?.designhub?.status);

/** Drop tokens that carry their own non-approved status; returns undefined when nothing approved is left. */
function approvedTokens(node: Json): Json | undefined {
  if ('$value' in node) {
    const st = statusOf(node);
    return st && st !== 'approved' ? undefined : node;
  }
  const out: Json = {};
  let kept = false;
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith('$')) { out[k] = v; continue; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const c = approvedTokens(v as Json);
    if (c) { out[k] = c; kept = true; }
  }
  return kept ? out : undefined;
}

/**
 * The files a product inherits from a brand repo's design/ folder, keyed by their path under design/brand/.
 * Only what the brand's reviewers approved: approved token files (minus tokens still in review),
 * approved components and icons, brand.md and SVG assets. `files` maps paths relative to the brand's design/.
 */
export function brandFiles(files: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rel, src] of Object.entries(files)) {
    const dest = `${BRAND_DIR}${rel}`;
    if (rel === 'brand.md' || /^assets\/[^/]+\.svg$/.test(rel)) out[dest] = src;
    else if (/^tokens\/(themes\/)?[^/]+\.tokens\.json$/.test(rel)) {
      try {
        const j = JSON.parse(src) as Json;
        if (statusOf(j) !== 'approved') continue;
        const kept = approvedTokens(j);
        if (kept) out[dest] = `${JSON.stringify(kept, null, 2)}\n`;
      } catch { /* the brand repo's own check reports bad JSON */ }
    } else if (/^components\/[^/]+\.contract\.json$/.test(rel)) {
      try { if (statusOf(JSON.parse(src)) === 'approved') out[dest] = src; } catch { /* as above */ }
    } else if (/^icons\/[^/]+\.svg$/.test(rel) && /"status"\s*:\s*"approved"/.test(/<metadata>([\s\S]*?)<\/metadata>/.exec(src)?.[1] ?? '')) out[dest] = src;
  }
  return out;
}

export function brandLockJson(lock: BrandLock): string {
  return `${JSON.stringify({ repo: lock.repo, ref: lock.ref, sha: lock.sha, path: lock.path, hash: lock.hash }, null, 2)}\n`;
}

/** design/brand/ must match its lock: inherited files change only through `designhub brand pull`. */
export function brandViolations(design: Design): Violation[] {
  const has = Object.keys(design.files).some((p) => p.startsWith(BRAND_DIR));
  if (!design.brandLock) {
    return has ? [{ path: BRAND_DIR.slice(0, -1), rule: 'brand-lock', severity: 'error', msg: 'design/brand/ has no lock file', fix: 'designhub brand add <owner/repo>' }] : [];
  }
  const h = brandHash(design.files);
  if (h !== design.brandLock.hash) {
    return [{ path: BRAND_LOCK, rule: 'brand-modified', severity: 'error', msg: `design/brand/ differs from ${design.brandLock.repo}@${design.brandLock.sha.slice(0, 7)}`, fix: 'change the brand in its own repo, then designhub brand pull; override a token here in design/tokens/' }];
  }
  return [];
}
