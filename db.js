const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DEFAULT_PATH = path.join(__dirname, 'data', 'skilltree.db');

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS trees (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS tasks (
     id INTEGER PRIMARY KEY,
     tree_id INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
     title TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     completed INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS prerequisites (
     task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
     prereq_task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
     PRIMARY KEY (task_id, prereq_task_id)
   )`,
  `CREATE TABLE IF NOT EXISTS subtasks (
     id INTEGER PRIMARY KEY,
     task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
     title TEXT NOT NULL,
     completed INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  // Video watcher: YouTube playlists, their videos, and the per-day pick set.
  `CREATE TABLE IF NOT EXISTS playlists (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     url TEXT NOT NULL UNIQUE,
     due_date TEXT,
     type TEXT NOT NULL DEFAULT 'random',
     priority TEXT NOT NULL DEFAULT 'normal',
     synced_at TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS videos (
     id INTEGER PRIMARY KEY,
     playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
     youtube_id TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL DEFAULT '',
     duration_seconds INTEGER,
     position INTEGER,
     watched INTEGER NOT NULL DEFAULT 0,
     watched_at TEXT,
     added_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS daily_picks (
     plan_date TEXT NOT NULL,
     video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
     position INTEGER,
     PRIMARY KEY (plan_date, video_id)
   )`,
  // Indexes for the columns the hot queries join and filter on. Nothing above
  // declares an index beyond its primary key, so these lookups are full scans
  // without them. Note prerequisites' PK is (task_id, prereq_task_id), which
  // cannot serve a lookup by prereq_task_id alone -- that is the cascade path
  // in lib/completion.js#setCompleted.
  `CREATE INDEX IF NOT EXISTS idx_tasks_tree ON tasks(tree_id)`,
  `CREATE INDEX IF NOT EXISTS idx_prereqs_prereq ON prerequisites(prereq_task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_subtasks_task ON subtasks(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_videos_playlist ON videos(playlist_id, watched)`,
];

// Additive, idempotent column adds for databases created before a column
// existed. CREATE TABLE IF NOT EXISTS never alters an existing table, so new
// columns on already-created tables must be added here. Non-destructive.
const MIGRATIONS = [
  ['playlists', 'due_date', 'TEXT'],
  // priority is retired in favor of type; the column is kept (dormant) so older
  // databases aren't rewritten.
  ['playlists', 'priority', "TEXT NOT NULL DEFAULT 'normal'"],
  ['playlists', 'type', "TEXT NOT NULL DEFAULT 'random'"],
];

function ensureColumn(db, table, column, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  }
}

function open(dbPath = DEFAULT_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // Without a busy_timeout a write that collides with the backup script's
  // second connection throws SQLITE_BUSY immediately instead of retrying.
  db.pragma('busy_timeout = 5000');
  // NORMAL is the documented-safe pairing with WAL: durable across process
  // crashes, and only at risk from an OS-level crash. Far fewer fsyncs.
  db.pragma('synchronous = NORMAL');
  for (const stmt of SCHEMA) db.prepare(stmt).run();
  for (const [table, column, def] of MIGRATIONS) ensureColumn(db, table, column, def);
  return db;
}

module.exports = { open, DEFAULT_PATH };
