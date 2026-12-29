// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commits tab and the files of one commit (pull-commits.tsx).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommitFiles, PullCommits } from '../../../src/views/github/pull-commits';
import { harness, REF } from '../../support/forges';
import { aCommit, aFile, mount, COMMIT_OID, HEAD_OID } from './pull-fixtures';

test('commits show by day with their checks, and enter opens one', async (t) => {
  const commits = [aCommit({ checks: 'SUCCESS' }), aCommit({ oid: 'f00', short: 'f00', headline: 'More', date: null })];
  const h = harness({ 'get-pull-request-commits': { ok: true, commits } });
  const opened: string[] = [];
  const screen = await mount(t, <PullCommits repo={REF} number={1} focused onOpen={(commit) => opened.push(commit.oid)} />, h);
  const frame = await screen.frame();
  assert.match(frame, /ann · 2 Jan 2026 · checks success/);
  assert.match(frame, /Unknown date/);
  await screen.press('return');
  assert.deepEqual(opened, [COMMIT_OID]);
});

test('no commit', async (t) => {
  const screen = await mount(t, <PullCommits repo={REF} number={1} focused onOpen={() => undefined} />, harness({ 'get-pull-request-commits': { ok: true } }));
  assert.match(await screen.frame(), /No commits\./);
});

test('the files of a commit, or none', async (t) => {
  const h = harness({ 'get-pull-request-commit-files': { ok: true, files: [aFile()] } });
  const screen = await mount(t, <CommitFiles repo={REF} sha={HEAD_OID} focused onOpen={() => undefined} />, h);
  assert.match(await screen.frame(), /a\.ts/);
  assert.deepEqual(h.link.callsOf('get-pull-request-commit-files')[0]?.[2], { sha: HEAD_OID });

  const none = await mount(t, <CommitFiles repo={REF} sha={COMMIT_OID} focused onOpen={() => undefined} />, harness({ 'get-pull-request-commit-files': { ok: true } }));
  assert.match(await none.frame(), /No files changed\./);
});
