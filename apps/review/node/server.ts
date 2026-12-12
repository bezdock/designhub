// Run the review app on Node 22 or later, anywhere: `node dist-node/server.mjs`, or the Docker image at the repo root.
// Configuration is environment variables; see /docs/self-hosting.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createHandler, envFrom } from './handler';

type Handler = (request: Request) => Promise<Response>;

/** The public origin of a request: DESIGNHUB_URL when set, else the Host header (and X-Forwarded-Proto behind a proxy). */
export function originOf(req: IncomingMessage, configured?: string): string {
  if (configured) return new URL(configured).origin;
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]?.trim() || 'http';
  return `${proto === 'https' ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`;
}

export function toRequest(req: IncomingMessage, origin: string): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) headers.append(k, one);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  return new Request(new URL(req.url ?? '/', origin), {
    method: req.method,
    headers,
    body: hasBody ? (req as unknown as ReadableStream) : undefined,
    // Node's fetch needs this to stream a request body.
    ...(hasBody ? { duplex: 'half' } : {}),
  } as RequestInit);
}

export async function send(res: ServerResponse, response: Response, head: boolean): Promise<void> {
  const headers: Record<string, string | string[]> = {};
  response.headers.forEach((v, k) => { if (k !== 'set-cookie') headers[k] = v; });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(response.status, headers);
  res.end(head || !response.body ? undefined : Buffer.from(await response.arrayBuffer()));
}

/** A Node request listener for a web handler: used by the plain server and by the Vercel Function. */
export function nodeListener(handler: Handler, url?: string) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      await send(res, await handler(toRequest(req, originOf(req, url))), req.method === 'HEAD');
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', msg: 'unhandled', detail: e instanceof Error ? e.message : String(e) }));
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Something went wrong on our side.' }));
    }
  };
}

export function listen(handler: Handler, opts: { port: number; host?: string; url?: string }) {
  const server = createServer(nodeListener(handler, opts.url));
  return new Promise<typeof server>((ok) => server.listen(opts.port, opts.host ?? '0.0.0.0', () => ok(server)));
}

async function main() {
  const dist = process.env.DESIGNHUB_STATIC_DIR ?? fileURLToPath(new URL('../dist', import.meta.url));
  const env = envFrom(process.env, dist);
  const port = Number(process.env.PORT ?? 8787);
  const server = await listen(await createHandler({ dist, env }), { port, url: env.DESIGNHUB_URL });
  const missing = ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'SESSION_SECRET'].filter((k) => !(env as Record<string, unknown>)[k]);
  console.log(JSON.stringify({ level: 'info', msg: 'listening', port, url: env.DESIGNHUB_URL ?? null, signInReady: missing.length === 0, missing }));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();
