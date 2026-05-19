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
