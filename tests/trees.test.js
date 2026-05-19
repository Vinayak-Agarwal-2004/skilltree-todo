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
