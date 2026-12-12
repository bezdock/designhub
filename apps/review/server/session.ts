// Stateless sessions: the GitHub user token lives only inside an AES-256-GCM sealed, HttpOnly cookie.
// The browser never sees it, so an XSS bug cannot read it. No database: the cookie is the session.

export interface SessionEnv {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** Any long random string (32+ chars). Rotating it signs everyone out. */
  SESSION_SECRET?: string;
}

export interface Session {
  /** user-to-server token */
  t: string;
  /** refresh token, when the GitHub App issues expiring tokens */
  r?: string;
  /** access token expiry, ms since epoch */
  e?: number;
  /** GitHub login */
  l: string;
}

export const SESSION_COOKIE = '__Host-dh_session';
/** Not secret: tells the static page to open the app instead of the landing before any script runs. */
export const HINT_COOKIE = 'dh_in';
const MAX_AGE = 60 * 60 * 24 * 30;

const enc = new TextEncoder();
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** SESSION_SECRET is set and long enough to seal sessions with. */
export const sessionSecretOk = (env: SessionEnv) => (env.SESSION_SECRET?.length ?? 0) >= 32;

async function key(env: SessionEnv): Promise<CryptoKey> {
  if (!sessionSecretOk(env)) throw new Error('SESSION_SECRET is not set (32+ characters)');
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`designhub-session:${env.SESSION_SECRET}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function seal(env: SessionEnv, s: Session): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), enc.encode(JSON.stringify(s))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64url(out);
}

export async function unseal(env: SessionEnv, value: string): Promise<Session | undefined> {
  try {
    const buf = unb64url(value);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, await key(env), buf.slice(12));
    const s = JSON.parse(new TextDecoder().decode(pt)) as Session;
    return typeof s.t === 'string' && typeof s.l === 'string' ? s : undefined;
  } catch {
    return undefined;
  }
}

export const readCookie = (req: Request, name: string) =>
  new RegExp(`(?:^|;\\s*)${name.replace(/[$^.*+?()[\]{}|\\-]/g, '\\$&')}=([^;]+)`).exec(req.headers.get('Cookie') ?? '')?.[1];

export async function sessionCookies(env: SessionEnv, s: Session): Promise<string[]> {
  return [
    `${SESSION_COOKIE}=${await seal(env, s)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE}`,
    `${HINT_COOKIE}=1; Path=/; Secure; SameSite=Lax; Max-Age=${MAX_AGE}`,
  ];
}
export const clearCookies = () => [
  `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
  `${HINT_COOKIE}=; Path=/; Secure; SameSite=Lax; Max-Age=0`,
];

/** Trade a refresh token for a new access token (GitHub App user tokens expire after 8 hours). */
export async function refresh(env: SessionEnv, s: Session): Promise<Session | undefined> {
  if (!s.r || !env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return undefined;
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'designhub-review' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: s.r }),
  });
  const d = (await res.json().catch(() => ({}))) as TokenResponse;
  return d.access_token ? fromToken(d, s.l) : undefined;
}

export interface TokenResponse { access_token?: string; refresh_token?: string; expires_in?: number; error?: string }
export const fromToken = (d: TokenResponse, login: string): Session => ({
  t: d.access_token!, l: login,
  ...(d.refresh_token ? { r: d.refresh_token } : {}),
  ...(d.expires_in ? { e: Date.now() + d.expires_in * 1000 } : {}),
});

/**
 * The current session, refreshed if its token has (nearly) expired. `cookies` is set when the
 * caller must send updated cookies back.
 */
export async function currentSession(req: Request, env: SessionEnv): Promise<{ session?: Session; cookies?: string[] }> {
  const raw = readCookie(req, SESSION_COOKIE);
  if (!raw) return {};
  const s = await unseal(env, raw);
  if (!s) return { cookies: clearCookies() };
  if (s.e && s.e - 60_000 < Date.now()) {
    const next = await refresh(env, s);
    // GitHub refresh tokens work once. Parallel requests near expiry all try, and only the first wins, so a failed refresh
    // keeps the cookie: the winner's response has already replaced it, and clearing it here would sign the person out.
    return next ? { session: next, cookies: await sessionCookies(env, next) } : {};
  }
  return { session: s };
}

/** Requests with side effects must come from our own pages: same Origin plus a header a cross-site form cannot set. */
export function sameOrigin(req: Request): boolean {
  const url = new URL(req.url);
  return req.headers.get('Origin') === url.origin && req.headers.get('X-DesignHub') === '1';
}

export const json = (body: unknown, status = 200, cookies: string[] = []) => {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(JSON.stringify(body), { status, headers: h });
};
