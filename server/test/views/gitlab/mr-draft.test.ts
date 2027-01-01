// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The draft of a merge request asked for from a branch's menu (mr-new-model.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftFrom, keptNewMr } from '../../../src/views/gitlab/mr-new-model';
import { createFakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';

const EMPTY = keptNewMr(createFakeLink(), REF);

test('the branch of the menu is the source; what was written for it stays, and another’s title goes', () => {
  assert.equal(draftFrom(EMPTY, undefined), EMPTY);
  assert.deepEqual(draftFrom(EMPTY, { source: 'fix/the-build' }), { ...EMPTY, source: 'fix/the-build', title: 'The build' });
  const written = { ...EMPTY, source: 'topic', title: 'My words', target: 'main', description: 'd' };
  assert.deepEqual(draftFrom(written, { source: 'topic' }), written);
  assert.deepEqual(draftFrom(written, { source: 'other', target: 'dev' }), { ...written, source: 'other', title: 'Other', target: 'dev' });
  // A title written before any branch was chosen is kept.
  assert.equal(draftFrom({ ...EMPTY, title: 'First words' }, { source: 'topic' }).title, 'First words');
});
