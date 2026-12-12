// Daily copy of the D1 database to R2, as gzipped SQL that `wrangler d1 execute --file` loads back.
// Runs from the consumer's daily cron. Skipped when no BACKUPS bucket is bound (self-hosters without R2).
import { logEvent, redact } from '../../review/server/log';

export interface BackupEnv { DB: D1Database; BACKUPS?: R2Bucket }

export const BACKUP_PREFIX = 'd1/';
export const KEEP_DAYS = 30;
const PAGE = 500;
const KEY = /^d1\/designhub-(\d{4}-\d{2}-\d{2})\.sql\.gz$/;

export const backupKey = (now: number) => `${BACKUP_PREFIX}designhub-${new Date(now).toISOString().slice(0, 10)}.sql.gz`;

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** One value as a SQLite literal. D1 returns blobs as arrays of byte values. */
export function sqlValue(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (Array.isArray(v) || v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
    const bytes = Array.isArray(v) ? v : Array.from(new Uint8Array(v instanceof ArrayBuffer ? v : v.buffer, v instanceof ArrayBuffer ? 0 : v.byteOffset, v instanceof ArrayBuffer ? undefined : v.byteLength));
    return `X'${bytes.map((b) => Number(b).toString(16).padStart(2, '0')).join('')}'`;
  }
  return `'${String(v).replaceAll("'", "''")}'`;
}

/** The whole database as SQL: tables with their rows, then indexes, views and triggers. */
export async function dumpSql(db: D1Database): Promise<{ sql: string; tables: number; rows: number }> {
  const { results } = await db.prepare(
    "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' " +
    "ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, name",
  ).all<{ type: string; name: string; sql: string }>();
  const out = ['-- DesignHub D1 backup. Load into an empty database with: wrangler d1 execute <db> --remote --file <this file>', 'PRAGMA defer_foreign_keys = TRUE;'];
  let tables = 0;
  let rows = 0;
  for (const item of results) {
    out.push(`${item.sql};`);
    if (item.type !== 'table') continue;
    tables++;
    for (let offset = 0; ; offset += PAGE) {
      const page = (await db.prepare(`SELECT * FROM ${ident(item.name)} LIMIT ? OFFSET ?`).bind(PAGE, offset).all<Record<string, unknown>>()).results;
      for (const row of page) {
        const cols = Object.keys(row);
        out.push(`INSERT INTO ${ident(item.name)} (${cols.map(ident).join(', ')}) VALUES (${cols.map((c) => sqlValue(row[c])).join(', ')});`);
      }
      rows += page.length;
      if (page.length < PAGE) break;
    }
  }
  return { sql: `${out.join('\n')}\n`, tables, rows };
}

const gzip = (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();

/** Keep the newest KEEP_DAYS daily backups (today included) and delete older ones. Only touches files this job names, never anything else in the bucket. */
export async function pruneBackups(bucket: R2Bucket, now: number): Promise<number> {
  const cutoff = new Date(now - (KEEP_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  const old: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: BACKUP_PREFIX, cursor });
    for (const obj of page.objects) {
      const day = KEY.exec(obj.key)?.[1];
      if (day && day < cutoff) old.push(obj.key);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  for (let i = 0; i < old.length; i += 1000) await bucket.delete(old.slice(i, i + 1000));
  return old.length;
}

export async function backup(env: BackupEnv, now = Date.now()): Promise<string | null> {
  if (!env.BACKUPS) {
    logEvent({ level: 'info', route: 'backup', detail: 'no BACKUPS bucket bound, skipped' });
    return null;
  }
  try {
    const { sql, tables, rows } = await dumpSql(env.DB);
    const body = await gzip(sql);
    const key = backupKey(now);
    await env.BACKUPS.put(key, body, {
      httpMetadata: { contentType: 'application/gzip' },
      customMetadata: { tables: String(tables), rows: String(rows), sqlBytes: String(sql.length) },
    });
    const pruned = await pruneBackups(env.BACKUPS, now);
    logEvent({ level: 'info', route: 'backup', key, tables, rows, bytes: body.byteLength, pruned });
    return key;
  } catch (e) {
    logEvent({ level: 'error', route: 'backup', errorCode: 'backup_failed', detail: redact(e instanceof Error ? e.message : e) });
    throw e;
  }
}
