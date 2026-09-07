#!/usr/bin/env node
// Create a consistent single-file snapshot of the SQLite DB and prune old ones.
// Uses better-sqlite3's online backup API, which copies a transactionally
// consistent image even while the live server is connected (WAL-safe), so no
// `sqlite3` CLI and no extra dependency are needed.

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const { DEFAULT_PATH } = require('../db');
const { filesToPrune } = require('../lib/backup-rotation');

const KEEP = Number(process.env.BACKUP_KEEP || 14);
// Backups default to sitting beside the DB, but the deployed service points
// this at the SSD so a failure of the disk holding the live DB does not take
// the backups with it.
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(path.dirname(DEFAULT_PATH), 'backups');

function timestamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

async function main() {
  if (!fs.existsSync(DEFAULT_PATH)) {
    throw new Error(`database not found at ${DEFAULT_PATH}`);
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const dest = path.join(BACKUP_DIR, `skilltree-${timestamp()}.db`);

  const db = new Database(DEFAULT_PATH);
  try {
    await db.backup(dest);
  } finally {
    db.close();
  }

  const { size } = fs.statSync(dest);
  console.log(`backup ok: ${dest} (${size} bytes)`);

  for (const name of filesToPrune(fs.readdirSync(BACKUP_DIR), KEEP)) {
    fs.unlinkSync(path.join(BACKUP_DIR, name));
    console.log(`pruned: ${name}`);
  }
}

main().catch(err => {
  console.error(`backup failed: ${err.message}`);
  process.exit(1);
});
