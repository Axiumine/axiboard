import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration } from '../src/duration.js';

test('minutes and seconds', () => {
  assert.equal(formatDuration(65), '1:05');
});
