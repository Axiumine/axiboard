// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests view (pulls-view.tsx): from the list to each page and back, with real dialogs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewDefinition } from '../../../src/ui/contract';
import { PullsView } from '../../../src/views/github/pulls-view';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { renderView } from '../../support/render-view';
import { aCheck, aCommit, aFile, aHead, aPull, aRepo } from './pull-fixtures';

const VIEW: ViewDefinition = { id: 'github.pulls', title: 'Pull requests', scope: 'project', component: PullsView };
const SIZE = { width: 140, height: 40 };

const link = (): FakeLink =>
  createFakeLink({
    'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true }]),
    'get-pull-requests': { ok: true, repo: aRepo(), items: [aPull()] },
    'get-pull-request-conversation': { ok: true, pr: aHead({ number: 1 }) },
    'get-pull-request-commits': { ok: true, commits: [aCommit()] },
    'get-pull-request-commit-files': { ok: true, files: [aFile()] },
    'get-pull-request-checks': { ok: true, checks: [aCheck()] },
    'get-pull-request-job-log': { ok: true, text: 'log line here' },
    'get-pull-request-files': { ok: true, files: [aFile({ path: 'b.ts' })] },
    'get-pull-request-viewed': { ok: true, viewed: {} },
    'edit-pull-request': { ok: true },
  });

test('the list leads to a page, its review, commits, logs and files, and back', async (t) => {
  const engine = link();
  const screen = await renderView(VIEW, { projectId: 'p1' }, engine, SIZE);
  t.after(screen.destroy);
  assert.match(await screen.frame(), /#1 Add a thing/);
  await screen.press('return');
  assert.match(await screen.frame(), /#1 Teach the thing/);

  await screen.press('v', 'right', 'ctrl+s');
  assert.match(await screen.frame(), /Without a comment\./);
  await screen.press('y');
  assert.equal(engine.callsOf('edit-pull-request').length, 1);
  assert.doesNotMatch(await screen.frame(), /Review #1/);

  await screen.press('right', 'return');
  assert.match(await screen.frame(), /0123abc Fix it/);
  await screen.press('return');
  const file = await screen.frame();
  assert.match(file, /a\.ts/);
  assert.doesNotMatch(file, /0123abc Fix it/);
  await screen.press('escape', 'escape');

  await screen.press('right', 'l');
  assert.match(await screen.frame(), /log line here/);
  await screen.press('escape', 'right', 'return');
  const changed = await screen.frame();
  assert.match(changed, /b\.ts/);
  assert.doesNotMatch(changed, /1 file/);
  await screen.press('escape', 'escape');
  assert.match(await screen.frame(), /Show: Open, Draft/);

  await screen.press('n');
  assert.match(await screen.frame(), /Branch to merge/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Branch to merge/);
});

test('a number asked for opens its page over the list', async (t) => {
  const screen = await renderView(VIEW, { projectId: 'p1', focusOn: { number: '1' } }, link(), SIZE);
  t.after(screen.destroy);
  assert.match(await screen.frame(), /#1 Teach the thing/);
  await screen.press('escape');
  assert.match(await screen.frame(), /Show: Open, Draft/);
});

test('the list is read again when it comes back on top', async (t) => {
  const engine = link();
  const screen = await renderView(VIEW, { projectId: 'p1' }, engine, SIZE);
  t.after(screen.destroy);
  await screen.press('return');
  const before = engine.callsOf('get-pull-requests').length;
  await screen.press('escape');
  await screen.frame();
  assert.ok(engine.callsOf('get-pull-requests').length > before);
});

test('an open page keeps the remote its list was read from', async (t) => {
  const engine = link();
  engine.answer('get-pull-requests', { ok: true, repo: aRepo(), items: [aPull()], remote: 'origin' });
  const screen = await renderView(VIEW, { projectId: 'p1' }, engine, SIZE);
  t.after(screen.destroy);
  await screen.frame();
  await screen.press('return');
  await screen.frame();
  assert.deepEqual(engine.callsOf('get-pull-request-conversation')[0]?.[2], { remote: 'origin', number: 1 });
});
