// The review app outside Cloudflare: the same routes as functions/, the same middleware, and dist/ served like Pages does.
// Pure web Request in, Response out, so tests drive it without a socket; server.ts puts it on a port.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type AuthEnv, callback, convert, login, logout } from '../server/auth';
import { clientError } from '../server/client-error';
import { health, type HealthEnv } from '../server/health';
import { proxy } from '../server/proxy';
import { recheck, type ReviewEnv, submit } from '../server/review';
import { currentSession, json } from '../server/session';
import { site, type SiteEnv } from '../server/site';
import { ingest, type WebhookEnv } from '../server/webhook';
import { staticSite } from './static';

export type NodeEnv = AuthEnv & ReviewEnv & HealthEnv & SiteEnv & WebhookEnv;

/** The secrets and settings read from the process environment. Nothing else from it reaches the app. */
export const ENV_KEYS = [
  'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_APP_ID', 'GITHUB_APP_PRIVATE_KEY', 'SESSION_SECRET', 'GITHUB_WEBHOOK_SECRET', 'DESIGNHUB_URL', 'DESIGNHUB_MODE',
] as const;
/** The kill switches, which on Cloudflare live in the FLAGS KV namespace, read from the environment instead. */
export const FLAG_ENV_KEYS = ['GLOBAL_READ_ONLY', 'MAINTENANCE_BANNER', 'DISABLE_NEW_SIGNUPS', 'DISABLE_WEBHOOK_INGEST'] as const;

/** A KV look-alike over plain values, so server/flags.ts works unchanged. */
const valueStore = (values: Record<string, string | undefined>) =>
  ({ get: async (k: string) => values[k] ?? null }) as unknown as KVNamespace;

export function envFrom(source: Record<string, string | undefined>, dist: string): NodeEnv {
  const env: Record<string, unknown> = {};
  for (const k of ENV_KEYS) if (source[k]) env[k] = source[k];
  const flags: Record<string, string | undefined> = {};
  for (const k of FLAG_ENV_KEYS) flags[k] = source[k];
  env.FLAGS = valueStore(flags);
  // /api/health reads dist/version.json through the ASSETS binding on Pages.
  env.ASSETS = { fetch: async (input: string) => {
    const path = new URL(input).pathname;
    if (path !== '/version.json') return new Response(null, { status: 404 });
    return readFile(join(dist, 'version.json')).then((b) => new Response(b), () => new Response(null, { status: 404 }));
  } };
  return env as NodeEnv;
}

type Route = (request: Request, env: NodeEnv) => Promise<Response> | Response;
export const ROUTES: Record<string, Partial<Record<string, Route>>> = {
  '/api/health': { GET: (_, env) => health(env) },
  '/api/session': { GET: async (request, env) => {
    const { session, cookies = [] } = await currentSession(request, env);
    return session ? json({ login: session.l }, 200, cookies) : json({ error: 'signed out' }, 401, cookies);
  } },
  '/api/client-error': { POST: (request) => clientError(request) },
  '/api/auth/login': { GET: (request, env) => login(request, env) },
  '/api/auth/callback': { GET: (request, env) => callback(request, env) },
  '/api/auth/logout': { POST: (request) => logout(request) },
  '/api/review/submit': { POST: (request, env) => submit(request, env) },
  '/api/review/check': { POST: (request, env) => recheck(request, env) },
  '/api/setup/convert': { POST: (request, env) => convert(request, env) },
  '/api/webhooks/github': { POST: (request, env) => ingest(request, env) },
};

function route(request: Request, env: NodeEnv): Promise<Response> | Response | undefined {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/api/github/')) return proxy(request, env, pathname.slice('/api/github/'.length));
  const methods = ROUTES[pathname];
  if (!methods) return undefined;
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  const handler = methods[method];
  if (!handler) return json({ error: 'Method not allowed' }, 405, []);
  return handler(request, env);
}

export async function createHandler(opts: { dist: string; env: NodeEnv }) {
  const serveStatic = await staticSite(opts.dist);
  return (request: Request): Promise<Response> =>
    site(request, opts.env, async () => {
      const res = route(request, opts.env);
      if (res) return res;
      if (new URL(request.url).pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404, []);
      return serveStatic(request);
    });
}
