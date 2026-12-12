// What the webhook pipeline keeps from a GitHub event, and what it does with it.
// Only the fields DesignHub needs travel through the queue and reach D1: never commit messages, author emails or file contents.
// That also keeps every message far below the queue's 128 KB limit.

export interface EventsEnv { DB?: D1Database }

export interface WebhookMessage {
  delivery: string;
  event: string;
  receivedAt: string;
  action?: string;
  installation?: number;
  repo?: string;
  data: Record<string, unknown>;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Paths under design/ that a push changed, from its commits' added, modified and removed lists (GitHub lists up to 3,000 per commit). */
export function designPaths(payload: Obj): string[] {
  const out = new Set<string>();
  for (const c of Array.isArray(payload.commits) ? payload.commits : []) {
    for (const k of ['added', 'modified', 'removed']) {
      const list = obj(c)[k];
      if (Array.isArray(list)) for (const p of list) if (typeof p === 'string' && /(^|\/)design\//.test(p)) out.add(p);
    }
  }
  return [...out];
}

const repoOf = (r: unknown) => ({ id: num(obj(r).id), full_name: str(obj(r).full_name), private: obj(r).private === true });

/** The slim message for one delivery. */
export function slim(event: string, delivery: string, payload: Obj, receivedAt = new Date().toISOString()): WebhookMessage {
  const action = str(payload.action);
  const installation = num(obj(payload.installation).id);
  const repo = str(obj(payload.repository).full_name);
  let data: Obj = {};
  if (event === 'installation') {
    const inst = obj(payload.installation);
    const account = obj(inst.account);
    data = {
      account_login: str(account.login), account_type: str(account.type), repository_selection: str(inst.repository_selection),
      repositories: (Array.isArray(payload.repositories) ? payload.repositories : []).map(repoOf),
    };
  } else if (event === 'installation_repositories') {
    data = {
      added: (Array.isArray(payload.repositories_added) ? payload.repositories_added : []).map(repoOf),
      removed: (Array.isArray(payload.repositories_removed) ? payload.repositories_removed : []).map(repoOf),
    };
  } else if (event === 'push') {
    const paths = designPaths(payload);
    data = { ref: str(payload.ref), after: str(payload.after), default_branch: str(obj(payload.repository).default_branch), design_paths: paths.length };
  } else if (event === 'pull_request') {
    const pr = obj(payload.pull_request);
    data = { number: num(pr.number), head_sha: str(obj(pr.head).sha), merged: pr.merged === true };
  }
  return { delivery, event, receivedAt, ...(action ? { action } : {}), ...(installation ? { installation } : {}), ...(repo ? { repo } : {}), data };
}

const now = () => new Date().toISOString();

/** Apply one message to D1. Safe to run twice: every write is an upsert or INSERT OR IGNORE. */
export async function processEvent(env: EventsEnv, m: WebhookMessage): Promise<void> {
  const db = env.DB;
  if (!db) return;
  const stmts: D1PreparedStatement[] = [
    db.prepare('INSERT OR IGNORE INTO webhook_deliveries (delivery_id, event, action, installation_id, repo, received_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(m.delivery, m.event, m.action ?? null, m.installation ?? null, m.repo ?? null, m.receivedAt),
  ];
  const d = m.data;
  const repos = (v: unknown) => (Array.isArray(v) ? v : []).map(obj).filter((r) => num(r.id) && str(r.full_name));
  const addRepos = (list: Obj[]) => list.map((r) =>
    db.prepare('INSERT INTO installation_repos (installation_id, repo_id, full_name, private) VALUES (?, ?, ?, ?) ON CONFLICT (installation_id, repo_id) DO UPDATE SET full_name = excluded.full_name, private = excluded.private')
      .bind(m.installation, r.id, r.full_name, r.private ? 1 : 0));

  if (m.event === 'installation' && m.installation) {
    const t = now();
    const suspended = m.action === 'suspend' ? t : null;
    const deleted = m.action === 'deleted' ? t : null;
    stmts.push(db.prepare(`INSERT INTO installations (id, account_login, account_type, repository_selection, suspended_at, deleted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET account_login = excluded.account_login, account_type = excluded.account_type,
        repository_selection = COALESCE(excluded.repository_selection, installations.repository_selection),
        suspended_at = CASE WHEN ? IN ('suspend', 'unsuspend') THEN excluded.suspended_at ELSE installations.suspended_at END,
        deleted_at = excluded.deleted_at, updated_at = excluded.updated_at`)
      .bind(m.installation, str(d.account_login) ?? '', str(d.account_type) ?? '', str(d.repository_selection) ?? null, suspended, deleted, t, m.action ?? ''));
    if (m.action === 'deleted') stmts.push(db.prepare('DELETE FROM installation_repos WHERE installation_id = ?').bind(m.installation));
    if (m.action === 'created') stmts.push(...addRepos(repos(d.repositories)));
  } else if (m.event === 'installation_repositories' && m.installation) {
    stmts.push(...addRepos(repos(d.added)));
    for (const r of repos(d.removed)) stmts.push(db.prepare('DELETE FROM installation_repos WHERE installation_id = ? AND repo_id = ?').bind(m.installation, r.id));
  } else if (m.event === 'push' && m.repo && num(d.design_paths) && str(d.ref) && str(d.after)) {
    stmts.push(db.prepare('INSERT OR IGNORE INTO design_pushes (delivery_id, repo, ref, head_sha, changed_paths, pushed_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(m.delivery, m.repo, d.ref, d.after, d.design_paths, m.receivedAt));
  }
  stmts.push(db.prepare("UPDATE webhook_deliveries SET status = 'processed', processed_at = ? WHERE delivery_id = ?").bind(now(), m.delivery));
  await db.batch(stmts);
}

/** Record a message that failed every retry, for the admin site's replay. */
export async function deadLetter(env: EventsEnv, m: WebhookMessage): Promise<void> {
  if (!env.DB) return;
  await env.DB.batch([
    // A replayed delivery that fails again shows up as a fresh dead letter.
    env.DB.prepare(
      'INSERT INTO dead_letters (delivery_id, event, message, failed_at) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT(delivery_id) DO UPDATE SET message = excluded.message, failed_at = excluded.failed_at, replayed_at = NULL',
    ).bind(m.delivery, m.event, JSON.stringify(m), now()),
    env.DB.prepare("UPDATE webhook_deliveries SET status = 'failed' WHERE delivery_id = ?").bind(m.delivery),
  ]);
}
