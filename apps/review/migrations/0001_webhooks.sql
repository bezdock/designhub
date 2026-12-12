-- GitHub webhook state. Written by the webhook pipeline (server/events.ts), idempotently, so a replay changes nothing.

-- Each delivery once, with where it got to. Deliveries older than 30 days are pruned by the consumer.
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  delivery_id TEXT PRIMARY KEY,
  event TEXT NOT NULL,
  action TEXT,
  installation_id INTEGER,
  repo TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  status TEXT NOT NULL DEFAULT 'received' -- received | processed | failed
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_received ON webhook_deliveries (received_at);

-- Where the GitHub App is installed.
CREATE TABLE IF NOT EXISTS installations (
  id INTEGER PRIMARY KEY,
  account_login TEXT NOT NULL,
  account_type TEXT NOT NULL,
  repository_selection TEXT,
  suspended_at TEXT,
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);

-- The repositories each installation can reach.
CREATE TABLE IF NOT EXISTS installation_repos (
  installation_id INTEGER NOT NULL,
  repo_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  private INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (installation_id, repo_id)
);

-- Pushes that changed design/, the input to sync in later phases.
CREATE TABLE IF NOT EXISTS design_pushes (
  delivery_id TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  ref TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  changed_paths INTEGER NOT NULL,
  pushed_at TEXT NOT NULL
);

-- Messages that failed every retry. Kept for inspection and manual replay from the admin site.
CREATE TABLE IF NOT EXISTS dead_letters (
  delivery_id TEXT PRIMARY KEY,
  event TEXT NOT NULL,
  message TEXT NOT NULL, -- the slim JSON message, never the raw payload
  failed_at TEXT NOT NULL,
  replayed_at TEXT
);
