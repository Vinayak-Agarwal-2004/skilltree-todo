const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { makeApp, req } = require('./trees.test.js');

// req() always sends plain JSON, so these go through fetch directly.
async function raw(app, url, init) {
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, init);
    const text = await res.text();
    return { status: res.status, headers: res.headers, text };
  } finally {
    server.close();
  }
}

// The JSON parser must never decompress a request body: the service has no
// auth, so that would hand attacker-supplied bytes to Node's decoders.
for (const [encoding, compress] of [
  ['br', zlib.brotliCompressSync],
  ['gzip', zlib.gzipSync],
  ['deflate', zlib.deflateSync],
]) {
  test(`a ${encoding}-compressed request body is refused with 415`, async () => {
    const { app } = makeApp();
    const r = await raw(app, '/api/trees', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-encoding': encoding },
      body: compress(JSON.stringify({ name: 'compressed' })),
    });
    assert.equal(r.status, 415);
    assert.ok(JSON.parse(r.text).error);
    const list = await req(app, 'GET', '/api/trees');
    assert.deepEqual(list.body, []);
  });
}

test('malformed JSON is a 400 with a JSON error body', async () => {
  const { app } = makeApp();
  const r = await raw(app, '/api/trees', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{nope',
  });
  assert.equal(r.status, 400);
  assert.ok(JSON.parse(r.text).error);
});

test('an unknown /api route answers with JSON, not the HTML 404 page', async () => {
  const { app } = makeApp();
  for (const method of ['GET', 'POST']) {
    const r = await raw(app, '/api/nope', { method });
    assert.equal(r.status, 404);
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.deepEqual(JSON.parse(r.text), { error: 'not_found' });
  }
});

test('responses do not advertise the framework', async () => {
  const { app } = makeApp();
  const r = await raw(app, '/api/trees');
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('page routes still serve HTML', async () => {
  const { app } = makeApp();
  for (const url of ['/', '/tree/1', '/all', '/videos']) {
    const r = await raw(app, url);
    assert.equal(r.status, 200, url);
    assert.match(r.headers.get('content-type'), /text\/html/, url);
  }
});
