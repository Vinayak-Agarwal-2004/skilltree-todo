const express = require('express');
const path = require('path');
const { open } = require('./db');

function createApp(db) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));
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
  app.listen(port, () => console.log(`skilltree-todo listening on :${port}`));
}

module.exports = { createApp };
