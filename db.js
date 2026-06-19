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
];

function open(dbPath = DEFAULT_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  for (const stmt of SCHEMA) db.prepare(stmt).run();
  return db;
}

module.exports = { open, DEFAULT_PATH };
