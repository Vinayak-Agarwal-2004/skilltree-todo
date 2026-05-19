const test = require('node:test');
const assert = require('node:assert');
const { makeApp, req } = require('./trees.test.js');

async function chain() {
  const { app } = makeApp();
  const tree = await req(app, 'POST', '/api/trees', { name: 'X' });
  const treeId = tree.body.id;
  const a = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'A' })).body;
  const b = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'B', prereq_ids: [a.id] })).body;
  const c = (await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'C', prereq_ids: [b.id] })).body;
  return { app, treeId, a, b, c };
}

test('PATCH completed=true blocked when prereqs incomplete', async () => {
  const { app, b } = await chain();
  const r = await req(app, 'PATCH', `/api/tasks/${b.id}`, { completed: true });
  assert.equal(r.status, 409);
});

test('PATCH completed=true allowed when prereqs done', async () => {
  const { app, a, b } = await chain();
  await req(app, 'PATCH', `/api/tasks/${a.id}`, { completed: true });
  const r = await req(app, 'PATCH', `/api/tasks/${b.id}`, { completed: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.completed, 1);
});

test('PATCH completed=false cascades to dependents', async () => {
  const { app, treeId, a, b, c } = await chain();
  await req(app, 'PATCH', `/api/tasks/${a.id}`, { completed: true });
  await req(app, 'PATCH', `/api/tasks/${b.id}`, { completed: true });
  await req(app, 'PATCH', `/api/tasks/${c.id}`, { completed: true });
  await req(app, 'PATCH', `/api/tasks/${a.id}`, { completed: false });
  const all = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  for (const t of all.body.tasks) assert.equal(t.completed, 0);
});

test('PATCH title/description independent of completion', async () => {
  const { app, a } = await chain();
  const r = await req(app, 'PATCH', `/api/tasks/${a.id}`, { title: 'A!', description: 'note' });
  assert.equal(r.status, 200);
  assert.equal(r.body.title, 'A!');
  assert.equal(r.body.description, 'note');
});
