// Returns true if adding edge "task depends on prereq" would create a cycle.
// edges: existing array of { task_id, prereq_task_id }.
function wouldCreateCycle(edges, taskId, prereqId) {
  if (taskId === prereqId) return true;
  // Walk forward from task through its dependents. If we reach prereq,
  // adding task->prereq closes a loop.
  const dependentsOf = new Map();
  for (const e of edges) {
    if (!dependentsOf.has(e.prereq_task_id)) dependentsOf.set(e.prereq_task_id, []);
    dependentsOf.get(e.prereq_task_id).push(e.task_id);
  }
  const stack = [taskId];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (cur === prereqId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const deps = dependentsOf.get(cur) || [];
    for (const d of deps) stack.push(d);
  }
  return false;
}

module.exports = { wouldCreateCycle };
