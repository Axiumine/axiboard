// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files named by their path join the Opened files list and open, and what cannot be opened is said.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewTarget } from '../../src/ui/contract';
import { openGiven } from '../../src/ui/open-given';
import { fakeDialogs } from '../views/fixtures';
import { createFakeLink } from '../support/fake-link';

function host(answer: unknown) {
  const link = createFakeLink({}, { computer: { 'add-opened-files': answer } });
  const opened: ViewTarget[] = [];
  const navigation = {
    open: (_id: string, target: ViewTarget): void => {
      opened.push(target);
    },
  };
  return { link, opened, dialogs: fakeDialogs(), navigation };
}

test('what was added opens, the first in front, and what was refused is said', async () => {
  const one = host({ added: ['/a', '/b'], rejected: [{ filePath: '/c', reason: 'Not a file' }] });
  assert.equal(await openGiven(one, ['/a', '/b', '/c']), true);
  assert.deepEqual(
    one.opened.map((target) => target.focusOn),
    [{ filePath: '/a', also: '["/a","/b"]' }],
  );
  const alone = host({ added: ['/a'] });
  assert.equal(await openGiven(alone, ['/a']), true);
  assert.deepEqual(alone.opened[0]?.focusOn, { filePath: '/a' });
  assert.deepEqual(one.dialogs.notices, [{ text: 'This item could not be opened\n/c\nNot a file', kind: 'error' }]);
  const two = host({
    rejected: [
      { filePath: '/c', reason: 'x' },
      { filePath: '/d', reason: 'y' },
    ],
  });
  assert.equal(await openGiven(two, ['/c', '/d']), false);
  assert.match(two.dialogs.notices[0]?.text ?? '', /These items could not be opened/);
});

test('an answer of nothing opens nothing, and an engine that refuses is said', async () => {
  const none = host(null);
  assert.equal(await openGiven(none, ['/a']), false);
  const failed = host(() => Promise.reject(new Error('no disk')));
  assert.equal(await openGiven(failed, ['/a']), false);
  assert.deepEqual(failed.dialogs.notices, [{ text: 'no disk', kind: 'error' }]);
});
