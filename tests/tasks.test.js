const test = require('node:test');
const assert = require('node:assert');
const { makeApp, req } = require('./trees.test.js');

async function makeTree(app, name = 'T') {
  const r = await req(app, 'POST', '/api/trees', { name });
  return r.body.id;
}

test('GET /api/trees/:id/tasks returns empty for new tree', async () => {
  const { app } = makeApp();
  const treeId = await makeTree(app);
  const r = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { tasks: [], edges: [], subtasks: [] });
});

test('POST creates a root task', async () => {
  const { app } = makeApp();
  const treeId = await makeTree(app);
  const r = await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'Read book' });
  assert.equal(r.status, 201);
  assert.equal(r.body.title, 'Read book');
  assert.equal(r.body.completed, 0);
  assert.equal(r.body.tree_id, treeId);
});

test('POST creates a task with prerequisites', async () => {
  const { app } = makeApp();
  const treeId = await makeTree(app);
  const a = await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'A' });
  const b = await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'B', prereq_ids: [a.body.id] });
  assert.equal(b.status, 201);
  const all = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.equal(all.body.tasks.length, 2);
  assert.deepEqual(all.body.edges, [{ from: a.body.id, to: b.body.id }]);
});

test('POST rejects cross-tree prerequisite', async () => {
  const { app } = makeApp();
  const t1 = await makeTree(app, 'one');
  const t2 = await makeTree(app, 'two');
  const a = await req(app, 'POST', `/api/trees/${t1}/tasks`, { title: 'A' });
  const r = await req(app, 'POST', `/api/trees/${t2}/tasks`, { title: 'B', prereq_ids: [a.body.id] });
  assert.equal(r.status, 409);
});
