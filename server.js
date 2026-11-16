const express = require('express');
const path = require('path');
const { open } = require('./db');

function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  // inflate: false refuses compressed request bodies (415) instead of running
  // them through Node's zlib/Brotli decoders. The browser UI never compresses
  // its requests, and this service has no auth, so there is no reason to hand
  // attacker-supplied bytes to a decompressor (see CVE-2026-111497).
  app.use(express.json({ inflate: false }));
  // Only cache in production. The frontend has no build step or content
  // hashing, so caching during local editing would serve stale JS/CSS.
  const staticOpts = process.env.NODE_ENV === 'production' ? { maxAge: '1h' } : {};
  app.use(express.static(path.join(__dirname, 'public'), staticOpts));
  app.locals.db = db;

  app.get('/tree/:id', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'tree.html'));
  });

  app.get('/all', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'all.html'));
  });

  app.get('/videos', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'videos.html'));
  });

  const treesRouter = require('./routes/trees').makeRouter(db);
  app.use('/api/trees', treesRouter);

  const tasksRouter = require('./routes/tasks').makeRouter(db);
  app.use('/api', tasksRouter);

  const prereqsRouter = require('./routes/prereqs').makeRouter(db);
  app.use('/api/tasks', prereqsRouter);

  const subtasksRouter = require('./routes/subtasks').makeRouter(db);
  app.use('/api', subtasksRouter);

  const videosRouter = require('./routes/videos').makeRouter(db);
  app.use('/api', videosRouter);

  // Anything under /api that no router claimed. Without this Express answers
  // with its HTML 404 page, which the frontend's res.json() cannot parse.
  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

  app.use((err, req, res, _next) => {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'internal_error' });
  });

  return app;
}

if (require.main === module) {
  const db = open();
  const app = createApp(db);
  const port = process.env.PORT || 3000;
  // HOST narrows the listener (e.g. 127.0.0.1 behind a reverse proxy). Unset
  // keeps Node's default of every interface, which is what LAN access needs.
  const host = process.env.HOST;
  const onListen = () =>
    console.log(`skilltree-todo listening on ${host || '*'}:${port} (node ${process.version})`);
  const server = host ? app.listen(port, host, onListen) : app.listen(port, onListen);

  // Without this, systemd's SIGTERM kills the process mid-flight and the WAL is
  // never checkpointed -- it grew to 4MB against a 114KB database that way.
  // close() implies a checkpoint, but TRUNCATE also resets the file to zero.
  let closing = false;
  function shutdown(signal) {
    if (closing) return;
    closing = true;
    console.log(`${signal} received, shutting down`);
    server.close(() => {
      try {
        db.pragma('wal_checkpoint(TRUNCATE)');
        db.close();
      } catch (err) {
        console.error('error closing database:', err);
      }
      process.exit(0);
    });
    // Don't let a hung connection block the restart forever.
    setTimeout(() => process.exit(0), 5000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Exit non-zero on an unexpected fault so systemd's Restart= actually fires
  // rather than leaving a half-dead process listening.
  process.on('unhandledRejection', err => {
    console.error('unhandled rejection:', err);
    process.exit(1);
  });
  process.on('uncaughtException', err => {
    console.error('uncaught exception:', err);
    process.exit(1);
  });
}

module.exports = { createApp };
