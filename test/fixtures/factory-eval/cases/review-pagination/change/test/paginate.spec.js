import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginate } from '../src/paginate.js';

test('a page holds size items', () => {
  assert.equal(paginate([1, 2, 3, 4, 5], 1, 2).length, 2);
});

test('a page after the last one is empty', () => {
  assert.deepEqual(paginate([1, 2, 3, 4, 5], 9, 2), []);
});
