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

test('PATCH completed returns the ids the cascade changed', async () => {
  const { app } = makeApp();
  const treeId = await makeTree(app);
  const a = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'a' })).body;
  const b = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, {
    title: 'b', prereq_ids: [a.id],
  })).body;
  const c = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, {
    title: 'c', prereq_ids: [b.id],
  })).body;

  // Completing touches only the task itself.
  for (const t of [a, b, c]) {
    const r = await req(app, 'PATCH', `/api/tasks/${t.id}`, { completed: true });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.changed, [t.id]);
  }

  // Uncompleting the root cascades to every transitive dependent. The client
  // relies on this list to patch those nodes without refetching the tree.
  const r = await req(app, 'PATCH', `/api/tasks/${a.id}`, { completed: false });
  assert.equal(r.status, 200);
  assert.deepEqual([...r.body.changed].sort((x, y) => x - y), [a.id, b.id, c.id]);
});

test('PATCH title alone reports no completion changes', async () => {
  const { app } = makeApp();
  const treeId = await makeTree(app);
  const t = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'x' })).body;
  const r = await req(app, 'PATCH', `/api/tasks/${t.id}`, { title: 'renamed' });
  assert.equal(r.status, 200);
  assert.equal(r.body.title, 'renamed');
  assert.deepEqual(r.body.changed, []);
});

test('POST task rejects non-integer prereq_ids and a non-string description', async () => {
  const { app } = makeApp();
  const treeId = await makeTree(app);
  const a = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'a' })).body;
  for (const bad of [[{ id: a.id }], [String(a.id)], [null], [1.5]]) {
    const r = await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'b', prereq_ids: bad });
    assert.equal(r.status, 400, `prereq_ids ${JSON.stringify(bad)}`);
    assert.equal(r.body.error, 'prereq_ids_must_be_integers');
  }
  const r = await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'b', description: { x: 1 } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'description_must_be_string');
  // Nothing above may have left a half-created task behind.
  const all = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.equal(all.body.tasks.length, 1);
});

test('POST task tolerates a repeated prereq id', async () => {
  const { app } = makeApp();
  const treeId = await makeTree(app);
  const a = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'a' })).body;
  const r = await req(app, 'POST', `/api/trees/${treeId}/tasks`, {
    title: 'b',
    prereq_ids: [a.id, a.id],
  });
  assert.equal(r.status, 201);
  const all = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.deepEqual(all.body.edges, [{ from: a.id, to: r.body.id }]);
});
