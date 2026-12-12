import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { fakeD1 } from '../../review/test/fake-d1';
import { backup, backupKey, pruneBackups, sqlValue } from '../src/backup';
import worker from '../src/index';

function fakeR2() {
  const objects = new Map<string, { body: ArrayBuffer; meta?: R2PutOptions }>();
  const bucket = {
    put: async (key: string, body: ArrayBuffer, meta?: R2PutOptions) => { objects.set(key, { body, meta }); },
    list: async ({ prefix = '', cursor }: R2ListOptions = {}) => {
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = keys.slice(start, start + 2);
      const truncated = start + 2 < keys.length;
      return { objects: page.map((key) => ({ key })), truncated, cursor: truncated ? String(start + 2) : undefined };
    },
    delete: async (keys: string | string[]) => { for (const k of [keys].flat()) objects.delete(k); },
  };
  return { bucket: bucket as unknown as R2Bucket, objects };
}

const gunzip = (buf: ArrayBuffer) => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
const NOW = Date.parse('2026-12-12T03:00:00Z');

describe('D1 backups', () => {
  it('writes literals SQLite reads back exactly', () => {
    expect(sqlValue(null)).toBe('NULL');
    expect(sqlValue(42)).toBe('42');
    expect(sqlValue("it's")).toBe("'it''s'");
    expect(sqlValue([0, 255])).toBe("X'00ff'");
    expect(sqlValue(new Uint8Array([1, 2]))).toBe("X'0102'");
  });

  it('saves a gzipped SQL copy that restores into an empty database', async () => {
    const { d1, rows } = fakeD1();
    await d1.prepare("INSERT INTO webhook_deliveries (delivery_id, event, received_at) VALUES ('a', 'push', '2026-12-11T00:00:00.000Z'), ('b''\"; DROP', 'push', '2026-12-11T00:00:01.000Z')").run();
    await d1.prepare("INSERT INTO dead_letters (delivery_id, event, message, failed_at) VALUES ('c', 'pull_request', 'line one\nline two', '2026-12-11T00:00:00.000Z')").run();
    const { bucket, objects } = fakeR2();

    const key = await backup({ DB: d1, BACKUPS: bucket }, NOW);
    expect(key).toBe('d1/designhub-2026-12-12.sql.gz');
    const saved = objects.get(key!)!;
    expect(saved.meta?.customMetadata).toMatchObject({ rows: '3' });

    const restored = new DatabaseSync(':memory:');
    restored.exec(await gunzip(saved.body));
    const schema = "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name";
    expect(restored.prepare(schema).all()).toEqual(rows(schema));
    expect(restored.prepare('SELECT delivery_id FROM webhook_deliveries ORDER BY delivery_id').all()).toEqual(rows('SELECT delivery_id FROM webhook_deliveries ORDER BY delivery_id'));
    expect(restored.prepare('SELECT message FROM dead_letters').get()).toEqual({ message: 'line one\nline two' });
  });

  it('pages through large tables', async () => {
    const { d1 } = fakeD1();
    const values = Array.from({ length: 1201 }, (_, i) => `('d${i}', 'push', '2026-12-11T00:00:00.000Z')`).join(', ');
    await d1.prepare(`INSERT INTO webhook_deliveries (delivery_id, event, received_at) VALUES ${values}`).run();
    const { bucket, objects } = fakeR2();
    await backup({ DB: d1, BACKUPS: bucket }, NOW);
    const restored = new DatabaseSync(':memory:');
    restored.exec(await gunzip(objects.get(backupKey(NOW))!.body));
    expect(restored.prepare('SELECT count(*) AS n FROM webhook_deliveries').get()).toEqual({ n: 1201 });
  });

  it('keeps 30 days of backups and leaves other files alone', async () => {
    const { bucket, objects } = fakeR2();
    for (const key of ['d1/designhub-2026-11-01.sql.gz', 'd1/designhub-2026-11-12.sql.gz', 'd1/designhub-2026-11-13.sql.gz', 'd1/notes.txt', 'other/designhub-2020-01-01.sql.gz'])
      objects.set(key, { body: new ArrayBuffer(0) });
    expect(await pruneBackups(bucket, NOW)).toBe(2);
    expect([...objects.keys()].sort()).toEqual(['d1/designhub-2026-11-13.sql.gz', 'd1/notes.txt', 'other/designhub-2020-01-01.sql.gz']);
  });

  it('skips quietly without a bucket', async () => {
    const { d1 } = fakeD1();
    expect(await backup({ DB: d1 }, NOW)).toBeNull();
  });

  it('still prunes deliveries when the backup fails, then fails the cron run', async () => {
    const { d1, rows } = fakeD1();
    await d1.prepare("INSERT INTO webhook_deliveries (delivery_id, event, received_at) VALUES ('old', 'push', '2020-01-01T00:00:00.000Z')").run();
    const broken = { put: vi.fn(async () => { throw new Error('R2 down'); }) } as unknown as R2Bucket;
    await expect(worker.scheduled({} as ScheduledController, { DB: d1, BACKUPS: broken }, {} as ExecutionContext)).rejects.toThrow('R2 down');
    expect(rows('SELECT delivery_id FROM webhook_deliveries')).toEqual([]);
  });
});
