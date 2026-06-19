const express = require('express');
const { selectDailyVideos, videoWeight } = require('../lib/daily-plan');

const DEFAULT_TARGET_SECONDS = 2 * 60 * 60; // ~2 hours per day
const TYPES = new Set(['courses', 'random']);

// due_date may be null (no deadline) or a YYYY-MM-DD string.
function validDueDate(d) {
  return d === null || /^\d{4}-\d{2}-\d{2}$/.test(d);
}

// Local calendar date as YYYY-MM-DD (the daily set is keyed per local day).
function localDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Average length over videos that actually have a known duration.
function avgDuration(total, counted) {
  return counted > 0 ? Math.round(total / counted) : 0;
}

// `fetchPlaylist`, `rng`, and `targetSeconds` are injectable so tests can run
// without spawning yt-dlp and can control the daily selection.
function makeRouter(db, opts = {}) {
  const {
    fetchPlaylist = require('../lib/youtube').fetchPlaylist,
    rng = Math.random,
    targetSeconds = DEFAULT_TARGET_SECONDS,
  } = opts;

  const router = express.Router();

  const listPlaylists = db.prepare(`
    SELECT p.id, p.name, p.url, p.due_date, p.type, p.synced_at, p.created_at,
           COUNT(v.id) AS video_count,
           COALESCE(SUM(v.duration_seconds), 0) AS total_duration_seconds,
           SUM(CASE WHEN v.duration_seconds IS NOT NULL THEN 1 ELSE 0 END) AS counted,
           SUM(CASE WHEN v.watched = 1 THEN 1 ELSE 0 END) AS watched_count
    FROM playlists p
    LEFT JOIN videos v ON v.playlist_id = p.id
    GROUP BY p.id
    ORDER BY p.id
  `);
  const getPlaylist = db.prepare(
    'SELECT id, name, url, due_date, type, synced_at, created_at FROM playlists WHERE id = ?'
  );
  const getPlaylistByUrl = db.prepare('SELECT id FROM playlists WHERE url = ?');
  const insertPlaylist = db.prepare(
    "INSERT INTO playlists (name, url, due_date, type, synced_at) VALUES (?, ?, ?, ?, datetime('now'))"
  );
  const touchPlaylist = db.prepare(
    "UPDATE playlists SET name = ?, synced_at = datetime('now') WHERE id = ?"
  );
  const setPlaylistName = db.prepare('UPDATE playlists SET name = ? WHERE id = ?');
  const setPlaylistType = db.prepare('UPDATE playlists SET type = ? WHERE id = ?');
  const setPlaylistDue = db.prepare('UPDATE playlists SET due_date = ? WHERE id = ?');
  const delPlaylist = db.prepare('DELETE FROM playlists WHERE id = ?');

  // Upsert keeps the watched flag intact for videos that already exist.
  const upsertVideo = db.prepare(`
    INSERT INTO videos (playlist_id, youtube_id, title, duration_seconds, position)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(youtube_id) DO UPDATE SET
      title = excluded.title,
      duration_seconds = excluded.duration_seconds,
      position = excluded.position
  `);
  const listVideosForPlaylist = db.prepare(`
    SELECT id, youtube_id, title, duration_seconds, position, watched, watched_at
    FROM videos WHERE playlist_id = ? ORDER BY position, id
  `);
  // Eligible videos for the daily draw. Random playlists expose every unwatched
  // video; courses expose only their next in-order unwatched video, so they are
  // followed sequentially.
  const unwatchedPool = db.prepare(`
    SELECT v.id, v.duration_seconds, p.due_date, p.type
    FROM videos v JOIN playlists p ON p.id = v.playlist_id
    WHERE v.watched = 0
      AND (
        p.type != 'courses'
        OR v.id = (
          SELECT v2.id FROM videos v2
          WHERE v2.playlist_id = p.id AND v2.watched = 0
          ORDER BY v2.position, v2.id
          LIMIT 1
        )
      )
  `);
  const getVideo = db.prepare(`
    SELECT id, playlist_id, youtube_id, title, duration_seconds, position, watched, watched_at
    FROM videos WHERE id = ?
  `);
  const setWatched = db.prepare(
    'UPDATE videos SET watched = ?, watched_at = ? WHERE id = ?'
  );

  const picksForDate = db.prepare(
    'SELECT video_id FROM daily_picks WHERE plan_date = ? ORDER BY position'
  );
  const insertPick = db.prepare(
    'INSERT INTO daily_picks (plan_date, video_id, position) VALUES (?, ?, ?)'
  );
  const delPicksForDate = db.prepare('DELETE FROM daily_picks WHERE plan_date = ?');
  const dailyVideos = db.prepare(`
    SELECT v.id, v.youtube_id, v.title, v.duration_seconds,
           v.watched, v.watched_at, p.name AS playlist_name, dp.position
    FROM daily_picks dp
    JOIN videos v ON v.id = dp.video_id
    JOIN playlists p ON p.id = v.playlist_id
    WHERE dp.plan_date = ?
    ORDER BY dp.position
  `);

  // (Re)generate today's pick set from the current unwatched pool, weighting
  // each video by its playlist's priority and due-date urgency.
  const generate = db.transaction(date => {
    delPicksForDate.run(date);
    const pool = unwatchedPool.all().map(v => ({
      id: v.id,
      duration_seconds: v.duration_seconds,
      weight: videoWeight({ dueDate: v.due_date, today: date }),
    }));
    const ids = selectDailyVideos(pool, targetSeconds, rng);
    ids.forEach((id, i) => insertPick.run(date, id, i + 1));
  });

  function dailyResponse(date) {
    const videos = dailyVideos.all(date);
    const total_seconds = videos.reduce((s, v) => s + (v.duration_seconds || 0), 0);
    const watched_count = videos.reduce((n, v) => n + (v.watched ? 1 : 0), 0);
    return { date, target_seconds: targetSeconds, total_seconds, watched_count, videos };
  }

  // --- playlists -----------------------------------------------------------

  router.get('/playlists', (req, res) => {
    res.json(
      listPlaylists.all().map(p => ({
        id: p.id,
        name: p.name,
        url: p.url,
        due_date: p.due_date,
        type: p.type,
        synced_at: p.synced_at,
        created_at: p.created_at,
        video_count: p.video_count,
        total_duration_seconds: p.total_duration_seconds,
        avg_duration_seconds: avgDuration(p.total_duration_seconds, p.counted),
        watched_count: p.watched_count || 0,
      }))
    );
  });

  router.post('/playlists', async (req, res, next) => {
    const { url, type = 'random' } = req.body || {};
    if (typeof url !== 'string' || !url.trim()) {
      return res.status(400).json({ error: 'url_required' });
    }
    if (!TYPES.has(type)) {
      return res.status(400).json({ error: 'type_invalid' });
    }
    const due_date = req.body.due_date ? req.body.due_date : null;
    if (!validDueDate(due_date)) {
      return res.status(400).json({ error: 'due_date_invalid' });
    }
    const clean = url.trim();
    if (getPlaylistByUrl.get(clean)) {
      return res.status(409).json({ error: 'playlist_exists' });
    }
    let parsed;
    try {
      parsed = await fetchPlaylist(clean);
    } catch (err) {
      return next(err); // 503 yt-dlp missing / 502 fetch failure handled centrally
    }
    const create = db.transaction(() => {
      const info = insertPlaylist.run(parsed.name, clean, due_date, type);
      const pid = info.lastInsertRowid;
      for (const e of parsed.entries) {
        upsertVideo.run(pid, e.youtube_id, e.title, e.duration_seconds, e.position);
      }
      return getPlaylist.get(pid);
    });
    res.status(201).json(create());
  });

  router.post('/playlists/:id/sync', async (req, res, next) => {
    const id = Number(req.params.id);
    const playlist = getPlaylist.get(id);
    if (!playlist) return res.status(404).json({ error: 'not_found' });
    let parsed;
    try {
      parsed = await fetchPlaylist(playlist.url);
    } catch (err) {
      return next(err);
    }
    const sync = db.transaction(() => {
      touchPlaylist.run(parsed.name, id);
      for (const e of parsed.entries) {
        upsertVideo.run(id, e.youtube_id, e.title, e.duration_seconds, e.position);
      }
      return getPlaylist.get(id);
    });
    res.json(sync());
  });

  router.get('/playlists/:id/videos', (req, res) => {
    const id = Number(req.params.id);
    if (!getPlaylist.get(id)) return res.status(404).json({ error: 'not_found' });
    res.json(listVideosForPlaylist.all(id));
  });

  // Edit a playlist's characteristics (name / type / due date). Each field is
  // optional; due_date can be cleared by sending null or "".
  router.patch('/playlists/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!getPlaylist.get(id)) return res.status(404).json({ error: 'not_found' });
    const body = req.body || {};

    let name;
    if ('name' in body) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        return res.status(400).json({ error: 'name_invalid' });
      }
      name = body.name.trim();
    }
    if ('type' in body && !TYPES.has(body.type)) {
      return res.status(400).json({ error: 'type_invalid' });
    }
    let due;
    if ('due_date' in body) {
      due = body.due_date ? body.due_date : null;
      if (!validDueDate(due)) return res.status(400).json({ error: 'due_date_invalid' });
    }

    const tx = db.transaction(() => {
      if (name !== undefined) setPlaylistName.run(name, id);
      if ('type' in body) setPlaylistType.run(body.type, id);
      if ('due_date' in body) setPlaylistDue.run(due, id);
    });
    tx();
    res.json(getPlaylist.get(id));
  });

  router.delete('/playlists/:id', (req, res) => {
    const info = delPlaylist.run(Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
    res.status(204).end();
  });

  // --- daily set -----------------------------------------------------------

  router.get('/daily', (req, res) => {
    const date = localDate();
    if (picksForDate.all(date).length === 0) generate(date);
    res.json(dailyResponse(date));
  });

  router.post('/daily/reshuffle', (req, res) => {
    const date = localDate();
    generate(date);
    res.json(dailyResponse(date));
  });

  // --- videos --------------------------------------------------------------

  router.patch('/videos/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!getVideo.get(id)) return res.status(404).json({ error: 'not_found' });
    const { watched } = req.body || {};
    if (typeof watched !== 'boolean') {
      return res.status(400).json({ error: 'watched_must_be_boolean' });
    }
    setWatched.run(watched ? 1 : 0, watched ? new Date().toISOString() : null, id);
    res.json(getVideo.get(id));
  });

  return router;
}

module.exports = { makeRouter };
