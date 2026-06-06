const test = require('node:test');
const assert = require('node:assert');
const { makeApp, req } = require('./trees.test.js');
const { setCompleted } = require('../lib/completion');

function seedTask(db) {
  const tree = db.prepare("INSERT INTO trees (name) VALUES ('X')").run();
  const task = db
    .prepare("INSERT INTO tasks (tree_id, title) VALUES (?, 'A')")
    .run(tree.lastInsertRowid);
  return { treeId: tree.lastInsertRowid, taskId: task.lastInsertRowid };
}

test('setCompleted blocks completion while a subtask is incomplete', () => {
  const { db } = makeApp();
  const { taskId } = seedTask(db);
  db.prepare("INSERT INTO subtasks (task_id, title) VALUES (?, 'sub')").run(taskId);

  const r = setCompleted(db, taskId, true);

  assert.equal(r.ok, false);
  assert.equal(r.reason, 'subtask_incomplete');
});

test('setCompleted allows completion once every subtask is done', () => {
  const { db } = makeApp();
  const { taskId } = seedTask(db);
  db.prepare("INSERT INTO subtasks (task_id, title, completed) VALUES (?, 's1', 1)").run(taskId);
  db.prepare("INSERT INTO subtasks (task_id, title, completed) VALUES (?, 's2', 1)").run(taskId);

  const r = setCompleted(db, taskId, true);

  assert.equal(r.ok, true);
  assert.deepEqual(r.changed, [taskId]);
});

async function makeTask() {
  const { app } = makeApp();
  const tree = await req(app, 'POST', '/api/trees', { name: 'X' });
  const treeId = tree.body.id;
  const task = await req(app, 'POST', `/api/trees/${treeId}/tasks`, { title: 'A' });
  return { app, treeId, taskId: task.body.id };
}

test('POST creates a subtask that appears in the tree payload', async () => {
  const { app, treeId, taskId } = await makeTask();
  const r = await req(app, 'POST', `/api/tasks/${taskId}/subtasks`, { title: 'step one' });
  assert.equal(r.status, 201);
  assert.equal(r.body.title, 'step one');
  assert.equal(r.body.task_id, taskId);
  assert.equal(r.body.completed, 0);

  const tree = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.equal(tree.body.subtasks.length, 1);
  assert.equal(tree.body.subtasks[0].title, 'step one');
  assert.equal(tree.body.subtasks[0].task_id, taskId);
});

test('POST subtask 404s for a missing task', async () => {
  const { app } = await makeTask();
  const r = await req(app, 'POST', '/api/tasks/9999/subtasks', { title: 'x' });
  assert.equal(r.status, 404);
});

test('POST subtask 400s for a blank title', async () => {
  const { app, taskId } = await makeTask();
  const r = await req(app, 'POST', `/api/tasks/${taskId}/subtasks`, { title: '   ' });
  assert.equal(r.status, 400);
});

test('PATCH subtask renames and toggles completion', async () => {
  const { app, taskId } = await makeTask();
  const sub = (await req(app, 'POST', `/api/tasks/${taskId}/subtasks`, { title: 'old' })).body;

  const renamed = await req(app, 'PATCH', `/api/subtasks/${sub.id}`, { title: 'new' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.title, 'new');

  const toggled = await req(app, 'PATCH', `/api/subtasks/${sub.id}`, { completed: true });
  assert.equal(toggled.status, 200);
  assert.equal(toggled.body.completed, 1);
});

test('PATCH subtask 404s when missing', async () => {
  const { app } = await makeTask();
  const r = await req(app, 'PATCH', '/api/subtasks/9999', { completed: true });
  assert.equal(r.status, 404);
});

test('DELETE removes a subtask, and 404s when missing', async () => {
  const { app, treeId, taskId } = await makeTask();
  const sub = (await req(app, 'POST', `/api/tasks/${taskId}/subtasks`, { title: 's' })).body;

  const del = await req(app, 'DELETE', `/api/subtasks/${sub.id}`);
  assert.equal(del.status, 204);

  const tree = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.equal(tree.body.subtasks.length, 0);

  const again = await req(app, 'DELETE', `/api/subtasks/${sub.id}`);
  assert.equal(again.status, 404);
});

test('deleting a task cascades to its subtasks', async () => {
  const { app, treeId, taskId } = await makeTask();
  await req(app, 'POST', `/api/tasks/${taskId}/subtasks`, { title: 's' });
  await req(app, 'DELETE', `/api/tasks/${taskId}`);

  const tree = await req(app, 'GET', `/api/trees/${treeId}/tasks`);
  assert.equal(tree.body.subtasks.length, 0);
});

test('PATCH task completion is gated by subtasks end-to-end', async () => {
  const { app, taskId } = await makeTask();
  const sub = (await req(app, 'POST', `/api/tasks/${taskId}/subtasks`, { title: 's' })).body;

  const blocked = await req(app, 'PATCH', `/api/tasks/${taskId}`, { completed: true });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, 'subtask_incomplete');

  await req(app, 'PATCH', `/api/subtasks/${sub.id}`, { completed: true });
  const ok = await req(app, 'PATCH', `/api/tasks/${taskId}`, { completed: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.completed, 1);
});
