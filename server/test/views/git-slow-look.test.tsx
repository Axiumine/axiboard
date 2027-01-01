// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The slow look of the views of Git: on a beat and when the terminal comes to the front, as Linux tells of no change of
// a file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSlowLook } from '../../src/views/git/slow-look';
import { change, DIFF, DIFF_ID, open, repository, type Opened } from './git-fixtures';
import { view as history } from './git-history-fixtures';

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test('looks every while, longer where a look is slow, never two at once, until stopped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const ends: { done: () => void; failed: (why: Error) => void }[] = [];
  const look = createSlowLook(
    () =>
      new Promise<void>((done, failed) => {
        ends.push({ done, failed });
      }),
    100,
  );
  t.mock.timers.tick(99);
  assert.equal(ends.length, 0);
  t.mock.timers.tick(1);
  assert.equal(ends.length, 1);
  look.now();
  t.mock.timers.tick(500);
  assert.equal(ends.length, 1, 'one is under way');
  ends[0]?.done();
  await settle();
  // It took half a second: the next one comes ten times as long after.
  t.mock.timers.tick(4999);
  assert.equal(ends.length, 1);
  t.mock.timers.tick(1);
  assert.equal(ends.length, 2);
  ends[1]?.failed(new Error('no answer'));
  await settle();
  t.mock.timers.tick(100);
  assert.equal(ends.length, 3, 'one that failed is tried again');
  ends[2]?.done();
  await settle();
  look.now();
  assert.equal(ends.length, 4, 'asked for, it looks at once');
  look.stop();
  ends[3]?.done();
  await settle();
  look.now();
  t.mock.timers.tick(60_000);
  assert.equal(ends.length, 4);
});

const ANSWERS = {
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repository()] },
  'get-project-git-diff': { ok: true, diff: DIFF, diffId: DIFF_ID },
};

const reads = (opened: Opened, method: 'get-project-git-info' | 'get-project-git-graph'): number => opened.link.callsOf(method).length;

const toFront = async (opened: Opened): Promise<string> => {
  await opened.run(() => opened.setup.renderer.emit('focus'));
  return opened.see();
};

test('Changes looks again when the terminal comes to the front, and reads again only what is no longer so', async () => {
  const opened = await open('git.changes', ANSWERS);
  const before = reads(opened, 'get-project-git-info');
  await toFront(opened);
  assert.equal(reads(opened, 'get-project-git-info'), before + 1, 'the look alone: nothing moved');
  opened.link.answer('get-project-git-info', { repositories: [repository({ changes: [change('later.txt', '??')] })] });
  assert.match(await toFront(opened), /later\.txt/);
  assert.equal(reads(opened, 'get-project-git-info'), before + 3, 'the look, then the read of the view');
  // A read that fails leaves what is on screen.
  opened.link.answer('get-project-git-info', { error: 'busy' });
  assert.match(await toFront(opened), /later\.txt/);
  await opened.destroy();
});

test('no look while the first read is on its way; a first read that failed is tried again by one', async () => {
  const waiting = await open('git.changes', { ...ANSWERS, 'get-project-git-info': () => new Promise(() => undefined) });
  await toFront(waiting);
  assert.equal(reads(waiting, 'get-project-git-info'), 1);
  await waiting.destroy();
  const failed = await open('git.changes', { ...ANSWERS, 'get-project-git-info': { error: 'busy' } });
  assert.match(await failed.see(), /Error: busy/);
  failed.link.answer('get-project-git-info', { repositories: [repository()] });
  assert.match(await toFront(failed), /src\/b\.ts/);
  await failed.destroy();
});

test('the History reads the graph again when what is on disk moved', async () => {
  const opened = await history();
  const before = reads(opened, 'get-project-git-graph');
  await toFront(opened);
  assert.equal(reads(opened, 'get-project-git-graph'), before);
  opened.link.answer('get-project-git-info', { repositories: [repository({ changes: [] })] });
  await toFront(opened);
  assert.equal(reads(opened, 'get-project-git-graph'), before + 1);
  await opened.destroy();
});
