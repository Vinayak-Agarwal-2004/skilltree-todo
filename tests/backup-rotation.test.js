const { test } = require('node:test');
const assert = require('node:assert');
const { filesToPrune } = require('../lib/backup-rotation');

const names = [
  'skilltree-2026-06-15-0300.db',
  'skilltree-2026-06-16-0300.db',
  'skilltree-2026-06-17-0300.db',
  'skilltree-2026-06-18-0300.db',
];

test('keeps the newest N and prunes the oldest', () => {
  assert.deepStrictEqual(filesToPrune(names, 2), [
    'skilltree-2026-06-15-0300.db',
    'skilltree-2026-06-16-0300.db',
  ]);
});

test('prunes nothing when count is at or below keepN', () => {
  assert.deepStrictEqual(filesToPrune(names, 4), []);
  assert.deepStrictEqual(filesToPrune(names, 10), []);
});

test('sorts unordered input chronologically before pruning', () => {
  const shuffled = [names[3], names[0], names[2], names[1]];
  assert.deepStrictEqual(filesToPrune(shuffled, 1), [
    'skilltree-2026-06-15-0300.db',
    'skilltree-2026-06-16-0300.db',
    'skilltree-2026-06-17-0300.db',
  ]);
});

test('ignores files that are not backups', () => {
  const mixed = [...names, 'skilltree.db', 'notes.txt', '.gitkeep'];
  assert.deepStrictEqual(filesToPrune(mixed, 4), []);
});

test('keepN <= 0 prunes every backup', () => {
  assert.deepStrictEqual(filesToPrune(names, 0).length, 4);
});
