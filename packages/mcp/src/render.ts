import {
  buildManifest, type Contract, type Design, find, formatValue, formatViolation, globToRe, iconBody, iconJsx,
  manifestJson, propose, type ProposeInput, resolveToken, type Token, tokenSet, type Violation, checkPaths, migrateCode,
} from '@designhub/format';

/** Tool results are plain compact text. Every one starts with `rev <hash>`. */
export interface Out { text: string; isError?: boolean }

const head = (design: Design, rest: string) => `rev ${buildManifest(design).rev} · ${rest}`;
const st = (s: string) => (s === 'approved' ? '' : ` (${s})`);
const err = (text: string): Out => ({ text, isError: true });

function closest(names: string[], q: string, n = 3): string {
  const scored = names
    .map((x) => ({ x, s: x.includes(q) || q.includes(x) ? 0 : levenshtein(x, q) }))
    .sort((a, b) => a.s - b.s)
    .slice(0, n);
  return scored.map((s) => s.x).join(', ');
}
function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

export function manifest(design: Design): Out {
  return { text: manifestJson(buildManifest(design)) };
}

export function tokens(design: Design, a: { group: string; theme?: string; path?: string; resolved?: boolean }): Out {
  if (a.theme && !design.themes.includes(a.theme)) return err(`unknown theme "${a.theme}". themes: ${design.themes.join(', ')}`);
  const theme = a.theme ?? design.themes[0];
  const set = tokenSet(design, theme);
  const groups = new Set(design.tokenFiles.filter((f) => !f.theme).map((f) => f.group));
  const inGroup = (t: Token) => {
    const ns = t.name.split('.')[0]!;
    if (a.group === '*' || ns === a.group) return true;
    return !t.theme && t.file.endsWith(`/tokens/${a.group}.tokens.json`);
  };
  const re = a.path ? globToRe(a.path) : undefined;
  const list = [...set.values()].filter((t) => inGroup(t) && (!re || re.test(t.name))).sort((x, y) => x.name.localeCompare(y.name));
  if (!list.length) {
    const nss = new Set([...set.keys()].map((k) => k.split('.')[0]!));
    return err(`no tokens for group "${a.group}"${a.path ? ` path "${a.path}"` : ''}. groups: ${[...new Set([...groups, ...nss])].sort().join(', ')}`);
  }
  const lines = list.map((t) => {
    let v: string;
    if (a.resolved) {
      try {
        const r = resolveToken(set, t.name);
        v = formatValue(r.type, r.value);
      } catch (e) {
        v = `!${(e as Error).message}`;
      }
    } else v = formatValue(t.type, t.value);
    return `${t.name}: ${v}${st(t.status)}`;
  });
  return { text: `${head(design, `${a.group}${theme ? ` [${theme}]` : ''} ${list.length}`)}\n${lines.join('\n')}` };
}

const CONTRACT_FIELDS = ['description', 'anatomy', 'props', 'states', 'tokens', 'a11y', 'rules', 'impl', 'note'] as const;

function renderField(c: Contract, f: (typeof CONTRACT_FIELDS)[number], design: Design, resolve: boolean): string | undefined {
  switch (f) {
    case 'description': return c.description;
    case 'anatomy': return `anatomy: ${c.anatomy.join(', ')}`;
    case 'props': return c.props ? `props: ${Object.entries(c.props).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('|') : v}`).join('; ')}` : undefined;
    case 'states': return `states: ${c.states.join(', ')}${c.async ? ' (async)' : ''}`;
    case 'tokens': {
      const set = resolve ? tokenSet(design) : undefined;
      const rows = Object.entries(c.tokens).map(([k, v]) => {
        const name = v.slice(1, -1);
        if (!set) return ` ${k}: ${name}`;
        try {
          const r = resolveToken(set, name);
          return ` ${k}: ${name} = ${formatValue(r.type, r.value)}`;
        } catch {
          return ` ${k}: ${name} = ?`;
        }
      });
      return `tokens:\n${rows.join('\n')}`;
    }
    case 'a11y': return c.a11y ? `a11y: ${Object.entries(c.a11y).map(([k, v]) => `${k}=${typeof v === 'string' ? v.replace(/^\{|\}$/g, '') : JSON.stringify(v)}`).join(' ')}` : undefined;
    case 'rules': return c.rules?.length ? `rules: ${c.rules.join('; ')}` : undefined;
    case 'impl': return c.impl ? `impl: ${c.impl}` : undefined;
    case 'note': {
      const note = c.$extensions.designhub.note;
      const md = note ? design.reviews.get(note) : undefined;
      if (!md) return undefined;
      const body = md.replace(/^---[\s\S]*?---\s*/, '').trim();
      return `review note (${note}):\n${body.length > 600 ? `${body.slice(0, 599)}…` : body}`;
    }
  }
}

export function component(design: Design, a: { name: string; fields?: string[]; resolve?: boolean }): Out {
  const c = design.contracts.find((x) => x.name === a.name);
  if (!c) return err(`no component "${a.name}". closest: ${closest(design.contracts.map((x) => x.name), a.name) || 'none (design_propose kind=component)'}`);
  if (!c.data) return err(`${c.path} is invalid; run design_check paths=["${c.path}"]`);
  const fields = (a.fields?.length ? a.fields : CONTRACT_FIELDS).filter((f): f is (typeof CONTRACT_FIELDS)[number] => (CONTRACT_FIELDS as readonly string[]).includes(f));
  const body = fields.map((f) => renderField(c.data!, f, design, !!a.resolve)).filter(Boolean);
  return { text: `${head(design, `component ${c.name}${st(c.data.$extensions.designhub.status)}`)}\n${body.join('\n')}` };
}

export function icon(design: Design, a: { name: string; format?: 'svg' | 'jsx' | 'ref' }): Out {
  const i = design.icons.find((x) => x.name === a.name);
  if (!i) return err(`no icon "${a.name}". closest: ${closest(design.icons.map((x) => x.name), a.name) || 'none'}`);
  const s = st(i.meta?.designhub.status ?? 'invalid');
  const format = a.format ?? 'ref';
  if (format === 'ref') return { text: `${head(design, `icon ${i.name}${s}`)}\n${i.path}` };
  return { text: `${head(design, `icon ${i.name}${s}`)}\n${format === 'jsx' ? iconJsx(i.name, i.svg) : iconBody(i.svg)}` };
}

export function flow(design: Design, a: { name: string }): Out {
  const f = design.flows.find((x) => x.name === a.name);
  if (!f) return err(`no flow "${a.name}". flows: ${design.flows.map((x) => x.name).join(', ') || 'none'}`);
  if (!f.data) return err(`${f.path} is invalid; run design_check`);
  const d = f.data;
  const nodes = d.nodes.map((n) => ` ${n.id}${n.label ? ` "${n.label}"` : ''}${n.screen ? ` ${n.screen}` : ''}${n.states?.length ? ` [${n.states.join(', ')}]` : ''}`);
  const edges = d.edges.map((e) => ` ${e.from} -> ${e.to}${e.on ? ` on ${e.on}` : ''}`);
  return { text: `${head(design, `flow ${d.name}${st(d.$extensions.designhub.status)}`)}${d.description ? `\n${d.description}` : ''}\nnodes:\n${nodes.join('\n')}\nedges:\n${edges.join('\n')}` };
}

export function findTool(design: Design, a: { query: string }): Out {
  const hits = find(design, a.query);
  if (!hits.length) return { text: `${head(design, `find "${a.query}"`)}\nno matches. try fewer words, or status:in_review / kind:component` };
  return { text: `${head(design, `find "${a.query}"`)}\n${hits.map((h) => h.line).join('\n')}` };
}

const violationsText = (vs: Violation[]) => {
  if (!vs.length) return 'ok';
  const e = vs.filter((v) => v.severity === 'error').length;
  return `${vs.map(formatViolation).join('\n')}\n${e} errors, ${vs.length - e} warnings`;
};

export function proposeTool(root: string, a: ProposeInput): Out {
  const r = propose(root, a);
  const all = [r, ...(r.also ?? [])];
  if (!r.ok) return err(`rejected ${[...new Set(all.map((c) => c.path))].join(', ')}, nothing written\n${violationsText(r.violations)}`);
  const unchanged = all.filter((c) => c.unchanged).map((c) => `unchanged ${c.path} (${c.status})`);
  if (unchanged.length === all.length) return { text: `${unchanged.join('\n')}; nothing written` };
  const wrote = all.filter((c) => !c.unchanged).map((c) => `wrote ${c.path} ${c.status}`);
  return { text: `rev ${r.rev} · ${[...wrote, ...unchanged].join('\n')}\n${violationsText(r.violations)}` };
}

export function check(root: string, design: Design, a: { paths?: string[] }): Out {
  const vs = checkPaths(root, a.paths);
  const scope = a.paths?.length ? `${a.paths.length} path${a.paths.length > 1 ? 's' : ''}` : 'design/';
  return { text: `${head(design, `check ${scope}`)}\n${violationsText(vs)}` };
}

export function migrateTool(root: string, a: { paths?: string[]; write?: boolean }): Out {
  const res = migrateCode(root, a.paths, !!a.write);
  if (!res.migrations.length) return { text: 'nothing deprecated with a replacement' };
  const lines = res.edits.slice(0, 40).map((e) => `${e.path}:${e.line} ${e.from} -> ${e.to}`);
  if (res.edits.length > 40) lines.push(`…and ${res.edits.length - 40} more`);
  const tail = a.write ? `rewrote ${res.files.length} files; run design_check on them` : `dry run: ${res.edits.length} edits in ${res.files.length} files; call again with write: true`;
  return { text: [...lines, tail].join('\n') };
}
