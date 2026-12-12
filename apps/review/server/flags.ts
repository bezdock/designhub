// Runtime kill switches, read from the FLAGS KV namespace. Flip one in the Cloudflare dashboard
// (Workers & Pages, KV, designhub-flags, add or edit the key) and every edge location follows within 60 seconds:
// KV caches a read for 30 s and each isolate keeps the result for 30 s more.
//
//   GLOBAL_READ_ONLY        "1" = no writes to GitHub (review submit, check runs, app setup); reading keeps working
//   MAINTENANCE_BANNER      any text = shown as a dismissible banner on every page; delete the key to remove it
//   DISABLE_NEW_SIGNUPS     "1" = new sign-ins are refused; people already signed in stay signed in
//   DISABLE_WEBHOOK_INGEST  "1" = webhooks are acknowledged and dropped (webhooks arrive in Phase 2)
//
// If KV cannot be read, every switch is treated as off, so a KV outage never takes the app down.

export interface FlagsEnv { FLAGS?: KVNamespace }

export interface Flags { readOnly: boolean; banner: string | null; noNewSignins: boolean; noWebhooks: boolean }

export const FLAG_KEYS = ['GLOBAL_READ_ONLY', 'MAINTENANCE_BANNER', 'DISABLE_NEW_SIGNUPS', 'DISABLE_WEBHOOK_INGEST'] as const;
export const ALL_OFF: Flags = Object.freeze({ readOnly: false, banner: null, noNewSignins: false, noWebhooks: false });

const HOLD_MS = 30_000;
let cache: { until: number; flags: Flags } | undefined;
export const resetFlagCache = () => { cache = undefined; };

const on = (v: string | null | undefined) => v != null && /^(1|true|on|yes)$/i.test(v.trim());

export async function readFlags(env?: FlagsEnv, now = Date.now()): Promise<Flags> {
  const kv = env?.FLAGS;
  if (!kv) return ALL_OFF;
  if (cache && cache.until > now) return cache.flags;
  try {
    const [readOnly, banner, signups, webhooks] = await Promise.all(FLAG_KEYS.map((k) => kv.get(k, { cacheTtl: 30 })));
    const text = banner?.trim().slice(0, 280) || null;
    const flags: Flags = { readOnly: on(readOnly), banner: text, noNewSignins: on(signups), noWebhooks: on(webhooks) };
    cache = { until: now + HOLD_MS, flags };
    return flags;
  } catch {
    return cache?.flags ?? ALL_OFF;
  }
}

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);
const WRITE_ROUTES = ['/api/review/submit', '/api/review/check', '/api/setup/convert'];

/** The response a switch forces for this request, or undefined to let it through. */
export function gate(request: Request, flags: Flags): Response | undefined {
  const url = new URL(request.url);
  const path = url.pathname;
  if (flags.noNewSignins && path === '/api/auth/login') {
    return new Response(null, { status: 302, headers: { Location: `${url.origin}/?signin#auth_error=signins_paused`, 'Cache-Control': 'no-store' } });
  }
  if (flags.readOnly && !READS.has(request.method) && (WRITE_ROUTES.includes(path) || path.startsWith('/api/github/'))) {
    return new Response(JSON.stringify({ error: 'DesignHub is read-only for maintenance right now. Your review is kept in this tab; submit it again in a few minutes.', code: 'read_only' }), {
      status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '300' },
    });
  }
  return undefined;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The banner markup the middleware puts at the top of every HTML page. Inline styles use the design tokens; the CSP allows them. */
export const bannerHtml = (text: string) =>
  `<div id="dh-banner" role="status" style="position:sticky;top:0;z-index:50;padding:var(--space-2) var(--space-4);text-align:center;font:var(--type-body);background:var(--color-raised);color:var(--color-ink);border-bottom:1px solid var(--color-line)">${escapeHtml(text)}</div>`;

/** Insert the banner right after <body>. Leaves the page as is when there is no banner or no <body>. */
export async function withBanner(res: Response, text: string | null): Promise<Response> {
  if (!text) return res;
  const html = await res.text();
  const out = html.replace(/<body[^>]*>/i, (m) => m + bannerHtml(text));
  const headers = new Headers(res.headers);
  headers.delete('Content-Length');
  return new Response(out, { status: res.status, statusText: res.statusText, headers });
}
