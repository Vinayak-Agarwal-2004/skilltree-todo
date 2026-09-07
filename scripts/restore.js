#!/usr/bin/env node
// Restore the SQLite DB from a backup created by scripts/backup.js.
// Usage: node scripts/restore.js <filename-or-date>   (no arg => list backups)
//
// Refuses to run while the server is up (overwriting the file under a live WAL
// connection corrupts data); stop the service first or pass --force.

const path = require('path');
const fs = require('fs');
const net = require('net');
const { DEFAULT_PATH } = require('../db');
const { BACKUP_RE } = require('../lib/backup-rotation');

// Backups default to sitting beside the DB, but the deployed service points
// this at the SSD so a failure of the disk holding the live DB does not take
// the backups with it.
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(path.dirname(DEFAULT_PATH), 'backups');
const PORT = Number(process.env.PORT || 3000);

function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter(n => BACKUP_RE.test(n)).sort();
}

// Exact filename wins; otherwise a unique substring (e.g. a date) match.
function resolve(arg, backups) {
  if (backups.includes(arg)) return arg;
  const matches = backups.filter(n => n.includes(arg));
  return matches.length === 1 ? matches[0] : null;
}

function serverUp(port) {
  return new Promise(resolve => {
    const sock = net.connect({ host: '127.0.0.1', port });
    const done = up => { sock.destroy(); resolve(up); };
    sock.on('connect', () => done(true));
    sock.on('error', () => resolve(false));
    sock.setTimeout(500, () => done(false));
  });
}

async function main() {
  const args = process.argv.slice(2).filter(a => a !== '--force');
  const force = process.argv.includes('--force');
  const backups = listBackups();

  if (!args[0]) {
    console.log(backups.length ? 'Available backups:' : 'No backups found.');
    for (const n of backups) console.log('  ' + n);
    console.log('\nUsage: npm run restore -- <filename-or-date> [--force]');
    return;
  }

  const chosen = resolve(args[0], backups);
  if (!chosen) {
    console.error(`No unique backup matches "${args[0]}". Run with no args to list.`);
    process.exit(1);
  }

  if (!force && (await serverUp(PORT))) {
    console.error(
      `Server appears to be running on :${PORT}. Stop it first:\n` +
      `  sudo systemctl stop skilltree-todo\n` +
      `then re-run, or pass --force to override.`
    );
    process.exit(1);
  }

  fs.copyFileSync(path.join(BACKUP_DIR, chosen), DEFAULT_PATH);
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = DEFAULT_PATH + suffix;
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  }

  console.log(`restored ${chosen} -> ${DEFAULT_PATH}`);
  console.log('start the service again:  sudo systemctl start skilltree-todo');
}

main().catch(err => {
  console.error(`restore failed: ${err.message}`);
  process.exit(1);
});
