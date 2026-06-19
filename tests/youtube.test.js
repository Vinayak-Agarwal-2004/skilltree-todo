const test = require('node:test');
const assert = require('node:assert');
const { parsePlaylistJson, normalizePlaylistUrl } = require('../lib/youtube');

test('parses name, entries, rounds durations, and assigns positions', () => {
  const json = JSON.stringify({
    title: 'My List',
    entries: [
      { id: 'aaa', title: 'A', duration: 65.4 },
      { id: 'bbb', title: 'B', duration: null },
      { id: 'ccc', title: 'C' },
    ],
  });
  const { name, entries } = parsePlaylistJson(json);
  assert.equal(name, 'My List');
  assert.equal(entries.length, 3);
  assert.deepEqual(entries[0], { youtube_id: 'aaa', title: 'A', duration_seconds: 65, position: 1 });
  assert.equal(entries[1].duration_seconds, null);
  assert.equal(entries[2].duration_seconds, null);
  assert.deepEqual(entries.map(e => e.position), [1, 2, 3]);
});

test('skips entries without an id (deleted/private placeholders)', () => {
  const json = JSON.stringify({
    title: 'L',
    entries: [{ id: 'x', title: 'X', duration: 10 }, { title: 'no id' }, null],
  });
  const { entries } = parsePlaylistJson(json);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].youtube_id, 'x');
});

test('falls back to a default name when title and id are absent', () => {
  const { name } = parsePlaylistJson(JSON.stringify({ entries: [] }));
  assert.equal(name, 'Untitled playlist');
});

test('throws a 502 on invalid JSON', () => {
  assert.throws(() => parsePlaylistJson('not json'), err => err.status === 502);
});

test('normalizePlaylistUrl accepts YouTube hosts and rejects everything else', () => {
  assert.ok(normalizePlaylistUrl('https://www.youtube.com/playlist?list=PLabc'));
  assert.ok(normalizePlaylistUrl('https://youtu.be/abc'));
  // Argument-injection / SSRF style inputs must be rejected with a 400.
  for (const bad of [
    'http://evil.com/playlist?list=x', // wrong host
    'ytsearch5:lofi', // non-http scheme
    'file:///etc/passwd', // non-http scheme
    '--exec=touch pwned', // flag smuggling, not a valid URL
    'not a url',
  ]) {
    assert.throws(() => normalizePlaylistUrl(bad), e => e.status === 400, bad);
  }
});
