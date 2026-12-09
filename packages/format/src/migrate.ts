// design_migrate: rewrite code that uses deprecated tokens or components to their replacements (replacedBy). Browser-safe.
import type { Design } from './load.js';
import { findIgnores } from './code-check.js';
import { cssVar, tokenSet } from './tokens.js';

export interface Migration { kind: 'token' | 'component'; from: string; to: string }
export interface MigrateEdit { path: string; line: number; from: string; to: string }

const pascal = (kebab: string) => kebab.split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('');
const stem = (p: string) => p.replace(/\.[jt]sx?$/, '').split('/').pop()!;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every deprecated token and component that names a replacement that exists. */
export function migrations(design: Design): Migration[] {
  const out: Migration[] = [];
  const set = tokenSet(design);
  for (const t of set.values()) {
    const to = t.override?.replacedBy;
    if (t.status === 'deprecated' && to && set.has(to)) out.push({ kind: 'token', from: cssVar(t.name), to: cssVar(to) });
  }
  const byName = new Map(design.contracts.map((c) => [c.name, c.data]));
  for (const c of design.contracts) {
    const d = c.data;
    const to = d?.$extensions.designhub.replacedBy;
    if (d?.$extensions.designhub.status !== 'deprecated' || !to || !byName.get(to)) continue;
    out.push({ kind: 'component', from: pascal(c.name), to: pascal(to) });
    const a = d.impl && stem(d.impl);
    const b = byName.get(to)!.impl;
    if (a && b && stem(b) !== a) out.push({ kind: 'component', from: `/${a}`, to: `/${stem(b)}` });
  }
  return out;
}

function pattern(m: Migration): RegExp {
  if (m.kind === 'token') return new RegExp(`${esc(m.from)}(?![a-z0-9-])`, 'g');
  if (m.from.startsWith('/')) return new RegExp(`${esc(m.from)}(?=(?:\\.[jt]sx?)?['"])`, 'g');
  return new RegExp(`(?<![\\w$.-])${esc(m.from)}(?![\\w$-])`, 'g');
}

/** Apply migrations to one file's text. Lines with a designhub-ignore are left alone. */
export function migrateText(path: string, text: string, ms: Migration[]): { text: string; edits: MigrateEdit[] } {
  const edits: MigrateEdit[] = [];
  const res = ms.map((m) => [m, pattern(m)] as const);
  const skip = new Set(findIgnores(text).map((ig) => (ig.nextLine ? ig.line + 1 : ig.line)));
  const lines = text.split('\n').map((line, i) => {
    if (skip.has(i + 1)) return line;
    let l = line;
    for (const [m, re] of res) {
      l = l.replace(re, () => { edits.push({ path, line: i + 1, from: m.from, to: m.to }); return m.to; });
    }
    return l;
  });
  return { text: lines.join('\n'), edits };
}
