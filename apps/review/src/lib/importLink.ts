// Hands a token file from the free tools (/tools/contrast, /tools/tokens) to the demo, in the URL fragment so it never
// reaches a server. The demo adds it to the sample pull request as one more file to review.

export const IMPORT_PATH = 'design/tokens/imported.tokens.json';
/** Larger files don't fit in a link that every browser keeps; the tools offer a download instead. */
export const MAX_IMPORT_CHARS = 60_000;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function toBase64Url(text: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** `/app?demo#import=…`, or undefined when the file is too large for a link. */
export function importLink(json: Record<string, unknown>): string | undefined {
  const enc = toBase64Url(JSON.stringify(json));
  return enc.length > MAX_IMPORT_CHARS ? undefined : `/app?demo#import=${enc}`;
}

/** The token file in a URL fragment, when there is a valid one. */
export function readImport(hash: string): Record<string, unknown> | undefined {
  const enc = new URLSearchParams(hash.replace(/^#/, '')).get('import');
  if (!enc || enc.length > MAX_IMPORT_CHARS) return undefined;
  try {
    const json: unknown = JSON.parse(fromBase64Url(enc));
    return isObj(json) ? json : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Put every token under an "imported" group and point the file's own references there, so imported names can't
 * clash with the sample repo's. The file goes in as in review by an agent, like the rest of the sample pull request.
 */
export function asImportedFile(json: Record<string, unknown>): Record<string, unknown> {
  const roots = new Set(Object.keys(json).filter((k) => !k.startsWith('$')));
  const ref = (s: string) => {
    const m = /^\{([^{}]+)\}$/.exec(s);
    return m && roots.has(m[1]!.split('.')[0]!) ? `{imported.${m[1]}}` : s;
  };
  const name = (s: string) => (roots.has(s.split('.')[0]!) ? `imported.${s}` : s);
  const deep = (v: unknown): unknown =>
    typeof v === 'string' ? ref(v) : Array.isArray(v) ? v.map(deep) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v;

  const group: Record<string, unknown> = {};
  if (json.$type !== undefined) group.$type = json.$type;
  for (const k of roots) group[k] = deep(json[k]);

  const ext = isObj(json.$extensions) ? json.$extensions : {};
  const meta = isObj(ext.designhub) ? ext.designhub : {};
  const pairs = Array.isArray(meta.pairs)
    ? meta.pairs.map((p) => (Array.isArray(p) ? p.map((x, i) => (i < 2 && typeof x === 'string' ? name(x) : x))
      : isObj(p) ? { ...p, ...Object.fromEntries(['fg', 'bg', 'over'].filter((k) => typeof p[k] === 'string').map((k) => [k, name(p[k] as string)])) } : p))
    : undefined;
  return {
    ...(typeof json.$description === 'string' ? { $description: json.$description } : {}),
    $extensions: { ...ext, designhub: { status: 'in_review', by: 'agent', ...(pairs ? { pairs } : {}) } },
    imported: group,
  };
}
