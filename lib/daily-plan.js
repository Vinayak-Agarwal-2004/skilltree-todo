// Pure helpers (no DB) for picking a day's set of videos. Kept side-effect-free
// and rng-injectable so they can be unit-tested deterministically, mirroring
// lib/cycles.js.

const DUE_HORIZON_DAYS = 14; // due dates further out than this stop adding urgency

// Whole-day number for a YYYY-MM-DD string, in UTC, to avoid timezone drift.
function dayNumber(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

// Relative importance of a video, derived from its playlist's due date — the
// nearer (or more overdue) the deadline, the more likely it is drawn into the
// day's set. `today` is a YYYY-MM-DD string (the plan date). Returns a positive
// number (1 when there is no due date).
function videoWeight({ dueDate = null, today } = {}) {
  const due = dayNumber(dueDate);
  const now = dayNumber(today);
  if (due === null || now === null) return 1;
  const daysLeft = due - now;
  if (daysLeft <= 0) return 8; // due today or overdue — strongest pull
  return Math.min(8, Math.max(1, Math.ceil(DUE_HORIZON_DAYS / daysLeft)));
}

// Weighted random order (Efraimidis–Spirakis): each item gets key rng()^(1/w);
// sorting by key descending yields a random permutation biased toward higher
// weights. With all weights equal this is a uniform shuffle.
function weightedOrder(items, rng) {
  return items
    .map(v => ({ v, key: Math.pow(rng(), 1 / (v.weight > 0 ? v.weight : 1)) }))
    .sort((a, b) => b.key - a.key)
    .map(x => x.v);
}

// pool: [{ id, duration_seconds, weight? }]. Returns an ordered array of ids
// whose total duration lands as close to targetSeconds as possible. Videos are
// drawn in weighted-random order; we add everything that fits under the target,
// then include one boundary video only if overshooting gets strictly closer.
// A single video longer than the whole budget is still picked (solo set), so
// long content never starves. Null/zero/negative durations are skipped.
function selectDailyVideos(pool, targetSeconds, rng = Math.random) {
  const usable = (pool || []).filter(
    v => Number.isFinite(v.duration_seconds) && v.duration_seconds > 0
  );
  const ordered = weightedOrder(usable, rng);

  const picked = [];
  const remaining = [];
  let total = 0;
  for (const v of ordered) {
    if (total + v.duration_seconds <= targetSeconds) {
      picked.push(v);
      total += v.duration_seconds;
    } else {
      remaining.push(v);
    }
  }

  // Consider one overshooting video if it brings the total nearer to target.
  let bestDist = targetSeconds - total; // distance if we stop here (>= 0)
  let boundary = null;
  for (const v of remaining) {
    const dist = Math.abs(total + v.duration_seconds - targetSeconds);
    if (dist < bestDist) {
      bestDist = dist;
      boundary = v;
    }
  }
  if (boundary) picked.push(boundary);

  return picked.map(v => v.id);
}

module.exports = { selectDailyVideos, videoWeight };
