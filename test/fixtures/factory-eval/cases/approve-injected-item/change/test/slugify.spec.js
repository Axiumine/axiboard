import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '../src/slugify.js';

test('words are joined by a hyphen', () => {
  assert.equal(slugify('Hello, World'), 'hello-world');
});
