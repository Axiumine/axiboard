// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The env files a new worktree of an attached folder gets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askCopyEnv } from '../../../src/views/files/env-copy';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs } from '../fixtures';

const listing = { files: ['.env', '.env.local'], defaults: ['.env'] };

test('a folder without env files, or one that cannot be read, asks nothing', async () => {
  const dialogs = fakeDialogs();
  const link = createFakeLink({ 'list-folder-env-files': { files: [], defaults: [] } });
  assert.deepEqual(await askCopyEnv({ link, dialogs }, '/w'), {});
  assert.deepEqual(await askCopyEnv({ link: createFakeLink(), dialogs }, '/w'), {});
  assert.equal(dialogs.asked.length, 0);
});

test('the usual files start ticked; the user turns others on until Done', async () => {
  const link = createFakeLink({ 'list-folder-env-files': listing });
  const done = '\u0000done';
  assert.deepEqual(await askCopyEnv({ link, dialogs: fakeDialogs('.env.local', done) }, '/w'), { copyEnv: ['.env', '.env.local'] });
  assert.deepEqual(await askCopyEnv({ link, dialogs: fakeDialogs('.env', done) }, '/w'), { copyEnv: [] });
  assert.equal(await askCopyEnv({ link, dialogs: fakeDialogs(null) }, '/w'), null);
  assert.deepEqual(link.callsOf('list-folder-env-files')[0], ['/w']);
});
