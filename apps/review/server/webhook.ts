// POST /api/webhooks/github: GitHub App webhooks in, acknowledged fast, processed off the request.
//
// 1. The signature (X-Hub-Signature-256) is checked against GITHUB_WEBHOOK_SECRET in constant time (crypto.subtle.verify).
// 2. Each X-GitHub-Delivery is accepted once. D1 is the record (INSERT OR IGNORE), so a redelivery or a replayed request is
//    acknowledged and dropped; without D1 an in-memory set covers the same isolate. KV is not used: its free tier allows
//    about 1,000 writes a day.
// 3. Only a slim message (server/events.ts) goes on the WEBHOOKS queue, if bound. The queue consumer (apps/webhooks) retries
//    with backoff and moves a message that fails 3 times to the dead-letter queue. With no queue bound, the same work runs
//    after the response (waitUntil), without retries.
// 4. GitHub gets 202 as soon as the message is queued, well inside its 10-second timeout.
import { type EventsEnv, processEvent, slim, type WebhookMessage } from './events';
import { type FlagsEnv, readFlags } from './flags';
import { logEvent, redact } from './log';

export interface WebhookEnv extends FlagsEnv, EventsEnv {
  GITHUB_WEBHOOK_SECRET?: string;
  WEBHOOKS?: Queue<WebhookMessage>;
}

/** GitHub caps payloads at 25 MB. */
export const MAX_BODY = 25 * 1024 * 1024;
const EVENTS = new Set(['installation', 'installation_repositories', 'push', 'pull_request']);

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const hexBytes = (hex: string): Uint8Array | undefined => {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return undefined;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};

/** True when header is "sha256=<hex>" and matches HMAC-SHA256(secret, body). The comparison is constant time. */
export async function verifySignature(secret: string, body: Uint8Array, header: string | null): Promise<boolean> {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const sig = hexBytes(header.slice(7));
  if (!sig) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, sig, body);
}

const seen = new Set<string>();
/** True the first time a delivery id arrives. */
async function firstTime(env: WebhookEnv, m: WebhookMessage): Promise<boolean> {
  if (env.DB) {
    try {
      const r = await env.DB.prepare('INSERT OR IGNORE INTO webhook_deliveries (delivery_id, event, action, installation_id, repo, received_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(m.delivery, m.event, m.action ?? null, m.installation ?? null, m.repo ?? null, m.receivedAt).run();
      return (r.meta?.changes ?? 0) > 0;
    } catch (e) {
      // Most likely the migrations haven't been applied yet. Keep accepting webhooks rather than failing GitHub's delivery.
      logEvent({ level: 'error', errorCode: 'webhook_dedupe_unavailable', detail: redact(e instanceof Error ? e.message : e) });
    }
  }
  if (seen.has(m.delivery)) return false;
  if (seen.size > 10_000) seen.clear();
  seen.add(m.delivery);
  return true;
}

export async function ingest(request: Request, env: WebhookEnv, waitUntil: (p: Promise<unknown>) => void = (p) => void p): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const flags = await readFlags(env);
  if (flags.noWebhooks) return reply(202, { status: 'dropped' });
  if (!env.GITHUB_WEBHOOK_SECRET) return reply(503, { error: 'Webhooks are not set up on this install: GITHUB_WEBHOOK_SECRET is missing.' });
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY) return reply(413, { error: 'Payload too large' });
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.byteLength > MAX_BODY) return reply(413, { error: 'Payload too large' });
  if (!(await verifySignature(env.GITHUB_WEBHOOK_SECRET, body, request.headers.get('X-Hub-Signature-256')))) return reply(401, { error: 'Bad signature' });

  const event = request.headers.get('X-GitHub-Event') ?? '';
  const delivery = request.headers.get('X-GitHub-Delivery') ?? '';
  if (!/^[\w-]{1,64}$/.test(event) || !/^[\w-]{1,64}$/.test(delivery)) return reply(400, { error: 'Missing X-GitHub-Event or X-GitHub-Delivery' });
  if (event === 'ping') return reply(200, { status: 'pong' });
  if (!EVENTS.has(event)) return reply(202, { status: 'ignored' });

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'Body is not JSON' });
  }
  const message = slim(event, delivery, payload);
  if (!(await firstTime(env, message))) return reply(202, { status: 'duplicate' });

  if (env.WEBHOOKS) {
    try {
      await env.WEBHOOKS.send(message, { contentType: 'json' });
    } catch (e) {
      // Forget the delivery so GitHub's redelivery is processed instead of dropped as a duplicate.
      seen.delete(delivery);
      await env.DB?.prepare('DELETE FROM webhook_deliveries WHERE delivery_id = ?').bind(delivery).run().catch(() => undefined);
      logEvent({ level: 'error', errorCode: 'webhook_queue_failed', event, delivery, detail: redact(e instanceof Error ? e.message : e) });
      return reply(503, { error: 'Could not queue the event; redeliver it' });
    }
  } else {
    waitUntil(processEvent(env, message).catch((e) => logEvent({
      level: 'error', errorCode: 'webhook_process_failed', event, delivery, detail: redact(e instanceof Error ? e.message : e),
    })));
  }
  return reply(202, { status: 'queued' });
}
