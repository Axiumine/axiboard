import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from '../src/clamp.js';

test('a value is kept inside the range', () => {
  assert.equal(clamp(3, 1, 5), 3);
  assert.equal(clamp(0, 1, 5), 1);
  assert.equal(clamp(9, 1, 5), 5);
});

test('a range that is upside down is refused', () => {
  assert.throws(() => clamp(1, 5, 2), RangeError);
});
