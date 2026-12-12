import { describe, expect, it, vi } from 'vitest';
import { slim } from '../../review/server/events';
import { fakeD1 } from '../../review/test/fake-d1';
import { backoff, DLQ, handleBatch, prune } from '../src/index';

const message = (body: unknown, attempts = 1) => ({ body, attempts, ack: vi.fn(), retry: vi.fn() });
const batch = (queue: string, messages: ReturnType<typeof message>[]) => ({ queue, messages }) as unknown as MessageBatch<unknown>;
const ev = slim('push', 'p1', { ref: 'refs/heads/main', after: 'b'.repeat(40), repository: { full_name: 'acme/site' }, commits: [{ added: ['design/a.json'] }] });

describe('queue consumer', () => {
  it('processes and acks', async () => {
    const { d1, rows } = fakeD1();
    const m = message(ev);
    await handleBatch(batch('designhub-webhooks', [m]), { DB: d1 });
    expect(m.ack).toHaveBeenCalled();
    expect(rows('SELECT status FROM webhook_deliveries')).toEqual([{ status: 'processed' }]);
  });

  it('retries with growing delays when processing fails', async () => {
    const failing = { batch: async () => { throw new Error('D1 down'); }, prepare: () => ({ bind: () => ({}) }) } as unknown as D1Database;
    const m = message(ev, 3);
    await handleBatch(batch('designhub-webhooks', [m]), { DB: failing });
    expect(m.retry).toHaveBeenCalledWith({ delaySeconds: 40 });
    expect([1, 2, 3, 10].map(backoff)).toEqual([10, 20, 40, 300]);
  });

  it('records dead letters for replay', async () => {
    const { d1, rows } = fakeD1();
    const m = message(ev, 4);
    await handleBatch(batch(DLQ, [m]), { DB: d1 });
    expect(m.ack).toHaveBeenCalled();
    expect(rows('SELECT delivery_id, event FROM dead_letters')).toEqual([{ delivery_id: 'p1', event: 'push' }]);
  });

  it('shows a replayed delivery that fails again as a fresh dead letter', async () => {
    const { d1, rows } = fakeD1();
    await handleBatch(batch(DLQ, [message(ev, 4)]), { DB: d1 });
    await d1.prepare("UPDATE dead_letters SET replayed_at = '2026-12-12T00:00:00.000Z', failed_at = '2026-12-11T00:00:00.000Z'").run();
    await handleBatch(batch(DLQ, [message(ev, 4)]), { DB: d1 });
    const [row] = rows('SELECT replayed_at, failed_at FROM dead_letters') as { replayed_at: string | null; failed_at: string }[];
    expect(row.replayed_at).toBeNull();
    expect(row.failed_at > '2026-12-11T00:00:00.000Z').toBe(true);
  });

  it('acks messages it cannot read instead of retrying them', async () => {
    const { d1 } = fakeD1();
    const m = message({ nope: true });
    await handleBatch(batch('designhub-webhooks', [m]), { DB: d1 });
    expect(m.ack).toHaveBeenCalled();
    expect(m.retry).not.toHaveBeenCalled();
  });

  it('prunes deliveries older than 30 days', async () => {
    const { d1, rows } = fakeD1();
    await d1.prepare("INSERT INTO webhook_deliveries (delivery_id, event, received_at) VALUES ('old', 'push', '2026-01-01T00:00:00.000Z'), ('new', 'push', '2026-12-10T00:00:00.000Z')").run();
    await prune({ DB: d1 }, Date.parse('2026-12-12T00:00:00Z'));
    expect(rows('SELECT delivery_id FROM webhook_deliveries')).toEqual([{ delivery_id: 'new' }]);
  });
});
