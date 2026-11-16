const express = require('express');
const { setCompleted } = require('../lib/completion');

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
  const subtasksForTree = db.prepare(`
    SELECT s.id, s.task_id, s.title, s.completed, s.created_at
    FROM subtasks s
    JOIN tasks t ON t.id = s.task_id
    WHERE t.tree_id = ?
    ORDER BY s.task_id, s.id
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
  const updateTitle = db.prepare('UPDATE tasks SET title = ? WHERE id = ?');
  const updateDesc = db.prepare('UPDATE tasks SET description = ? WHERE id = ?');
  const deleteTask = db.prepare('DELETE FROM tasks WHERE id = ?');

  router.get('/trees/:id/tasks', (req, res) => {
    const treeId = Number(req.params.id);
    if (!treeExists.get(treeId)) return res.status(404).json({ error: 'not_found' });
    res.json({
      tasks: tasksForTree.all(treeId),
      edges: edgesForTree.all(treeId),
      subtasks: subtasksForTree.all(treeId),
    });
  });

  router.post('/trees/:id/tasks', (req, res) => {
    const treeId = Number(req.params.id);
    if (!treeExists.get(treeId)) return res.status(404).json({ error: 'not_found' });
    const { title, description = '', prereq_ids = [] } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'title_required' });
    }
    if (typeof description !== 'string') {
      return res.status(400).json({ error: 'description_must_be_string' });
    }
    if (!Array.isArray(prereq_ids)) {
      return res.status(400).json({ error: 'prereq_ids_must_be_array' });
    }
    // Ids must be real integers: anything else either makes the driver throw
    // (objects bind as named parameters) or is silently coerced by SQLite.
    if (!prereq_ids.every(Number.isInteger)) {
      return res.status(400).json({ error: 'prereq_ids_must_be_integers' });
    }
    // A repeated id would hit the edge table's primary key and 500.
    const prereqIds = [...new Set(prereq_ids)];
    for (const pid of prereqIds) {
      const row = taskTreeId.get(pid);
      if (!row || row.tree_id !== treeId) {
        return res.status(409).json({ error: 'prereq_wrong_tree' });
      }
    }
    const create = db.transaction(() => {
      const info = insertTask.run(treeId, title.trim(), description);
      for (const pid of prereqIds) insertPrereq.run(info.lastInsertRowid, pid);
      return getTask.get(info.lastInsertRowid);
    });
    res.status(201).json(create());
  });

  router.patch('/tasks/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = getTask.get(id);
    if (!existing) return res.status(404).json({ error: 'not_found' });
    const { title, description, completed } = req.body || {};
    const tx = db.transaction(() => {
      if (typeof title === 'string' && title.trim()) updateTitle.run(title.trim(), id);
      if (typeof description === 'string') updateDesc.run(description, id);
      if (typeof completed === 'boolean') {
        const r = setCompleted(db, id, completed);
        if (!r.ok) throw Object.assign(new Error(r.reason), { status: 409 });
        return r.changed;
      }
      return [];
    });
    let changed;
    try {
      changed = tx();
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      throw err;
    }
    // `changed` carries every id the uncomplete cascade reset, so the client can
    // patch those nodes locally instead of refetching the whole tree.
    res.json({ ...getTask.get(id), changed });
  });

  router.delete('/tasks/:id', (req, res) => {
    const info = deleteTask.run(Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
    res.status(204).end();
  });

  return router;
}

module.exports = { makeRouter };
