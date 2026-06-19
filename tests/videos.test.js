const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { open } = require('../db');
const { makeRouter } = require('../routes/videos');
const { req } = require('./trees.test.js');

// A minimal app over the videos router with an injectable (fake) fetchPlaylist,
// so tests never spawn yt-dlp or touch the network.
function makeVideoApp(opts = {}) {
  const db = open(':memory:');
  const app = express();
  app.use(express.json());
  app.use('/api', makeRouter(db, opts));
  app.use((err, _req, res, _next) => {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'internal_error' });
  });
  return { db, app };
}

function playlist(name, durations) {
  return {
    name,
    entries: durations.map((d, i) => ({
      youtube_id: `${name}-${i}`,
      title: `${name} #${i}`,
      duration_seconds: d,
      position: i + 1,
    })),
  };
}

test('POST /api/playlists parses and stores a playlist with derived stats', async () => {
  const data = playlist('Algs', [60, 120, null]);
  const { app } = makeVideoApp({ fetchPlaylist: async () => data });

  const create = await req(app, 'POST', '/api/playlists', { url: 'http://x' });
  assert.equal(create.status, 201);
  assert.equal(create.body.name, 'Algs');

  const list = await req(app, 'GET', '/api/playlists');
  assert.equal(list.body.length, 1);
  const p = list.body[0];
  assert.equal(p.video_count, 3);
  assert.equal(p.total_duration_seconds, 180);
  assert.equal(p.avg_duration_seconds, 90); // averaged over the 2 known durations
  assert.equal(p.watched_count, 0);
});

test('POST /api/playlists rejects a missing url and a duplicate url', async () => {
  const { app } = makeVideoApp({ fetchPlaylist: async () => playlist('A', [10]) });
  const missing = await req(app, 'POST', '/api/playlists', {});
  assert.equal(missing.status, 400);

  await req(app, 'POST', '/api/playlists', { url: 'http://dup' });
  const dup = await req(app, 'POST', '/api/playlists', { url: 'http://dup' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'playlist_exists');
});

test('POST /api/playlists rejects non-YouTube and malformed URLs (400, no yt-dlp call)', async () => {
  const { app } = makeVideoApp(); // real fetchPlaylist -> real URL validation
  for (const url of ['not a url', 'ftp://youtube.com/x', 'http://evil.com/playlist', '--exec=touch x']) {
    const r = await req(app, 'POST', '/api/playlists', { url });
    assert.equal(r.status, 400);
  }
});

test('POST /api/playlists surfaces a 503 when yt-dlp is unavailable', async () => {
  const { app } = makeVideoApp({
    fetchPlaylist: async () => {
      throw Object.assign(new Error('yt-dlp not installed'), { status: 503 });
    },
  });
  const r = await req(app, 'POST', '/api/playlists', { url: 'http://x' });
  assert.equal(r.status, 503);
});

test('GET /api/daily generates a ~target set and persists it across reloads', async () => {
  const { app } = makeVideoApp({
    fetchPlaylist: async () => playlist('P', [60, 60]),
    targetSeconds: 120,
  });
  await req(app, 'POST', '/api/playlists', { url: 'http://x' });

  const first = await req(app, 'GET', '/api/daily');
  assert.equal(first.status, 200);
  assert.equal(first.body.target_seconds, 120);
  assert.equal(first.body.total_seconds, 120);
  assert.equal(first.body.videos.length, 2);

  const ids1 = first.body.videos.map(v => v.id);
  const second = await req(app, 'GET', '/api/daily');
  const ids2 = second.body.videos.map(v => v.id);
  assert.deepEqual(ids1, ids2); // same persisted set, same order
});

test('reshuffle regenerates from the unwatched pool', async () => {
  const { app } = makeVideoApp({
    fetchPlaylist: async () => playlist('P', [60, 60]),
    targetSeconds: 120,
  });
  await req(app, 'POST', '/api/playlists', { url: 'http://x' });

  const daily = await req(app, 'GET', '/api/daily');
  for (const v of daily.body.videos) {
    const w = await req(app, 'PATCH', `/api/videos/${v.id}`, { watched: true });
    assert.equal(w.status, 200);
    assert.equal(w.body.watched, 1);
  }

  const reshuffled = await req(app, 'POST', '/api/daily/reshuffle');
  assert.equal(reshuffled.status, 200);
  assert.equal(reshuffled.body.videos.length, 0); // every video watched -> empty pool
});

test('PATCH /api/videos/:id toggles watched and validates input', async () => {
  const { app } = makeVideoApp({ fetchPlaylist: async () => playlist('P', [60]) });
  const create = await req(app, 'POST', '/api/playlists', { url: 'http://x' });
  const videos = await req(app, 'GET', `/api/playlists/${create.body.id}/videos`);
  const id = videos.body[0].id;

  const on = await req(app, 'PATCH', `/api/videos/${id}`, { watched: true });
  assert.equal(on.body.watched, 1);
  assert.ok(on.body.watched_at);

  const off = await req(app, 'PATCH', `/api/videos/${id}`, { watched: false });
  assert.equal(off.body.watched, 0);
  assert.equal(off.body.watched_at, null);

  const bad = await req(app, 'PATCH', `/api/videos/${id}`, { watched: 'yes' });
  assert.equal(bad.status, 400);

  const missing = await req(app, 'PATCH', '/api/videos/99999', { watched: true });
  assert.equal(missing.status, 404);
});

test('sync upserts video metadata while preserving watched flags', async () => {
  let data = playlist('P', [60, 60]);
  const { app } = makeVideoApp({ fetchPlaylist: async () => data });
  const create = await req(app, 'POST', '/api/playlists', { url: 'http://x' });
  const pid = create.body.id;

  let videos = (await req(app, 'GET', `/api/playlists/${pid}/videos`)).body;
  await req(app, 'PATCH', `/api/videos/${videos[0].id}`, { watched: true });

  // New sync: same first video (updated), unchanged second, plus a new third.
  data = {
    name: 'P2',
    entries: [
      { youtube_id: 'P-0', title: 'updated', duration_seconds: 99, position: 1 },
      { youtube_id: 'P-1', title: 'P #1', duration_seconds: 60, position: 2 },
      { youtube_id: 'P-2', title: 'new', duration_seconds: 30, position: 3 },
    ],
  };
  const sync = await req(app, 'POST', `/api/playlists/${pid}/sync`);
  assert.equal(sync.status, 200);
  assert.equal(sync.body.name, 'P2');

  videos = (await req(app, 'GET', `/api/playlists/${pid}/videos`)).body;
  assert.equal(videos.length, 3);
  const first = videos.find(v => v.youtube_id === 'P-0');
  assert.equal(first.title, 'updated');
  assert.equal(first.duration_seconds, 99);
  assert.equal(first.watched, 1); // preserved across the sync
});
