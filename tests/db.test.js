const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { open } = require('../db');

test('open() migrates a pre-existing playlists table (adds due_date/priority) without data loss', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sktdb-'));
  const file = path.join(dir, 'old.db');

  // Simulate an older DB: playlists table without the new columns, plus a row.
  const seed = new Database(file);
  seed.exec(
    'CREATE TABLE playlists (id INTEGER PRIMARY KEY, name TEXT NOT NULL, ' +
      'url TEXT NOT NULL UNIQUE, synced_at TEXT, created_at TEXT)'
  );
  seed.prepare('INSERT INTO playlists (name, url) VALUES (?, ?)').run('Old', 'http://old');
  seed.close();

  const db = open(file);
  const cols = db.prepare('PRAGMA table_info(playlists)').all().map(c => c.name);
  assert.ok(cols.includes('due_date'), 'due_date added');
  assert.ok(cols.includes('priority'), 'priority added');

  const row = db.prepare('SELECT name, priority, due_date FROM playlists WHERE url = ?').get('http://old');
  assert.equal(row.name, 'Old'); // existing data preserved
  assert.equal(row.priority, 'normal'); // default applied to existing rows
  assert.equal(row.due_date, null);
  db.close();

  open(file).close(); // idempotent: re-opening doesn't throw
  fs.rmSync(dir, { recursive: true, force: true });
});
