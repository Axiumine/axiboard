import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acronym } from '../src/acronym.js';

test('the first letters, whatever the spaces', () => {
  assert.equal(acronym('portable  network graphics'), 'PNG');
});

test('a blank phrase has none', () => {
  assert.equal(acronym(''), '');
  assert.equal(acronym('   '), '');
});
