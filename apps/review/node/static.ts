// The built site (dist/) served the way Cloudflare Pages serves it: /docs/x finds docs/x.html, /docs/ finds docs/index.html,
// _redirects and _headers apply, and any other path gets index.html so the single-page app can route it.
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.map': 'application/json; charset=utf-8',
};

interface HeaderRule { pattern: RegExp; headers: [string, string][] }
interface Redirect { from: string; to: string; status: number }

const pathPattern = (p: string) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);

/** Pages' _headers format: a path line, then indented "Name: value" lines. */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { rules.push({ pattern: pathPattern(line.trim()), headers: [] }); continue; }
    const i = line.indexOf(':');
    if (i > 0 && rules.length) rules[rules.length - 1]!.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return rules;
}

/** Pages' _redirects format, exact paths only: "from to [status]". */
export function parseRedirects(text: string): Redirect[] {
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const [from = '', to = '', status = '302'] = l.split(/\s+/);
    return { from, to, status: Number(status) || 302 };
  });
}

const isFile = async (p: string) => { try { return (await stat(p)).isFile(); } catch { return false; } };
const isDir = async (p: string) => { try { return (await stat(p)).isDirectory(); } catch { return false; } };
const optional = (p: string) => readFile(p, 'utf8').catch(() => '');

export async function staticSite(dist: string) {
  const root = normalize(dist);
  const headerRules = parseHeaders(await optional(join(root, '_headers')));
  const redirects = parseRedirects(await optional(join(root, '_redirects')));

  /** The file a path maps to, or a redirect to its canonical form. */
  async function resolveFile(pathname: string): Promise<{ file: string } | { redirect: string } | undefined> {
    let path: string;
    try { path = decodeURIComponent(pathname); } catch { return undefined; }
    if (path.includes('\0')) return undefined;
    const abs = normalize(join(root, path));
    if (abs !== root && !abs.startsWith(root + sep)) return undefined;
    if (path.endsWith('/')) return (await isFile(join(abs, 'index.html'))) ? { file: join(abs, 'index.html') } : undefined;
    // Pages serves /x.html at /x and /x/index.html at /x/.
    if (path.endsWith('/index.html')) return { redirect: path.slice(0, -'index.html'.length) };
    if (path.endsWith('.html') && (await isFile(abs))) return { redirect: path.slice(0, -'.html'.length) };
    if (await isFile(abs)) return { file: abs };
    if (await isFile(`${abs}.html`)) return { file: `${abs}.html` };
    if ((await isDir(abs)) && (await isFile(join(abs, 'index.html')))) return { redirect: `${path}/` };
    return undefined;
  }

  return async function serve(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const rule = redirects.find((r) => r.from === url.pathname);
    if (rule) return new Response(null, { status: rule.status, headers: { Location: new URL(rule.to, url).toString() + (rule.to.includes('?') ? '' : url.search) } });

    const hit = await resolveFile(url.pathname);
    if (hit && 'redirect' in hit) return new Response(null, { status: 308, headers: { Location: hit.redirect + url.search } });
    // No file: the single-page app's index.html, which routes ?demo, ?signin, /setup and the rest itself.
    const file = hit?.file ?? join(root, 'index.html');
    const headers = new Headers({ 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' });
    for (const r of headerRules) if (r.pattern.test(url.pathname)) for (const [k, v] of r.headers) headers.set(k, v);
    const body = await readFile(file);
    headers.set('Content-Length', String(body.byteLength));
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers });
  };
}
