import { items, type Design } from './load.js';
import { formatValue, type Token, tokenSet } from './tokens.js';

export interface FindHit { kind: string; name: string; status: string; line: string; score: number }

const clip = (s: string | undefined, n = 60) => (!s ? '' : s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Search tokens, components, icons and flows. Filters: `status:<s>`, `kind:<token|component|icon|flow>`.
 * Returns compact one-line hits, best first.
 */
export function find(design: Design, query: string, limit = 5): FindHit[] {
  const filters: Record<string, string> = {};
  const terms: string[] = [];
  for (const w of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const m = /^(status|kind):(.+)$/.exec(w);
    if (m) filters[m[1]!] = m[2]!;
    else terms.push(w);
  }
  const score = (name: string, text: string) => {
    if (!terms.length) return 1;
    let s = 0;
    for (const t of terms) {
      if (name === t || name.endsWith(`.${t}`)) s += 100;
      else if (name.includes(t)) s += 40;
      else if (text.includes(t)) s += 10;
      else return 0;
    }
    return s;
  };
  const hits: FindHit[] = [];
  const add = (kind: string, name: string, status: string, text: string, line: string) => {
    if (filters.kind && !kind.startsWith(filters.kind)) return;
    if (filters.status && status !== filters.status) return;
    const s = score(name.toLowerCase(), text.toLowerCase());
    if (s > 0) hits.push({ kind, name, status, line, score: s });
  };
  const set = tokenSet(design);
  for (const t of set.values() as IterableIterator<Token>) {
    add('token', t.name, t.status, `${t.description ?? ''} ${t.type ?? ''}`, `token ${t.name} = ${formatValue(t.type, t.value)} (${t.status})${t.description ? ` ${clip(t.description)}` : ''}`);
  }
  const its = items(design);
  const st = (kind: string, name: string) => its.find((i) => i.kind === kind && i.name === name)?.meta.status ?? 'invalid';
  for (const c of design.contracts) {
    const d = c.data;
    add('component', c.name, st('component', c.name), `${d?.description ?? ''} ${d?.anatomy.join(' ') ?? ''}`, `component ${c.name} (${st('component', c.name)})${d?.description ? ` ${clip(d.description)}` : ''}`);
  }
  for (const i of design.icons) {
    const tags = i.meta?.tags ?? [];
    add('icon', i.name, st('icon', i.name), tags.join(' '), `icon ${i.name} (${st('icon', i.name)})${tags.length ? ` ${tags.join(', ')}` : ''}`);
  }
  for (const f of design.flows) {
    add('flow', f.name, st('flow', f.name), f.data?.description ?? '', `flow ${f.name} (${st('flow', f.name)}) ${f.data?.nodes.length ?? 0} nodes`);
  }
  return hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}
