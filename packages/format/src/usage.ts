// Blast radius: what else a design change reaches, inside the system (aliases, component bindings) and in code. Browser-safe.
import type { Design } from './load.js';
import type { ReviewItem } from './review.js';
import { cssVar, flattenFile, tokenSet } from './tokens.js';

export interface Blast {
  /** the item's own tokens (one, or every token in a file) */
  tokens: string[];
  /** tokens that alias them, directly or through other aliases, in any theme */
  dependents: string[];
  /** components whose contract binds any of those tokens */
  components: string[];
  /** strings that mark a use in UI code: CSS vars, or a component's name and import stem */
  codeRefs: string[];
}

const REF_RE = /\{([a-z0-9][a-z0-9.-]*)\}/g;
const pascal = (kebab: string) => kebab.split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('');

export function blastRadius(design: Design, it: Pick<ReviewItem, 'kind' | 'name' | 'path' | 'token'>): Blast {
  if (it.kind === 'component') {
    const c = design.contracts.find((x) => x.name === it.name);
    const stem = c?.data?.impl?.replace(/\.[jt]sx?$/, '').split('/').pop();
    return { tokens: [], dependents: [], components: [], codeRefs: [...new Set([pascal(it.name), ...(stem ? [stem] : [])])] };
  }
  if (it.kind !== 'token' && it.kind !== 'tokens') return { tokens: [], dependents: [], components: [], codeRefs: [] };
  const file = design.tokenFiles.find((f) => f.path === it.path);
  const own = it.kind === 'token' ? [it.token!] : file ? flattenFile(file).map((t) => t.name) : [];
  // reverse alias graph over every theme
  const users = new Map<string, Set<string>>();
  for (const theme of design.themes.length ? design.themes : [undefined]) {
    for (const t of tokenSet(design, theme).values()) {
      for (const m of JSON.stringify(t.value ?? null).matchAll(REF_RE)) {
        if (!users.has(m[1]!)) users.set(m[1]!, new Set());
        users.get(m[1]!)!.add(t.name);
      }
    }
  }
  const seen = new Set(own);
  const queue = [...own];
  while (queue.length) for (const u of users.get(queue.shift()!) ?? []) if (!seen.has(u)) { seen.add(u); queue.push(u); }
  const reach = [...seen];
  const ownSet = new Set(own);
  const components = design.contracts.filter((c) => {
    const refs = JSON.stringify([c.data?.tokens ?? {}, c.data?.a11y ?? {}]);
    return reach.some((n) => refs.includes(`{${n}}`));
  }).map((c) => c.name);
  return { tokens: own, dependents: reach.filter((n) => !ownSet.has(n)).sort(), components: components.sort(), codeRefs: reach.map(cssVar) };
}

/** Does a line of UI code use one of these refs? CSS vars match whole names; component refs match whole words. */
export function usesRef(text: string, refs: string[]): boolean {
  return refs.some((r) => new RegExp(r.startsWith('--') ? `${r.replace(/[-]/g, '\\-')}(?![a-z0-9-])` : `(?<![\\w$])${r}(?![\\w$])`).test(text));
}
