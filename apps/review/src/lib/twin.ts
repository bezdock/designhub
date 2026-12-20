/** Twin: a screen's parts in plain words, each tied to its file lines and to its node in the render. */

export interface Handler { event: string; action: string; verb: string; target: string | null; line: number }
export interface TreeNode {
  path: string; id: string; explicit: boolean; kind: string; args: string[]; conds: string[];
  parent: number | null; line: number; end_line: number; depth: number; comment: string | null; handlers: Handler[];
}
export interface Override { conds: string[]; target: string; args: string[]; line: number }
export interface Tree { nodes: TreeNode[]; handlers: Handler[]; overrides: Override[] }

export interface Comment { id: string; on: string; status: string; by: string; at: string; text: string }

export interface Part {
  /** node path, as in the render's data-dh="<screen>#<path>" */
  path: string;
  title: string;
  /** name in the file: #balance, nav-bar */
  ref: string;
  words: string;
  /** what the pull request changed in this part, in plain words */
  change?: string;
  /** the review comment the change answers */
  asked?: Comment;
  /** 0-based file lines this part draws, the screen's own key handlers included */
  lines: number[];
}

export interface Twin { parts: Part[]; notes: string[]; changed: number }

const quote = (s: string) => (s.startsWith('"') ? s : `"${s}"`);
const unq = (s: string) => s.replace(/^"|"$/g, '');
const attr = (n: TreeNode, k: string) => n.args.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);
const isText = (a: string) => a.startsWith('"') || a.startsWith('{');
const field = (b: string) => b.replace(/^\{\.?|\}$/g, '').replace(/[-_.]/g, ' ');
const human = (s: string) => { const t = s.replace(/[-_]/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}`);
const KIND_TITLE: Record<string, string> = { 'nav-bar': 'Top bar', 'tab-bar': 'Tab bar', 'app-bar': 'Top bar' };

function eventWord(e: string, touch: boolean) {
  if (e === 'click') return touch ? 'tap' : 'click';
  if (e === 'long-press') return 'hold';
  if (e.startsWith('key ')) return `the ${e.slice(4)} key`;
  return e.replace('-', ' ');
}

/** "open sheet add-entry with=..." as words. */
export function actionWords(h: Pick<Handler, 'verb' | 'target'>): string {
  const t = h.target ?? '';
  if (h.verb === 'back') return 'goes back';
  if (h.verb === 'open') {
    const [kind, name] = t.includes(' ') ? t.split(' ') : ['', t];
    const what = (name ?? '').replace(/-/g, ' ');
    return kind === 'action-sheet' ? `opens ${what}` : `opens the ${what} ${kind || 'screen'}`;
  }
  if (h.verb === 'go') return `goes to ${t}`;
  return `${h.verb}${t ? ` ${t}` : ''}`;
}

/** What a text node shows, with data bound from the fixture row. */
export function textOf(n: TreeNode, data: Record<string, unknown> = {}): string | undefined {
  const t = n.args.find(isText);
  if (!t) return undefined;
  if (t.startsWith('"')) return unq(t);
  const v = data[t.replace(/^\{\.?|\}$/g, '')];
  return typeof v === 'string' || typeof v === 'number' ? String(v) : `the ${field(t)}`;
}

/** The parts a person looks at: the root's children, a lone wrapper replaced by what it wraps. */
function topParts(t: Tree) {
  const kids = (i: number) => t.nodes.map((n, j) => [n, j] as const).filter(([n]) => n.parent === i);
  const root = t.nodes.findIndex((n) => n.parent === null);
  const out: number[] = [];
  for (const [n, j] of kids(root)) {
    const k = kids(j);
    out.push(n.kind === 'stack' && k.length === 1 && !n.handlers.length ? k[0]![1] : j);
  }
  return { root, out, kids };
}

const RANK = (n: TreeNode) => { const t = n.args.find((a) => a.startsWith('type.')) ?? ''; return t.startsWith('type.display') ? 5 : t === 'type.heading.lg' ? 4 : t === 'type.heading.md' ? 3 : t.startsWith('type.heading') ? 2 : 1; };

function describe(t: Tree, i: number, screen: string, touch: boolean, data?: Record<string, unknown>): string {
  const n = t.nodes[i]!;
  if (n.comment) return n.comment;
  const parts: string[] = [];
  const kids = t.nodes.filter((x) => x.parent === i);
  if (n.kind === 'nav-bar') {
    const title = attr(n, 'title');
    parts.push(`${n.args.includes('back') ? 'Back, with' : 'With'} ${title ? (title.startsWith('{') ? `the ${screen} ${field(title)}` : quote(title)) : 'no'} as the title.`);
  } else if (n.kind === 'list') {
    const row = kids[0];
    const shows = row?.args.map((a) => a.match(/=\{\.?([^}]+)\}/)?.[1]).filter((x): x is string => !!x) ?? [];
    parts.push(`One row per ${attr(n, 'each')?.replace(/ies$/, 'y').replace(/s$/, '') ?? 'item'}${shows.length ? `: ${list(shows).replace(' or ', ' and ')}` : ''}.`);
  } else if (n.kind === 'button') {
    const v = attr(n, 'variant');
    parts.push(v === 'primary' ? 'The main button.' : `A ${v ? `${v} ` : ''}button.`);
  } else {
    const words = kids.filter((k) => k.kind === 'text').map((k) => { const v = textOf(k, data); return v?.startsWith('the ') ? v : `"${v}"`; });
    const top = Math.max(...t.nodes.map(RANK));
    const big = kids.some((k) => k.kind === 'text' && RANK(k) === top && top > 1);
    if (words.length) parts.push(`Shows ${words.length > 1 ? `${words.slice(0, -1).join(', ')} above ${words.at(-1)}` : words[0]}${big ? ', the largest text on the screen' : ''}.`);
    else if (kids.length) parts.push(`Holds ${list(kids.map((k) => k.kind)).replace(' or ', ' and ')}.`);
  }
  // handlers on this node or its row, grouped by what they do
  const hs = [...n.handlers, ...kids.flatMap((k) => k.handlers)];
  const by = new Map<string, string[]>();
  for (const h of hs) by.set(actionWords(h), [...(by.get(actionWords(h)) ?? []), eventWord(h.event, touch)]);
  for (const [act, evs] of by) {
    parts.push(`${human(list(evs))} ${act}.`);
    const keys = t.handlers.filter((h) => actionWords(h) === act).map((h) => eventWord(h.event, touch));
    if (keys.length) parts.push(`${human(list(keys))} does the same.`);
  }
  return parts.join(' ');
}

function titleOf(t: Tree, i: number): string {
  const n = t.nodes[i]!;
  if (n.kind === 'button') { const l = n.args.find((a) => a.startsWith('"')); if (l) return unq(l); }
  return KIND_TITLE[n.kind] ?? human(n.id);
}

const BP: Record<string, string> = { sm: 'small', md: 'tablet', lg: 'desktop', xl: 'wide' };

/** Parts and notes for one screen. `base` is the same screen on the pull request's base branch. */
export function twinOf(opts: { tree: Tree; base?: Tree; screen: string; platforms: string[]; data?: Record<string, unknown>; baseData?: Record<string, unknown>; comments?: Comment[]; login?: string }): Twin {
  const { tree, base, screen } = opts;
  const touch = opts.platforms.some((p) => p === 'ios' || p === 'android');
  const { out } = topParts(tree);
  const visible = out.filter((i) => !tree.nodes[i]!.conds.length);
  const byPath = new Map((base?.nodes ?? []).map((n) => [n.path, n]));
  let changed = 0;
  const parts = visible.map((i): Part => {
    const n = tree.nodes[i]!;
    const sub = tree.nodes.filter((x) => x.path === n.path || x.path.startsWith(`${n.path}/`));
    const lines = new Set(sub.flatMap((x) => [x.line, ...x.handlers.map((h) => h.line)]));
    for (let l = n.line; l <= n.end_line; l++) lines.add(l);
    // the screen's own key handlers that do what this part does
    const acts = new Set(sub.flatMap((x) => x.handlers.map(actionWords)));
    for (const h of tree.handlers) if (acts.has(actionWords(h))) lines.add(h.line);
    let change: string | undefined;
    if (base) {
      for (const x of sub) {
        const was = byPath.get(x.path);
        if (!was) { change = `New: ${x.kind}${x.args.length ? ` ${x.args.find(isText) ?? ''}` : ''}.`.replace(' .', '.'); break; }
        if (was.args.join(' ') !== x.args.join(' ')) {
          const a = textOf(was, opts.baseData);
          const b = textOf(x, opts.data);
          const what = x.args.some((v) => /^type\.(body\.sm|label)/.test(v)) ? 'label' : x.kind === 'text' ? 'text' : x.kind;
          change = a !== undefined && b !== undefined && a !== b ? `The ${what} said "${a}". Now it says "${b}"` : `The ${what} changed`;
          break;
        }
      }
      if (!change && base.nodes.some((x) => x.path.startsWith(`${n.path}/`) && !sub.some((y) => y.path === x.path))) change = 'Something in it was removed';
    }
    if (change) changed++;
    const ref = n.explicit ? `#${n.id}` : n.kind;
    const asked = change ? opts.comments?.find((c) => c.status !== 'resolved' && c.on === `${screen}${ref.startsWith('#') ? ref : `#${n.id}`}`) : undefined;
    return { path: n.path, title: titleOf(tree, i), ref, words: describe(tree, i, screen, touch, opts.data), lines: [...lines].sort((a, b) => a - b), ...(change ? { change } : {}), ...(asked ? { asked } : {}) };
  });
  const notes: string[] = [];
  for (const i of out.filter((j) => tree.nodes[j]!.conds.length)) {
    const n = tree.nodes[i]!;
    const text = tree.nodes.find((x) => x.path.startsWith(`${n.path}/`) && x.kind === 'text');
    notes.push(`Also has ${/^[aeiou]/.test(n.conds[0]!) ? 'an' : 'a'} ${n.conds.join(', ')} state${text ? `: "${textOf(text)}"` : '.'}`.replace(/state$/, 'state.'));
  }
  const wide = tree.overrides.find((o) => o.args.some((a) => a.startsWith('maxw=')));
  if (touch) notes.push(`Designed for phones first${wide ? `, centred and wider from ${BP[wide.conds[0]!] ?? wide.conds[0]} width up.` : '.'}`);
  return { parts, notes, changed };
}

/** "Dec 15" from an ISO date. */
export const shortDate = (iso: string) => new Date(iso.replace(/Z?$/, 'Z')).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** design/comments/*.md as records. */
export function commentsOf(files: Record<string, string>): Comment[] {
  return Object.entries(files).filter(([p]) => /^design\/comments\/[^/]+\.md$/.test(p)).map(([p, t]) => {
    const fm = Object.fromEntries([...(t.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '').matchAll(/^(\w+): (.*)$/gm)].map((m) => [m[1]!, m[2]!.trim()]));
    return { id: p.split('/').pop()!.replace(/\.md$/, ''), on: fm.on ?? '', status: fm.status ?? 'open', by: fm.by ?? '', at: fm.at ?? '', text: t.replace(/^---[\s\S]*?---\n/, '').split('\n>')[0]!.trim() };
  });
}

/** Line diff of two texts: each head line, plus base lines that were removed, in order. */
export interface FileRow { n?: number; text: string; kind: 'ctx' | 'add' | 'del'; line?: number }
export function lineDiff(before: string | undefined, after: string): FileRow[] {
  const b = after.replace(/\n$/, '').split('\n');
  if (before === undefined) return b.map((text, i) => ({ n: i + 1, text, kind: 'ctx', line: i }));
  const a = before.replace(/\n$/, '').split('\n');
  const m = a.length;
  const k = b.length;
  const L: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(k + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) L[i]![j] = a[i] === b[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const rows: FileRow[] = [];
  let i = 0;
  let j = 0;
  while (i < m || j < k) {
    if (i < m && j < k && a[i] === b[j]) { rows.push({ n: j + 1, text: b[j]!, kind: 'ctx', line: j }); i++; j++; }
    else if (i < m && (j >= k || L[i + 1]![j]! >= L[i]![j + 1]!)) { rows.push({ n: i + 1, text: a[i]!, kind: 'del' }); i++; }
    else { rows.push({ text: b[j]!, kind: 'add', line: j }); j++; }
  }
  return rows;
}
