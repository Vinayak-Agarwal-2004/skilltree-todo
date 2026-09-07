// Pure helper for backup rotation, kept separate from scripts/backup.js so it
// can be unit-tested directly (mirrors the lib/ convention).

const BACKUP_RE = /^skilltree-.*\.db$/;

// Given a list of filenames (any order) and how many to keep, return the names
// that should be deleted: the oldest ones beyond the newest `keepN`. Backup
// names embed a zero-padded timestamp, so lexicographic sort == chronological.
function filesToPrune(names, keepN) {
  const sorted = names.filter(n => BACKUP_RE.test(n)).sort();
  if (keepN <= 0) return sorted;
  return sorted.slice(0, Math.max(0, sorted.length - keepN));
}

module.exports = { filesToPrune, BACKUP_RE };
