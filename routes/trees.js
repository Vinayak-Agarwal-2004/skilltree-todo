const express = require('express');

function makeRouter(db) {
  const router = express.Router();
  const list = db.prepare('SELECT id, name, created_at FROM trees ORDER BY id');
  const insert = db.prepare('INSERT INTO trees (name) VALUES (?)');
  const get = db.prepare('SELECT id, name, created_at FROM trees WHERE id = ?');
  const del = db.prepare('DELETE FROM trees WHERE id = ?');

  router.get('/', (req, res) => res.json(list.all()));

  router.post('/', (req, res) => {
    const { name } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'name_required' });
    }
    const info = insert.run(name.trim());
    res.status(201).json(get.get(info.lastInsertRowid));
  });

  router.delete('/:id', (req, res) => {
    const info = del.run(Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
    res.status(204).end();
  });

  return router;
}

module.exports = { makeRouter };
