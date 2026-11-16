const express = require('express');
const { wouldCreateCycle } = require('../lib/cycles');

function makeRouter(db) {
  const router = express.Router();

  const getTask = db.prepare('SELECT id, tree_id FROM tasks WHERE id = ?');
  const edgesForTree = db.prepare(
    'SELECT p.task_id, p.prereq_task_id FROM prerequisites p JOIN tasks t ON t.id = p.task_id WHERE t.tree_id = ?'
  );
  const insertEdge = db.prepare(
    'INSERT OR IGNORE INTO prerequisites (task_id, prereq_task_id) VALUES (?, ?)'
  );
  const deleteEdge = db.prepare(
    'DELETE FROM prerequisites WHERE task_id = ? AND prereq_task_id = ?'
  );

  router.post('/:id/prereqs', (req, res) => {
    const taskId = Number(req.params.id);
    const { prereq_id } = req.body || {};
    // Must be a real integer. SQLite coerces "5" to 5 when looking the task up
    // and when inserting, but wouldCreateCycle compares ids with ===, so a
    // string id used to slip past the cycle check (including a self-edge).
    if (!Number.isInteger(prereq_id)) {
      return res.status(400).json({ error: 'prereq_id_must_be_integer' });
    }
    const task = getTask.get(taskId);
    const prereq = getTask.get(prereq_id);
    if (!task || !prereq) return res.status(404).json({ error: 'not_found' });
    if (task.tree_id !== prereq.tree_id) {
      return res.status(409).json({ error: 'cross_tree' });
    }
    const edges = edgesForTree.all(task.tree_id);
    if (wouldCreateCycle(edges, taskId, prereq_id)) {
      return res.status(409).json({ error: 'cycle' });
    }
    insertEdge.run(taskId, prereq_id);
    res.status(204).end();
  });

  router.delete('/:id/prereqs/:prereqId', (req, res) => {
    const info = deleteEdge.run(Number(req.params.id), Number(req.params.prereqId));
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
    res.status(204).end();
  });

  return router;
}

module.exports = { makeRouter };
