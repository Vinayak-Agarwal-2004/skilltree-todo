// setCompleted(db, taskId, value) -> { ok: true, changed: [ids] } or { ok: false, reason }.
function setCompleted(db, taskId, value) {
  const task = db.prepare('SELECT id, completed FROM tasks WHERE id = ?').get(taskId);
  if (!task) return { ok: false, reason: 'not_found' };

  if (value) {
    const blocked = db.prepare(`
      SELECT 1 FROM prerequisites p
      JOIN tasks pt ON pt.id = p.prereq_task_id
      WHERE p.task_id = ? AND pt.completed = 0
      LIMIT 1
    `).get(taskId);
    if (blocked) return { ok: false, reason: 'prereq_incomplete' };
    const incompleteSubtask = db.prepare(
      'SELECT 1 FROM subtasks WHERE task_id = ? AND completed = 0 LIMIT 1'
    ).get(taskId);
    if (incompleteSubtask) return { ok: false, reason: 'subtask_incomplete' };
    db.prepare('UPDATE tasks SET completed = 1 WHERE id = ?').run(taskId);
    return { ok: true, changed: [taskId] };
  }

  // Cascade uncomplete: BFS through dependents.
  const dependentsOf = db.prepare('SELECT task_id FROM prerequisites WHERE prereq_task_id = ?');
  const toReset = new Set();
  const queue = [taskId];
  while (queue.length) {
    const cur = queue.shift();
    if (toReset.has(cur)) continue;
    toReset.add(cur);
    for (const row of dependentsOf.all(cur)) queue.push(row.task_id);
  }
  const ids = [...toReset];
  const tx = db.transaction(() => {
    const stmt = db.prepare('UPDATE tasks SET completed = 0 WHERE id = ?');
    for (const id of ids) stmt.run(id);
  });
  tx();
  return { ok: true, changed: ids };
}

module.exports = { setCompleted };
