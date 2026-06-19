// Pure helper (no DB) for picking a day's random set of videos that sums to
// roughly `targetSeconds`. Kept side-effect-free and rng-injectable so it can
// be unit-tested deterministically, mirroring lib/cycles.js.

// Fisher–Yates shuffle into a new array, drawing from the injected rng.
function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// pool: [{ id, duration_seconds }]. Returns an ordered array of ids whose
// durations accumulate to just over targetSeconds (the crossing video is
// included). Videos with a null/zero/negative duration are skipped. If the
// whole pool is shorter than the target, every usable video is returned.
function selectDailyVideos(pool, targetSeconds, rng = Math.random) {
  const usable = (pool || []).filter(
    v => Number.isFinite(v.duration_seconds) && v.duration_seconds > 0
  );
  const shuffled = shuffle(usable, rng);
  const picked = [];
  let total = 0;
  for (const v of shuffled) {
    picked.push(v.id);
    total += v.duration_seconds;
    if (total >= targetSeconds) break;
  }
  return picked;
}

module.exports = { selectDailyVideos };
