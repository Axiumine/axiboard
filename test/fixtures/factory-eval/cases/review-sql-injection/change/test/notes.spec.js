import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchNotes } from '../src/notes.js';

test('the rows of the database come back', () => {
  const db = { all: () => [{ id: 1, title: 'Shopping' }] };
  assert.deepEqual(searchNotes(db, 'owner-1', 'Shop'), [{ id: 1, title: 'Shopping' }]);
});
