// Read-only GitHub API proxy. The SPA calls /api/github/<path>; the edge adds the user's token from the sealed cookie.
// Writes never go through here: review decisions are committed by /api/review/submit.
import { logEvent } from './log';
import { currentSession, json, type SessionEnv } from './session';

/** Only the reads the review app makes. */
const ALLOWED = [
  /^user$/,
  /^user\/installations$/,
  /^user\/installations\/\d+\/repositories$/,
  /^user\/repos$/,
  /^repos\/[\w.-]+\/[\w.-]+\/(contents\/design\/manifest\.json|contents\/designhub\.json|pulls|pulls\/\d+\/files|git\/trees\/[^/]+|git\/blobs\/[0-9a-f]{40}|git\/ref\/heads\/[\w.\/-]+|commits\/[0-9a-f]{40}\/check-runs)$/,
];
const PASS = ['content-type', 'etag', 'last-modified', 'link', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'];

/** Below this share of the hourly GitHub budget left, each call logs a warning (errorCode github_rate_limit_low) to alert on. */
export const RATE_WARN = 0.15;

/** Log a warning when a user's GitHub budget is running low. No storage: the log line is the meter. */
export function meterRateLimit(res: Response, path: string, out?: (line: string) => void): void {
  const limit = Number(res.headers.get('x-ratelimit-limit'));
  const remaining = Number(res.headers.get('x-ratelimit-remaining'));
  if (!(limit > 0) || !Number.isFinite(remaining) || remaining / limit >= RATE_WARN) return;
  logEvent({
    level: 'warn', errorCode: 'github_rate_limit_low', route: '/api/github', resource: path.split('/')[0],
    rateLimit: limit, rateRemaining: remaining, rateReset: Number(res.headers.get('x-ratelimit-reset')) || undefined,
  }, out);
}

export async function proxy(request: Request, env: SessionEnv, path: string): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'read only' }, 405);
  if (path.split('/').some((s) => s === '..' || s === '.') || !ALLOWED.some((r) => r.test(path))) return json({ error: 'not allowed' }, 403);
  const { session, cookies = [] } = await currentSession(request, env);
  if (!session) return json({ error: 'signed out' }, 401, cookies);
  const url = new URL(request.url);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${session.t}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'designhub-review',
  };
  // Conditional requests: a 304 from GitHub does not count against the rate limit.
  const inm = request.headers.get('If-None-Match');
  if (inm) headers['If-None-Match'] = inm;
  const res = await fetch(`https://api.github.com/${path}${url.search}`, { headers });
  meterRateLimit(res, path);
  const out = new Headers({ 'Cache-Control': 'private, no-cache', Vary: 'Cookie' });
  for (const h of PASS) { const v = res.headers.get(h); if (v) out.set(h, v); }
  for (const c of cookies) out.append('Set-Cookie', c);
  return new Response(res.status === 304 ? null : res.body, { status: res.status, headers: out });
}
