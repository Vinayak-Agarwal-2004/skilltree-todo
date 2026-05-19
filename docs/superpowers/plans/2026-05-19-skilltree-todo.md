# Skill-Tree Todo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a single-user web app where todos form a DAG of prerequisites; tasks lock until prereqs are complete, and trees are visualized as SVG skill trees.

**Architecture:** Express server with `better-sqlite3` storage exposes a REST API. Two HTML pages served statically: a tree list and a per-tree SVG view. Frontend is vanilla JS — no framework, no build step. Server enforces all integrity rules (completion gate, cascade uncomplete, cycle prevention).

**Tech Stack:** Node.js 20+, Express 4, better-sqlite3, `node:test` for tests, vanilla JS + SVG on the client.

**Spec:** `docs/superpowers/specs/2026-05-19-skilltree-todo-design.md`

---

## File Structure

```
skilltree-todo/
  package.json
  server.js                    Express app + route mounting
  db.js                        SQLite connection, schema, prepared queries
  routes/
    trees.js                   /api/trees endpoints
    tasks.js                   /api/tasks + /api/trees/:id/tasks endpoints
    prereqs.js                 /api/tasks/:id/prereqs endpoints
  lib/
    completion.js              Completion gate + cascade uncomplete logic
    cycles.js                  Cycle detection for prereq edges
  public/
    index.html                 Tree list page
    tree.html                  Single-tree view page
    app.css                    Shared styles
    list.js                    Tree list page logic
    tree.js                    Tree view: fetch, layout, render, interactions
  tests/
    trees.test.js              Trees API tests
    tasks.test.js              Tasks API tests
    prereqs.test.js            Prereqs API tests
    cycles.test.js             Pure cycle-detection tests
    completion.test.js         Completion gate + uncomplete cascade
  data/                        Created at runtime, gitignored
    skilltree.db
```

Each route module owns its endpoints. `lib/completion.js` and `lib/cycles.js` hold the non-trivial rules so they can be tested directly without spinning up Express.

---

### Task 1: Scaffolding

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `server.js`
- Create: `db.js`

- [ ] **Step 1: Init git and package**

Run:

```
cd /home/pi/disk-store/skilltree-todo
git init
npm init -y
npm install express better-sqlite3
```

- [ ] **Step 2: Write `.gitignore`**

```
node_modules/
data/
.DS_Store
```

- [ ] **Step 3: Write `db.js`**

```
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DEFAULT_PATH = path.join(__dirname, 'data', 'skilltree.db');

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS trees (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS tasks (
     id INTEGER PRIMARY KEY,
     tree_id INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
     title TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     completed INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS prerequisites (
     task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
     prereq_task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
     PRIMARY KEY (task_id, prereq_task_id)
   )`,
];

function open(dbPath = DEFAULT_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  for (const stmt of SCHEMA) db.prepare(stmt).run();
  return db;
}

module.exports = { open };
```

- [ ] **Step 4: Write `server.js` skeleton**

```
const express = require('express');
const path = require('path');
const { open } = require('./db');

function createApp(db) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));
  app.locals.db = db;

  app.get('/tree/:id', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'tree.html'));
  });

  // Routes mounted in later tasks.

  app.use((err, req, res, _next) => {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'internal_error' });
  });

  return app;
}

if (require.main === module) {
  const db = open();
  const app = createApp(db);
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`skilltree-todo listening on :${port}`));
}

module.exports = { createApp };
```

- [ ] **Step 5: Add scripts and verify boot**

Edit `package.json` so the `scripts` block reads:

```
"scripts": {
  "start": "node server.js",
  "test": "node --test tests/"
}
```

Run `npm start`. Expected: `skilltree-todo listening on :3000`. Hit Ctrl-C.

- [ ] **Step 6: Commit**

```
git add -A
git commit -m "scaffold express + sqlite skeleton"
```

---

### Task 2: Trees API

**Files:**
- Create: `routes/trees.js`
- Create: `tests/trees.test.js`
- Modify: `server.js`

- [ ] **Step 1: Write failing tests `tests/trees.test.js`**

```
const test = require('node:test');
const assert = require('node:assert');
const { open } = require('../db');
const { createApp } = require('../server');

function makeApp() {
  const db = open(':memory:');
  return { db, app: createApp(db) };
}

async function req(app, method, url, body) {
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  } finally {
    server.close();
  }
}

test('GET /api/trees returns empty array initially', async () => {
  const { app } = makeApp();
  const r = await req(app, 'GET', '/api/trees');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, []);
});

test('POST /api/trees creates a tree', async () => {
  const { app } = makeApp();
  const r = await req(app, 'POST', '/api/trees', { name: 'Learn Rust' });
  assert.equal(r.status, 201);
  assert.equal(r.body.name, 'Learn Rust');
  assert.ok(r.body.id);
});

test('POST /api/trees rejects missing name', async () => {
  const { app } = makeApp();
  const r = await req(app, 'POST', '/api/trees', {});
  assert.equal(r.status, 400);
});

test('DELETE /api/trees/:id removes it', async () => {
  const { app } = makeApp();
  const created = await req(app, 'POST', '/api/trees', { name: 'X' });
  const del = await req(app, 'DELETE', `/api/trees/${created.body.id}`);
  assert.equal(del.status, 204);
  const list = await req(app, 'GET', '/api/trees');
  assert.deepEqual(list.body, []);
});

module.exports = { makeApp, req };
```

- [ ] **Step 2: Run tests, verify they fail**

```
npm test
```

Expected: failures with 404 responses (routes not yet wired).

- [ ] **Step 3: Write `routes/trees.js`**

```
const express = require('express');

function makeRouter(db) {
  const router = express.Router();
  const list = db.prepare('SELECT id, name, created_at FROM trees ORDER BY id');
  const insert = db.prepare('INSERT INTO trees (name) VALUES (?)');
  const get = db.prepare('SELECT id, name, created_at FROM trees WHERE id = ?');
  const del = db.prepare('DELETE FROM trees WHERE id = ?');

  router.get('/', (req, res) => res.json(list.all()));

  router.post('/', (req, res) => {
    const { name } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'name_required' });
    }
    const info = insert.run(name.trim());
    res.status(201).json(get.get(info.lastInsertRowid));
  });

  router.delete('/:id', (req, res) => {
    const info = del.run(Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
    res.status(204).end();
  });

  return router;
}

module.exports = { makeRouter };
```

- [ ] **Step 4: Mount it in `server.js`**

Inside `createApp`, before the error handler, add:

```
const treesRouter = require('./routes/trees').makeRouter(db);
app.use('/api/trees', treesRouter);
```

- [ ] **Step 5: Run tests, verify they pass**

```
npm test
```

Expected: all four trees tests pass.

- [ ] **Step 6: Commit**

```
git add -A
git commit -m "feat(api): trees CRUD"
```

---

### Task 3: Tasks API — read and create

**Files:**
- Create: `routes/tasks.js`
- Create: `tests/tasks.test.js`
- Modify: `server.js`

- [ ] **Step 1: Write failing tests `tests/tasks.test.js`**

```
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
  assert.deepEqual(r.body, { tasks: [], edges: [] });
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
```

- [ ] **Step 2: Run tests, verify they fail**

```
npm test
```

- [ ] **Step 3: Write `routes/tasks.js`**

```
const express = require('express');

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

  router.get('/trees/:id/tasks', (req, res) => {
    const treeId = Number(req.params.id);
    if (!treeExists.get(treeId)) return res.status(404).json({ error: 'not_found' });
    res.json({ tasks: tasksForTree.all(treeId), edges: edgesForTree.all(treeId) });
  });

  router.post('/trees/:id/tasks', (req, res) => {
    const treeId = Number(req.params.id);
    if (!treeExists.get(treeId)) return res.status(404).json({ error: 'not_found' });
    const { title, description = '', prereq_ids = [] } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'title_required' });
    }
    if (!Array.isArray(prereq_ids)) {
      return res.status(400).json({ error: 'prereq_ids_must_be_array' });
    }
    for (const pid of prereq_ids) {
      const row = taskTreeId.get(pid);
      if (!row || row.tree_id !== treeId) {
        return res.status(409).json({ error: 'prereq_wrong_tree' });
      }
    }
    const create = db.transaction(() => {
      const info = insertTask.run(treeId, title.trim(), String(description));
      for (const pid of prereq_ids) insertPrereq.run(info.lastInsertRowid, pid);
      return getTask.get(info.lastInsertRowid);
    });
    res.status(201).json(create());
  });

  return router;
}

module.exports = { makeRouter };
```

- [ ] **Step 4: Mount it in `server.js`**

Inside `createApp`, after the trees mount:

```
const tasksRouter = require('./routes/tasks').makeRouter(db);
app.use('/api', tasksRouter);
```

- [ ] **Step 5: Run tests, verify they pass**

```
npm test
```

- [ ] **Step 6: Commit**

```
git add -A
git commit -m "feat(api): list and create tasks"
```

---

### Task 4: Cycle detection module

**Files:**
- Create: `lib/cycles.js`
- Create: `tests/cycles.test.js`

- [ ] **Step 1: Write failing tests `tests/cycles.test.js`**

```
const test = require('node:test');
const assert = require('node:assert');
const { wouldCreateCycle } = require('../lib/cycles');

test('no cycle on independent nodes', () => {
  assert.equal(wouldCreateCycle([], 2, 1), false);
});

test('detects direct back-edge', () => {
  const edges = [{ task_id: 2, prereq_task_id: 1 }];
  assert.equal(wouldCreateCycle(edges, 1, 2), true);
});

test('detects transitive cycle', () => {
  const edges = [
    { task_id: 2, prereq_task_id: 1 },
    { task_id: 3, prereq_task_id: 2 },
  ];
  assert.equal(wouldCreateCycle(edges, 1, 3), true);
});

test('rejects self-edge', () => {
  assert.equal(wouldCreateCycle([], 1, 1), true);
});
```

- [ ] **Step 2: Run tests, verify they fail**

```
node --test tests/cycles.test.js
```

- [ ] **Step 3: Write `lib/cycles.js`**

```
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
```

- [ ] **Step 4: Run tests, verify they pass**

```
node --test tests/cycles.test.js
```

- [ ] **Step 5: Commit**

```
git add -A
git commit -m "feat(lib): cycle detection for prereq edges"
```

---

### Task 5: Prereqs API

**Files:**
- Create: `routes/prereqs.js`
- Create: `tests/prereqs.test.js`
- Modify: `server.js`

- [ ] **Step 1: Write failing tests `tests/prereqs.test.js`**

```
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
```

- [ ] **Step 2: Run tests, verify they fail**

```
npm test
```

- [ ] **Step 3: Write `routes/prereqs.js`**

```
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
```

- [ ] **Step 4: Mount it in `server.js`**

After the tasks router mount:

```
const prereqsRouter = require('./routes/prereqs').makeRouter(db);
app.use('/api/tasks', prereqsRouter);
```

- [ ] **Step 5: Run tests, verify they pass**

```
npm test
```

- [ ] **Step 6: Commit**

```
git add -A
git commit -m "feat(api): prereq add/remove with cycle detection"
```

---

### Task 6: Completion gate and uncomplete cascade

**Files:**
- Create: `lib/completion.js`
- Create: `tests/completion.test.js`
- Modify: `routes/tasks.js`

- [ ] **Step 1: Write failing tests `tests/completion.test.js`**

```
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
```

- [ ] **Step 2: Run tests, verify they fail**

```
npm test
```

- [ ] **Step 3: Write `lib/completion.js`**

```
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
```

- [ ] **Step 4: Add PATCH and DELETE handlers to `routes/tasks.js`**

Inside `makeRouter(db)`, before `return router`, add:

```
const { setCompleted } = require('../lib/completion');
const updateTitle = db.prepare('UPDATE tasks SET title = ? WHERE id = ?');
const updateDesc = db.prepare('UPDATE tasks SET description = ? WHERE id = ?');
const deleteTask = db.prepare('DELETE FROM tasks WHERE id = ?');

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
    }
  });
  try {
    tx();
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    throw err;
  }
  res.json(getTask.get(id));
});

router.delete('/tasks/:id', (req, res) => {
  const info = deleteTask.run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: 'not_found' });
  res.status(204).end();
});
```

Hoist `require('../lib/completion')` to the top of the file if you prefer.

- [ ] **Step 5: Run tests, verify they pass**

```
npm test
```

- [ ] **Step 6: Commit**

```
git add -A
git commit -m "feat(api): completion gate + cascade uncomplete + patch/delete"
```

---

### Task 7: Tree list page

**Files:**
- Create: `public/index.html`
- Create: `public/app.css`
- Create: `public/list.js`

- [ ] **Step 1: Write `public/app.css`**

```
:root {
  --bg: #0e1117;
  --panel: #161b22;
  --border: #30363d;
  --text: #e6edf3;
  --muted: #8b949e;
  --accent: #4f9eff;
  --danger: #f85149;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font: 14px/1.5 system-ui, sans-serif;
  background: var(--bg);
  color: var(--text);
}
button, input, textarea {
  font: inherit;
  color: var(--text);
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 6px 10px;
}
button { cursor: pointer; }
button:hover { border-color: var(--accent); }
button.danger { color: var(--danger); border-color: transparent; background: transparent; }
.container { max-width: 720px; margin: 40px auto; padding: 0 20px; }
h1 { font-weight: 500; }
.tree-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border: 1px solid var(--border);
  border-radius: 6px;
  margin-bottom: 8px;
}
.tree-row a { color: var(--text); text-decoration: none; font-weight: 500; }
.tree-row a:hover { color: var(--accent); }
.new-tree { display: flex; gap: 8px; margin-bottom: 24px; }
.new-tree input { flex: 1; }
.muted { color: var(--muted); }
```

- [ ] **Step 2: Write `public/index.html`**

```
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Skill Tree Todo</title>
  <link rel="stylesheet" href="/app.css">
</head>
<body>
  <div class="container">
    <h1>Trees</h1>
    <form class="new-tree" id="new-tree">
      <input id="new-tree-name" placeholder="New tree name" required>
      <button type="submit">Create</button>
    </form>
    <div id="list"></div>
  </div>
  <script src="/list.js"></script>
</body>
</html>
```

- [ ] **Step 3: Write `public/list.js`**

```
const listEl = document.getElementById('list');
const form = document.getElementById('new-tree');
const input = document.getElementById('new-tree-name');

async function load() {
  const res = await fetch('/api/trees');
  const trees = await res.json();
  if (trees.length === 0) {
    listEl.replaceChildren(makeMutedP('No trees yet. Create one above.'));
    return;
  }
  listEl.replaceChildren(...trees.map(renderRow));
}

function makeMutedP(text) {
  const p = document.createElement('p');
  p.className = 'muted';
  p.textContent = text;
  return p;
}

function renderRow(t) {
  const row = document.createElement('div');
  row.className = 'tree-row';
  const link = document.createElement('a');
  link.href = `/tree/${t.id}`;
  link.textContent = t.name;
  const btn = document.createElement('button');
  btn.className = 'danger';
  btn.dataset.id = t.id;
  btn.textContent = 'Delete';
  row.append(link, btn);
  return row;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const name = input.value.trim();
  if (!name) return;
  await fetch('/api/trees', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  input.value = '';
  load();
});

listEl.addEventListener('click', async e => {
  const btn = e.target.closest('button.danger');
  if (!btn) return;
  if (!confirm('Delete this tree and all its tasks?')) return;
  await fetch(`/api/trees/${btn.dataset.id}`, { method: 'DELETE' });
  load();
});

load();
```

Note: list rendering uses DOM construction (no innerHTML) so tree names render safely as text.

- [ ] **Step 4: Manual verify**

```
npm start
```

Open `http://localhost:3000/`. Create a tree, see it listed, delete it, see the empty state.

- [ ] **Step 5: Commit**

```
git add -A
git commit -m "feat(ui): tree list page"
```

---

### Task 8: Tree view — fetch, layout, render

**Files:**
- Modify: `public/app.css`
- Create: `public/tree.html`
- Create: `public/tree.js`

- [ ] **Step 1: Append tree-view styles to `public/app.css`**

```
.tree-page { display: grid; grid-template-columns: 1fr 320px; height: 100vh; }
.tree-page header {
  grid-column: 1 / -1;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  display: flex; align-items: center; gap: 12px;
}
.tree-page header a { color: var(--muted); text-decoration: none; }
.canvas-wrap { position: relative; overflow: hidden; }
#canvas { display: block; width: 100%; height: 100%; background: var(--bg); }
.add-root { position: absolute; top: 12px; left: 12px; }
.node circle { stroke-width: 2; cursor: pointer; }
.node.locked circle { stroke: var(--muted); fill: transparent; opacity: 0.5; }
.node.available circle { stroke: var(--accent); fill: transparent; }
.node.completed circle { stroke: var(--accent); fill: var(--accent); }
.node text { fill: var(--text); text-anchor: middle; pointer-events: none; user-select: none; }
.edge { fill: none; stroke: var(--border); stroke-width: 2; }
.edge.active { stroke: var(--accent); }
.panel {
  border-left: 1px solid var(--border);
  padding: 16px;
  overflow-y: auto;
  background: var(--panel);
}
.panel.empty { color: var(--muted); }
.panel label { display: block; margin-top: 12px; color: var(--muted); font-size: 12px; }
.panel input[type=text], .panel textarea { width: 100%; }
.panel textarea { min-height: 80px; resize: vertical; }
.panel .actions { margin-top: 16px; display: flex; flex-wrap: wrap; gap: 8px; }
.panel.pick-mode { outline: 2px dashed var(--accent); }
.toast {
  position: fixed; right: 16px; bottom: 16px;
  background: var(--panel); border: 1px solid var(--danger); color: var(--danger);
  padding: 10px 14px; border-radius: 4px;
}
```

- [ ] **Step 2: Write `public/tree.html`**

```
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Tree</title>
  <link rel="stylesheet" href="/app.css">
</head>
<body class="tree-page">
  <header>
    <a href="/">&larr; All trees</a>
    <span id="tree-name"></span>
    <span style="flex:1"></span>
  </header>
  <div class="canvas-wrap">
    <button class="add-root" id="add-root">+ Add root</button>
    <svg id="canvas" xmlns="http://www.w3.org/2000/svg"></svg>
  </div>
  <aside class="panel empty" id="panel">Select a node to edit it.</aside>
  <script src="/tree.js"></script>
</body>
</html>
```

- [ ] **Step 3: Write `public/tree.js` — fetch, layout, render, click handlers (panel logic stubbed)**

```
const TREE_ID = Number(location.pathname.split('/').pop());
const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('canvas');
const panel = document.getElementById('panel');
const addRootBtn = document.getElementById('add-root');
const treeNameEl = document.getElementById('tree-name');

const state = {
  tasks: [],
  edges: [],
  selectedId: null,
  pickMode: false,
};

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

async function load() {
  const [treeList, data] = await Promise.all([
    fetch('/api/trees').then(r => r.json()),
    fetch(`/api/trees/${TREE_ID}/tasks`).then(r => r.json()),
  ]);
  const tree = treeList.find(t => t.id === TREE_ID);
  treeNameEl.textContent = tree ? tree.name : '(unknown tree)';
  state.tasks = data.tasks;
  state.edges = data.edges;
  render();
}

function computeLayout() {
  const prereqsOf = new Map();
  for (const e of state.edges) {
    if (!prereqsOf.has(e.to)) prereqsOf.set(e.to, []);
    prereqsOf.get(e.to).push(e.from);
  }
  const depths = new Map();
  function depthOf(id) {
    if (depths.has(id)) return depths.get(id);
    const ps = prereqsOf.get(id) || [];
    const d = ps.length === 0 ? 0 : 1 + Math.max(...ps.map(depthOf));
    depths.set(id, d);
    return d;
  }
  for (const t of state.tasks) depthOf(t.id);
  const rows = new Map();
  for (const t of state.tasks) {
    const d = depths.get(t.id);
    if (!rows.has(d)) rows.set(d, []);
    rows.get(d).push(t);
  }
  const maxDepth = rows.size === 0 ? 0 : Math.max(...rows.keys());
  const positions = new Map();
  const { clientWidth: W, clientHeight: H } = svg.parentElement;
  const rowH = Math.max(80, H / (maxDepth + 2));
  for (const [d, tasks] of rows.entries()) {
    tasks.sort((a, b) => a.id - b.id);
    const y = H - (d + 1) * rowH;
    const step = W / (tasks.length + 1);
    tasks.forEach((t, i) => positions.set(t.id, { x: (i + 1) * step, y }));
  }
  return positions;
}

function stateOf(task) {
  if (task.completed) return 'completed';
  const prereqs = state.edges.filter(e => e.to === task.id).map(e => e.from);
  const allDone = prereqs.every(pid => state.tasks.find(t => t.id === pid)?.completed);
  return allDone ? 'available' : 'locked';
}

function render() {
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const { clientWidth: W, clientHeight: H } = svg.parentElement;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  const pos = computeLayout();

  for (const e of state.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const mx = (a.x + b.x) / 2;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${a.x} ${a.y} Q ${mx} ${(a.y + b.y) / 2} ${b.x} ${b.y}`);
    const sourceDone = state.tasks.find(t => t.id === e.from)?.completed;
    path.setAttribute('class', 'edge' + (sourceDone ? ' active' : ''));
    svg.appendChild(path);
  }

  for (const t of state.tasks) {
    const p = pos.get(t.id);
    if (!p) continue;
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'node ' + stateOf(t));
    g.setAttribute('transform', `translate(${p.x},${p.y})`);
    g.dataset.id = t.id;
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('r', '22');
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('y', '42');
    text.textContent = t.title;
    g.append(circle, text);
    svg.appendChild(g);
  }
  renderPanel();
}

function renderPanel() {
  // Filled in Task 9.
  panel.classList.remove('pick-mode');
  panel.classList.add('empty');
  panel.textContent = 'Select a node to edit it.';
}

svg.addEventListener('click', e => {
  const g = e.target.closest('g.node');
  if (!g) {
    if (!state.pickMode) {
      state.selectedId = null;
      renderPanel();
    }
    return;
  }
  const id = Number(g.dataset.id);
  if (state.pickMode && state.selectedId && id !== state.selectedId) {
    linkPrereq(state.selectedId, id);
    return;
  }
  state.selectedId = id;
  state.pickMode = false;
  renderPanel();
});

addRootBtn.addEventListener('click', async () => {
  const title = prompt('Task title?');
  if (!title) return;
  const res = await fetch(`/api/trees/${TREE_ID}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) return toast('Failed to create');
  await load();
});

window.addEventListener('resize', render);

// Replaced by full implementation in Task 9.
async function linkPrereq() {}

load();
```

- [ ] **Step 4: Manual verify**

```
npm start
```

Open a tree, click "+ Add root" a few times. Circles render. They should all be `available` (no prereqs). Refresh — they persist.

- [ ] **Step 5: Commit**

```
git add -A
git commit -m "feat(ui): tree view canvas with layered layout"
```

---

### Task 9: Tree view — detail panel and full interactions

**Files:**
- Modify: `public/tree.js`

- [ ] **Step 1: Replace the `renderPanel` stub and the `linkPrereq` stub in `public/tree.js`**

Delete the existing `function renderPanel() { ... }` and `async function linkPrereq() {}` declarations. Insert the block below in their place. The panel is built with DOM construction (no innerHTML) so user-entered titles render safely as text.

```
function renderPanel() {
  panel.classList.toggle('pick-mode', state.pickMode);
  panel.replaceChildren();

  if (state.selectedId == null) {
    panel.classList.add('empty');
    panel.textContent = state.pickMode
      ? 'Pick mode: click a node to set it as a prerequisite.'
      : 'Select a node to edit it.';
    return;
  }
  panel.classList.remove('empty');
  const task = state.tasks.find(t => t.id === state.selectedId);
  if (!task) {
    state.selectedId = null;
    renderPanel();
    return;
  }
  const locked = stateOf(task) === 'locked';

  const titleLabel = document.createElement('label');
  titleLabel.textContent = 'Title';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.value = task.title;
  titleInput.addEventListener('blur', e => patchTask(task.id, { title: e.target.value }));

  const descLabel = document.createElement('label');
  descLabel.textContent = 'Description';
  const descInput = document.createElement('textarea');
  descInput.value = task.description;
  descInput.addEventListener('blur', e => patchTask(task.id, { description: e.target.value }));

  const doneLabel = document.createElement('label');
  doneLabel.style.marginTop = '14px';
  const doneCheck = document.createElement('input');
  doneCheck.type = 'checkbox';
  doneCheck.checked = !!task.completed;
  doneCheck.disabled = locked;
  doneCheck.addEventListener('change', e => patchTask(task.id, { completed: e.target.checked }));
  doneLabel.append(doneCheck, document.createTextNode(' Completed'));
  if (locked) {
    const hint = document.createElement('span');
    hint.className = 'muted';
    hint.textContent = ' (prereqs not done)';
    doneLabel.appendChild(hint);
  }

  const actions = document.createElement('div');
  actions.className = 'actions';
  const addBtn = document.createElement('button');
  addBtn.textContent = 'Add child';
  addBtn.addEventListener('click', () => addChild(task.id));
  const linkBtn = document.createElement('button');
  linkBtn.textContent = 'Link prerequisite';
  linkBtn.addEventListener('click', () => { state.pickMode = true; renderPanel(); });
  const delBtn = document.createElement('button');
  delBtn.className = 'danger';
  delBtn.textContent = 'Delete';
  delBtn.addEventListener('click', () => deleteTask(task.id));
  actions.append(addBtn, linkBtn, delBtn);

  panel.append(titleLabel, titleInput, descLabel, descInput, doneLabel, actions);
}

async function patchTask(id, body) {
  const res = await fetch(`/api/tasks/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error === 'prereq_incomplete' ? 'Finish prerequisites first.' : 'Update failed.');
  }
  await load();
}

async function addChild(parentId) {
  const title = prompt('Child task title?');
  if (!title) return;
  const res = await fetch(`/api/trees/${TREE_ID}/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title, prereq_ids: [parentId] }),
  });
  if (!res.ok) return toast('Failed to create');
  const created = await res.json();
  state.selectedId = created.id;
  await load();
}

async function deleteTask(id) {
  if (!confirm('Delete this task?')) return;
  const res = await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
  if (!res.ok) return toast('Delete failed');
  state.selectedId = null;
  await load();
}

async function linkPrereq(taskId, prereqId) {
  state.pickMode = false;
  const res = await fetch(`/api/tasks/${taskId}/prereqs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prereq_id: prereqId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    toast(err.error === 'cycle' ? 'That would create a cycle.' : 'Link failed.');
  }
  await load();
}
```

- [ ] **Step 2: Manual verify the full flow**

```
npm start
```

Walkthrough:
1. Open `/`, create tree "Test", open it.
2. "+ Add root", title "A".
3. Click A → panel opens. "Add child", title "B". Edge A→B appears; B is locked.
4. "+ Add root", title "C". Click B, "Link prerequisite", click C. B now depends on both A and C.
5. Click A, check Completed. A turns filled; A→B edge accent. B still locked (C not done).
6. Click C, check Completed. B becomes available.
7. Click B, check Completed.
8. Click A, uncheck Completed. B and any descendants reset to incomplete.
9. Click A, "Link prerequisite", click C. Then click C, "Link prerequisite", click A — toast "That would create a cycle."
10. Click B, "Delete". B is removed; A and C remain.

- [ ] **Step 3: Commit**

```
git add -A
git commit -m "feat(ui): detail panel, edit, link, delete, complete"
```

---

### Task 10: Final pass

**Files:**
- Any rough edges noticed during the Task 9 walkthrough.

- [ ] **Step 1: Run full test suite**

```
npm test
```

Expected: all tests pass across trees, tasks, prereqs, cycles, completion.

- [ ] **Step 2: Boot the app and re-do the Task 9 walkthrough**

```
npm start
```

Verify nothing regressed. Note any usability rough edges; fix only if small.

- [ ] **Step 3: Commit any final fixes**

```
git add -A
git commit -m "chore: polish"
```

---

## Self-review notes

Spec coverage:
- Trees CRUD → Task 2.
- Tasks read/create with prereqs → Task 3.
- Cross-tree prereq rejection → Task 3 (create) and Task 5 (link endpoint).
- Cycle detection module → Task 4; wired into the API in Task 5.
- Completion gate + cascade uncomplete → Task 6.
- Delete-task unlinks dependents via FK cascade on `prerequisites` → schema in Task 1, exercised in Task 6 DELETE.
- Tree list page → Task 7.
- Tree view layered layout, three node states, edge active state → Task 8.
- "+ Add root" affordance → Task 8 markup + handler.
- Detail panel: title/desc edit, completed toggle (locked-disabled), add child, link prereq with pick mode, delete, toast on 409 → Task 9.
- Page routes `/` (static) and `/tree/:id` (Express handler) → Task 1.

No TBDs or hand-waves; every code step shows the code.

Type and name consistency: edge shape is `{from, to}` from API through layout. `setCompleted` is defined in Task 6 lib and called in Task 6 route. `wouldCreateCycle(edges, taskId, prereqId)` signature matches between Task 4 definition and Task 5 call site.
