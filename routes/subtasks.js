const express = require('express');

function makeRouter(db) {
  const router = express.Router();

  const taskExists = db.prepare('SELECT 1 FROM tasks WHERE id = ?');
  const insertSubtask = db.prepare('INSERT INTO subtasks (task_id, title) VALUES (?, ?)');
  const getSubtask = db.prepare(
    'SELECT id, task_id, title, completed, created_at FROM subtasks WHERE id = ?'
  );
  const updateTitle = db.prepare('UPDATE subtasks SET title = ? WHERE id = ?');
  const updateCompleted = db.prepare('UPDATE subtasks SET completed = ? WHERE id = ?');
  const deleteSubtask = db.prepare('DELETE FROM subtasks WHERE id = ?');

  router.post('/tasks/:id/subtasks', (req, res) => {
    const taskId = Number(req.params.id);
    if (!taskExists.get(taskId)) return res.status(404).json({ error: 'not_found' });
    const { title } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'title_required' });
    }
    const info = insertSubtask.run(taskId, title.trim());
    res.status(201).json(getSubtask.get(info.lastInsertRowid));
  });

  router.patch('/subtasks/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!getSubtask.get(id)) return res.status(404).json({ error: 'not_found' });
    const { title, completed } = req.body || {};
    if (typeof title === 'string' && title.trim()) updateTitle.run(title.trim(), id);
    if (typeof completed === 'boolean') updateCompleted.run(completed ? 1 : 0, id);
    res.json(getSubtask.get(id));
  });

  router.delete('/subtasks/:id', (req, res) => {
    const info = deleteSubtask.run(Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
    res.status(204).end();
  });

  return router;
}

module.exports = { makeRouter };
