// GET /api/health: what is deployed and whether its dependencies answer. Uptime monitors poll this.
import { type FlagsEnv, readFlags } from './flags';
import { APP_VERSION } from './version';

export interface HealthEnv extends FlagsEnv {
  DB?: D1Database;
  /** Producer binding for webhook messages; without it webhooks are processed inline. */
  WEBHOOKS?: unknown;
  /** Pages' static assets; dist/version.json is written at build time by scripts/prerender.mjs. */
  ASSETS?: { fetch: (input: string) => Promise<Response> };
}

type Check = 'ok' | 'unbound' | 'error';

async function probe(bound: boolean, f: () => Promise<unknown>, ms = 2000): Promise<Check> {
  if (!bound) return 'unbound';
  let timer: ReturnType<typeof setTimeout> | undefined = undefined;
  try {
    await Promise.race([f(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); })]);
    return 'ok';
  } catch {
    return 'error';
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

interface Build { version?: string; commit?: string | null; branch?: string | null; builtAt?: string }

export async function health(env: HealthEnv): Promise<Response> {
  const [build, kv, d1, flags] = await Promise.all([
    env.ASSETS?.fetch('https://assets.local/version.json').then((r) => (r.ok ? (r.json() as Promise<Build>) : undefined)).catch(() => undefined),
    probe(!!env.FLAGS, () => env.FLAGS!.get('GLOBAL_READ_ONLY')),
    probe(!!env.DB, () => env.DB!.prepare('SELECT 1').first()),
    readFlags(env),
  ]);
  const healthy = kv !== 'error' && d1 !== 'error';
  const body = {
    status: healthy ? 'ok' : 'degraded',
    version: build?.version ?? APP_VERSION,
    commit: build?.commit ?? null,
    branch: build?.branch ?? null,
    builtAt: build?.builtAt ?? null,
    checks: { kv, d1, queue: env.WEBHOOKS ? 'ok' : 'unbound' },
    readOnly: flags.readOnly,
  };
  return new Response(JSON.stringify(body), { status: healthy ? 200 : 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
