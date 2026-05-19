const express = require('express');

function makeRouter(db) {
  const router = express.Router();

  const tasksForTree = db.prepare(
    'SELECT id, tree_id, title, description, completed, created_at FROM tasks WHERE tree_id = ? ORDER BY id'
  );
  const edgesForTree = db.prepare(`
    SELECT p.prereq_task_id AS "from", p.task_id AS "to"
    FROM prerequisites p
    JOIN tasks t ON t.id = p.task_id
    WHERE t.tree_id = ?
    ORDER BY p.task_id, p.prereq_task_id
  `);
  const treeExists = db.prepare('SELECT 1 FROM trees WHERE id = ?');
  const taskTreeId = db.prepare('SELECT tree_id FROM tasks WHERE id = ?');
  const insertTask = db.prepare(
    'INSERT INTO tasks (tree_id, title, description) VALUES (?, ?, ?)'
  );
  const insertPrereq = db.prepare(
    'INSERT INTO prerequisites (task_id, prereq_task_id) VALUES (?, ?)'
  );
  const getTask = db.prepare(
    'SELECT id, tree_id, title, description, completed, created_at FROM tasks WHERE id = ?'
  );

  router.get('/trees/:id/tasks', (req, res) => {
    const treeId = Number(req.params.id);
    if (!treeExists.get(treeId)) return res.status(404).json({ error: 'not_found' });
    res.json({ tasks: tasksForTree.all(treeId), edges: edgesForTree.all(treeId) });
  });

  router.post('/trees/:id/tasks', (req, res) => {
    const treeId = Number(req.params.id);
    if (!treeExists.get(treeId)) return res.status(404).json({ error: 'not_found' });
    const { title, description = '', prereq_ids = [] } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'title_required' });
    }
    if (!Array.isArray(prereq_ids)) {
      return res.status(400).json({ error: 'prereq_ids_must_be_array' });
    }
    for (const pid of prereq_ids) {
      const row = taskTreeId.get(pid);
      if (!row || row.tree_id !== treeId) {
        return res.status(409).json({ error: 'prereq_wrong_tree' });
      }
    }
    const create = db.transaction(() => {
      const info = insertTask.run(treeId, title.trim(), String(description));
      for (const pid of prereq_ids) insertPrereq.run(info.lastInsertRowid, pid);
      return getTask.get(info.lastInsertRowid);
    });
    res.status(201).json(create());
  });

  return router;
}

module.exports = { makeRouter };
