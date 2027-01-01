// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answered, folderName, joined, oneLine, plural, when } from '../../../src/views/forges/text';

test('when says how long ago, from the time given or from now, and nothing for no date', () => {
  const now = Date.parse('2026-03-01T10:00:00Z');
  assert.equal(when('2026-03-01T09:57:00Z', now), '3m ago');
  assert.equal(when(new Date().toISOString()), 'just now');
  assert.equal(when(null), '');
  assert.equal(when(undefined), '');
});

test('answered keeps an answer that did not fail, and throws what the forge said or the fallback', () => {
  const fine = { ok: true, value: 1 };
  assert.equal(answered(fine, 'no'), fine);
  assert.throws(() => answered({ ok: false, error: 'rate limit' }, 'no'), /rate limit/);
  assert.throws(() => answered({ ok: false }, 'could not be read'), /could not be read/);
  assert.throws(() => answered({ error: 'signed out' }, 'no'), /signed out/);
});

test('joined, plural, folderName and oneLine', () => {
  assert.equal(joined('ann', false, null, undefined, '', '3m ago'), 'ann · 3m ago');
  // Others' words keep no code that would change the screen.
  assert.equal(joined('a\u001b]0;x\u0007nn', '\u0085main'), 'ann · main');
  assert.equal(plural(1, 'comment'), '1 comment');
  assert.equal(plural(2, 'comment'), '2 comments');
  assert.equal(plural(3, 'entry', 'entries'), '3 entries');
  assert.equal(folderName('/work/repo/'), 'repo');
  assert.equal(folderName(String.raw`C:\work\tool`), 'tool');
  assert.equal(folderName(''), '');
  assert.equal(oneLine('  a\n\n b\tc  '), 'a b c');
});
