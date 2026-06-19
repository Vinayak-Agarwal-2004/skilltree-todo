const test = require('node:test');
const assert = require('node:assert');
const { selectDailyVideos, videoWeight } = require('../lib/daily-plan');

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

test('lands closest to the target without overshooting when under is closer', () => {
  // 30s videos, target 100 -> 3 (90s, off by 10) beats 4 (120s, off by 20).
  const picked = selectDailyVideos(pool(10), 100, seeded(3));
  assert.equal(picked.length, 3);
});

test('fills exactly when the target is a multiple of the durations', () => {
  const picked = selectDailyVideos(pool(10), 90, seeded(3));
  assert.equal(picked.length, 3); // 3 * 30 == 90
});

test('overshoots when a single video lands closer to the target', () => {
  // Stopping at 10 is off by 90; adding the 95 (=105) is off by only 5.
  const p = [{ id: 1, duration_seconds: 10 }, { id: 2, duration_seconds: 95 }];
  const picked = selectDailyVideos(p, 100, seeded(2));
  assert.deepEqual([...picked].sort((a, b) => a - b), [1, 2]);
});

test('a video longer than the whole budget is still picked solo', () => {
  const picked = selectDailyVideos([{ id: 1, duration_seconds: 10000 }], 7200, seeded(1));
  assert.deepEqual(picked, [1]);
});

test('videoWeight rises as the due date nears; overdue is strongest', () => {
  const today = '2026-06-19';
  const none = videoWeight({ dueDate: null, today });
  const far = videoWeight({ dueDate: '2026-07-19', today }); // ~30d
  const near = videoWeight({ dueDate: '2026-06-21', today }); // 2d
  const overdue = videoWeight({ dueDate: '2026-06-10', today });
  assert.ok(near > far);
  assert.ok(far >= none);
  assert.ok(overdue >= near);
  assert.equal(none, 1);
});

test('selection favors higher-weight videos', () => {
  // 21 videos of 6000s; target 6000 fits exactly one -> whoever sorts first.
  const p = [{ id: 0, duration_seconds: 6000, weight: 50 }];
  for (let i = 1; i <= 20; i++) p.push({ id: i, duration_seconds: 6000, weight: 1 });
  let heavyFirst = 0;
  const N = 200;
  for (let s = 0; s < N; s++) {
    if (selectDailyVideos(p, 6000, seeded(s))[0] === 0) heavyFirst++;
  }
  assert.ok(heavyFirst > N * 0.5, `heavy picked ${heavyFirst}/${N}`);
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
