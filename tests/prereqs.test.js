const test = require('node:test');
const assert = require('node:assert');
const { makeApp, req } = require('./trees.test.js');

async function setup() {
  const { app } = makeApp();
  const tree = await req(app, 'POST', '/api/trees', { name: 'X' });
  const a = await req(app, 'POST', `/api/trees/${tree.body.id}/tasks`, { title: 'A' });
  const b = await req(app, 'POST', `/api/trees/${tree.body.id}/tasks`, { title: 'B' });
  return { app, treeId: tree.body.id, a: a.body.id, b: b.body.id };
}

test('POST adds a prereq edge', async () => {
  const { app, treeId, a, b } = await setup();
  const r = await req(app, 'POST', `/api/tasks/${b}/prereqs`, { prereq_id: a });
  assert.equal(r.status, 204);
  const all = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.deepEqual(all.body.edges, [{ from: a, to: b }]);
});

test('POST rejects cycle', async () => {
  const { app, a, b } = await setup();
  await req(app, 'POST', `/api/tasks/${b}/prereqs`, { prereq_id: a });
  const r = await req(app, 'POST', `/api/tasks/${a}/prereqs`, { prereq_id: b });
  assert.equal(r.status, 409);
});

test('POST rejects self-edge', async () => {
  const { app, a } = await setup();
  const r = await req(app, 'POST', `/api/tasks/${a}/prereqs`, { prereq_id: a });
  assert.equal(r.status, 409);
});

test('POST rejects cross-tree edge', async () => {
  const { app, a } = await setup();
  const t2 = await req(app, 'POST', '/api/trees', { name: 'other' });
  const c = await req(app, 'POST', `/api/trees/${t2.body.id}/tasks`, { title: 'C' });
  const r = await req(app, 'POST', `/api/tasks/${c.body.id}/prereqs`, { prereq_id: a });
  assert.equal(r.status, 409);
});

test('DELETE removes a prereq edge', async () => {
  const { app, treeId, a, b } = await setup();
  await req(app, 'POST', `/api/tasks/${b}/prereqs`, { prereq_id: a });
  const d = await req(app, 'DELETE', `/api/tasks/${b}/prereqs/${a}`);
  assert.equal(d.status, 204);
  const all = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.deepEqual(all.body.edges, []);
});

// SQLite coerces "1" to 1 for the lookup and the insert, but the cycle walk
// compares ids with ===, so a string id used to sail past it.
test('POST rejects a non-integer prereq_id instead of bypassing the cycle check', async () => {
  const { app, treeId, a, b } = await setup();
  await req(app, 'POST', `/api/tasks/${b}/prereqs`, { prereq_id: a });
  for (const bad of [String(a), String(b), 1.5, null, { id: a }, [a]]) {
    const r = await req(app, 'POST', `/api/tasks/${a}/prereqs`, { prereq_id: bad });
    assert.equal(r.status, 400, `prereq_id ${JSON.stringify(bad)}`);
    assert.equal(r.body.error, 'prereq_id_must_be_integer');
  }
  const missing = await req(app, 'POST', `/api/tasks/${a}/prereqs`, {});
  assert.equal(missing.status, 400);
  const all = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.deepEqual(all.body.edges, [{ from: a, to: b }]);
});
