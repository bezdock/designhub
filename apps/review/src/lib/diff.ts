import { type Design, flattenFile, formatValue } from '@designhub/format/core';

export interface Row { key: string; before?: string; after?: string }

const changed = (rows: Row[]) => rows.filter((r) => r.before !== r.after);

/** Token-level diff of one token file. */
export function tokenFileDiff(base: Design | undefined, head: Design, path: string): Row[] {
  const map = (d: Design | undefined) => {
    const f = d?.tokenFiles.find((x) => x.path === path);
    return new Map((f ? flattenFile(f) : []).map((t) => [t.name, `${formatValue(t.type, t.value)}${t.override ? ` · ${t.status}` : ''}`]));
  };
  const a = map(base);
  const b = map(head);
  const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
  return changed(keys.map((key) => ({ key, ...(a.has(key) ? { before: a.get(key)! } : {}), ...(b.has(key) ? { after: b.get(key)! } : {}) })));
}

const flat = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(flat).join(', ') : JSON.stringify(v));

/** Field-level diff for contracts and flows (token bindings, nodes and edges expanded). */
export function jsonDiff(beforeText: string | undefined, afterText: string | undefined): Row[] {
  const parse = (t?: string) => {
    if (!t) return new Map<string, string>();
    const o = JSON.parse(t) as Record<string, unknown>;
    const m = new Map<string, string>();
    for (const [k, v] of Object.entries(o)) {
      if (k === '$extensions' || k === '$schema') continue;
      if (k === 'tokens' && v && typeof v === 'object') for (const [tk, tv] of Object.entries(v)) m.set(`tokens.${tk}`, String(tv));
      else if (k === 'nodes' && Array.isArray(v)) for (const n of v as { id: string }[]) m.set(`node ${n.id}`, flat(n));
      else if (k === 'edges' && Array.isArray(v)) for (const e of v as { from: string; to: string; on?: string }[]) m.set(`edge ${e.from} -> ${e.to}`, e.on ?? '');
      else m.set(k, flat(v));
    }
    return m;
  };
  const a = parse(beforeText);
  const b = parse(afterText);
  const keys = [...new Set([...a.keys(), ...b.keys()])];
  return changed(keys.map((key) => ({ key, ...(a.has(key) ? { before: a.get(key)! } : {}), ...(b.has(key) ? { after: b.get(key)! } : {}) })));
}
