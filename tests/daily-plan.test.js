const test = require('node:test');
const assert = require('node:assert');
const { selectDailyVideos } = require('../lib/daily-plan');

// Deterministic PRNG so selection is reproducible in tests.
function seeded(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pool = n => Array.from({ length: n }, (_, i) => ({ id: i + 1, duration_seconds: 30 }));

test('returns empty for an empty pool', () => {
  assert.deepEqual(selectDailyVideos([], 7200), []);
});

test('skips videos with null/zero/negative durations', () => {
  const p = [
    { id: 1, duration_seconds: null },
    { id: 2, duration_seconds: 30 },
    { id: 3, duration_seconds: 0 },
    { id: 4, duration_seconds: -5 },
    { id: 5, duration_seconds: 30 },
  ];
  const picked = selectDailyVideos(p, 60, seeded(1));
  assert.deepEqual([...picked].sort((a, b) => a - b), [2, 5]);
});

test('returns the whole usable pool when it is shorter than the target', () => {
  const picked = selectDailyVideos(pool(3), 7200, seeded(7));
  assert.equal(picked.length, 3);
});

test('accumulates to just over the target (crossing video included)', () => {
  // 30s videos, target 100 -> needs 4 (120s); 3 (90s) is under.
  const picked = selectDailyVideos(pool(10), 100, seeded(3));
  assert.equal(picked.length, 4);
});

test('is deterministic for a fixed rng', () => {
  const a = selectDailyVideos(pool(20), 300, seeded(42));
  const b = selectDailyVideos(pool(20), 300, seeded(42));
  assert.deepEqual(a, b);
});

test('different seeds can produce different orderings', () => {
  const a = selectDailyVideos(pool(50), 300, seeded(1));
  const b = selectDailyVideos(pool(50), 300, seeded(2));
  // Same length (10 of 30s = 300), but very unlikely to be the same order.
  assert.equal(a.length, b.length);
  assert.notDeepEqual(a, b);
});
