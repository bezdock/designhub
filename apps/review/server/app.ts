// Acting as the GitHub App itself (not as the signed-in user): only the app can create its check runs,
// which is what makes an approval attestation impossible for an agent to forge.

export interface AppEnv {
  GITHUB_APP_ID?: string;
  /** The app's private key, PEM (PKCS#1 as GitHub issues it, or PKCS#8). Literal "\n" sequences are accepted. */
  GITHUB_APP_PRIVATE_KEY?: string;
}

export const appConfigured = (env: AppEnv) => !!(env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY);

const b64url = (b: Uint8Array | string) =>
  btoa(typeof b === 'string' ? b : String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function derLen(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  while (n > 0) { out.unshift(n & 0xff); n >>= 8; }
  return [0x80 | out.length, ...out];
}

/** Wrap a PKCS#1 RSAPrivateKey in a PKCS#8 PrivateKeyInfo, which WebCrypto can import. */
export function pkcs1To8(pkcs1: Uint8Array): Uint8Array {
  const algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const version = [0x02, 0x01, 0x00];
  const octet = [0x04, ...derLen(pkcs1.length)];
  const bodyLen = version.length + algo.length + octet.length + pkcs1.length;
  const head = [0x30, ...derLen(bodyLen), ...version, ...algo, ...octet];
  const out = new Uint8Array(head.length + pkcs1.length);
  out.set(head);
  out.set(pkcs1, head.length);
  return out;
}

async function signingKey(pem: string): Promise<CryptoKey> {
  const text = pem.replace(/\\n/g, '\n');
  const body = text.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const pkcs8 = text.includes('BEGIN RSA PRIVATE KEY') ? pkcs1To8(der) : der;
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

/** A 9-minute app JWT (GitHub allows 10). */
export async function appJwt(env: AppEnv, now = Math.floor(Date.now() / 1000)): Promise<string> {
  if (!appConfigured(env)) throw new Error('GitHub App key not configured');
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iat: now - 30, exp: now + 540, iss: env.GITHUB_APP_ID }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await signingKey(env.GITHUB_APP_PRIVATE_KEY!), new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

const tokens = new Map<string, { token: string; until: number }>();

/** Installation token for one repo, cached in the isolate until shortly before it expires. */
export async function installationToken(env: AppEnv, owner: string, repo: string, f: typeof fetch = fetch): Promise<string> {
  const k = `${owner}/${repo}`.toLowerCase();
  const hit = tokens.get(k);
  if (hit && hit.until > Date.now()) return hit.token;
  const jwt = await appJwt(env);
  const h = { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json', 'User-Agent': 'designhub-review' };
  const inst = await f(`https://api.github.com/repos/${owner}/${repo}/installation`, { headers: h });
  if (!inst.ok) throw new Error(`the DesignHub app is not installed on ${owner}/${repo}`);
  const { id } = (await inst.json()) as { id: number };
  const res = await f(`https://api.github.com/app/installations/${id}/access_tokens`, {
    method: 'POST', headers: h, body: JSON.stringify({ repositories: [repo], permissions: { checks: 'write', contents: 'read', pull_requests: 'read' } }),
  });
  if (!res.ok) throw new Error(`installation token: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const t = (await res.json()) as { token: string; expires_at: string };
  tokens.set(k, { token: t.token, until: Date.parse(t.expires_at) - 5 * 60_000 });
  return t.token;
}

let installUrl: { url: string | null; until: number } | undefined;

/** Where a person installs this deploy's GitHub App, from GET /app. Cached for an hour; null when the app key isn't set or GitHub doesn't answer. */
export async function appInstallUrl(env: AppEnv, f: typeof fetch = fetch): Promise<string | null> {
  if (!appConfigured(env)) return null;
  if (installUrl && installUrl.until > Date.now()) return installUrl.url;
  let url: string | null = null;
  try {
    const res = await f('https://api.github.com/app', { headers: { Authorization: `Bearer ${await appJwt(env)}`, Accept: 'application/vnd.github+json', 'User-Agent': 'designhub-review' } });
    const app = res.ok ? ((await res.json()) as { html_url?: string }) : {};
    if (app.html_url?.startsWith('https://github.com/apps/')) url = `${app.html_url}/installations/new`;
  } catch { /* leave it null and try again later */ }
  installUrl = { url, until: Date.now() + (url ? 60 : 5) * 60_000 };
  return url;
}
export const resetInstallUrlCache = () => { installUrl = undefined; };
