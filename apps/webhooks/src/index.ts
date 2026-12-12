// Consumes the webhook queue that /api/webhooks/github fills. See wrangler.jsonc for retries and the dead-letter queue.
import { deadLetter, type EventsEnv, processEvent, type WebhookMessage } from '../../review/server/events';
import { logEvent, redact } from '../../review/server/log';
import { backup, type BackupEnv } from './backup';

export interface Env extends EventsEnv, BackupEnv { DB: D1Database }

export const DLQ = 'designhub-webhooks-dlq';
const RETENTION_DAYS = 30;

/** Seconds before the next try: 10, 20, 40, ... capped at 5 minutes. */
export const backoff = (attempts: number) => Math.min(300, 10 * 2 ** Math.max(0, attempts - 1));

const isMessage = (v: unknown): v is WebhookMessage =>
  !!v && typeof v === 'object' && typeof (v as WebhookMessage).delivery === 'string' && typeof (v as WebhookMessage).event === 'string';

export async function handleBatch(batch: MessageBatch<unknown>, env: Env): Promise<void> {
  const dead = batch.queue === DLQ;
  for (const msg of batch.messages) {
    const body = msg.body;
    if (!isMessage(body)) {
      logEvent({ level: 'error', errorCode: 'webhook_bad_message', queue: batch.queue });
      msg.ack();
      continue;
    }
    const fields = { event: body.event, delivery: body.delivery, attempts: msg.attempts };
    try {
      if (dead) {
        await deadLetter(env, body);
        logEvent({ level: 'error', errorCode: 'webhook_dead_letter', ...fields });
      } else {
        await processEvent(env, body);
        logEvent({ level: 'info', route: 'queue', ...fields });
      }
      msg.ack();
    } catch (e) {
      logEvent({ level: 'warn', errorCode: dead ? 'webhook_dead_letter_failed' : 'webhook_retry', ...fields, detail: redact(e instanceof Error ? e.message : e) });
      msg.retry({ delaySeconds: backoff(msg.attempts) });
    }
  }
}

export async function prune(env: Env, now = Date.now()): Promise<void> {
  const cutoff = new Date(now - RETENTION_DAYS * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM webhook_deliveries WHERE received_at < ?').bind(cutoff),
    env.DB.prepare('DELETE FROM design_pushes WHERE pushed_at < ?').bind(cutoff),
  ]);
}

export default {
  queue: handleBatch,
  // Back up first, so the copy still holds the rows that prune() removes. If the backup fails, pruning still runs,
  // then the run fails so it shows in the Worker's cron history.
  scheduled: async (_controller: ScheduledController, env: Env) => {
    const saved = await backup(env).then(() => null, (e: unknown) => e);
    await prune(env);
    if (saved) throw saved;
  },
} satisfies ExportedHandler<Env, unknown>;
