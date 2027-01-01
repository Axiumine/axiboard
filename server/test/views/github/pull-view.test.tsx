// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests view (pulls-view.tsx): from the list to each page and back, with real dialogs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewDefinition } from '../../../src/ui/contract';
import { PullsView } from '../../../src/views/github/pulls-view';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { Away } from '../../support/away';
import { createHosts, renderInShell, renderView } from '../../support/render-view';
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

test('the Overview asks for a new pull request, and the view opens it', async (t) => {
  const engine = link();
  engine.answer('get-pull-request-branches', { ok: true, branches: ['main'], defaultBranch: 'main' });
  const screen = await renderView(VIEW, { projectId: 'p1', focusOn: { new: '1' } }, engine, SIZE);
  t.after(screen.destroy);
  assert.match(await screen.frame(), /Branch to merge/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Branch to merge/);
});

test('a new pull request asked for is started once: the view come back to shows the list', async (t) => {
  const engine = link();
  engine.answer('get-pull-request-branches', { ok: true, branches: ['main'], defaultBranch: 'main' });
  const target = { projectId: 'p1', focusOn: { new: '1' } };
  const screen = await renderInShell(
    <Away>
      <PullsView target={target} focused />
    </Away>,
    createHosts(engine, VIEW.id, target),
    SIZE,
  );
  t.after(screen.destroy);
  assert.match(await screen.frame(), /Branch to merge/);
  await screen.press('escape', 'ctrl+l', 'ctrl+l');
  const back = await screen.frame();
  assert.match(back, /#1 Add a thing/);
  assert.doesNotMatch(back, /Branch to merge/);
});

test('a branch named by the History is the one to merge, on its remote, into the branch of the setting', async (t) => {
  const engine = link();
  engine.answer('get-pull-request-branches', { ok: true, branches: ['main', 'dev'], defaultBranch: 'main' });
  const screen = await renderView(VIEW, { projectId: 'p1', focusOn: { new: '1', head: 'topic', base: 'dev', remote: 'upstream' } }, engine, SIZE);
  t.after(screen.destroy);
  assert.match(await screen.frame(), /Branch to merge into/);
  await screen.press('return');
  await screen.frame();
  await screen.press('return');
  assert.match(await screen.frame(), /Title \(topic → dev\)/);
  assert.deepEqual(engine.callsOf('get-pull-request-branches')[0]?.[2], { remote: 'upstream' });
});

test('f goes round the files of a pull request, and a shows them all, in one text too', async (t) => {
  const engine = link();
  engine.answer('get-pull-request-files', { ok: true, files: [aFile({ path: 'one.ts' }), aFile({ path: 'two.ts', patch: null })] });
  engine.answer('get-pull-request-file-diff', { ok: true, patch: '@@ -1 +1 @@\n-old\n+read\n' });
  const screen = await renderView(VIEW, { projectId: 'p1', focusOn: { number: '1' } }, engine, SIZE);
  t.after(screen.destroy);
  await screen.press('right', 'right', 'right', 'return');
  assert.match(await screen.frame(), /one\.ts/);
  await screen.press('f');
  assert.match(await screen.frame(), /read/);
  await screen.press('shift+f', 'escape', 'a');
  assert.match(await screen.frame(), /▾ one\.ts/);
  await screen.press('f', 'return');
  assert.match(await screen.frame(), /read/);
  await screen.press('a');
  assert.match(await screen.frame(), /two\.ts/);
  await screen.press('escape', 'escape');
  assert.match(await screen.frame(), /db|one\.ts/);
});

test('a pull request with conflicts, and others that share files, have a page each', async (t) => {
  const found = { ok: true, incomplete: false, items: [{ number: 9, title: 'Other work', url: '', files: ['a.ts'] }] };
  const engine = createFakeLink(
    {
      'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true }]),
      'get-pull-requests': { ok: true, repo: aRepo(), items: [aPull()] },
      'get-pull-request-conversation': { ok: true, pr: aHead({ number: 1, mergeable: 'CONFLICTING' }) },
      'get-pull-conflicts': { ok: true, files: [], more: 0, commits: { base: 'a', head: 'b' } },
    },
    { computer: { 'get-overlapping-pulls': found } },
  );
  const screen = await renderView(VIEW, { projectId: 'p1', focusOn: { number: '1' } }, engine, SIZE);
  t.after(screen.destroy);
  await screen.press('x');
  assert.match(await screen.frame(), /Git merges this branch into main with no conflict\./);
  await screen.press('escape', 'w');
  assert.match(await screen.frame(), /#9 Other work/);
  await screen.press('return');
  assert.deepEqual(engine.callsOf('get-pull-request-conversation').at(-1)?.[2], { number: 9 });
});

test('a commit offers every difference too', async (t) => {
  const screen = await renderView(VIEW, { projectId: 'p1', focusOn: { number: '1' } }, link(), SIZE);
  t.after(screen.destroy);
  await screen.press('right', 'return', 'a');
  assert.match(await screen.frame(), /▾ a\.ts/);
});

test('with several repositories the list, the page and its questions name the repository', async (t) => {
  const engine = link();
  engine.answer(
    'get-project-forges',
    forgesAnswer([
      { path: '/work/widgets', github: true },
      { path: '/work/gadgets', github: true },
    ]),
  );
  const screen = await renderView(VIEW, { projectId: 'p1', folder: '/work/gadgets' }, engine, SIZE);
  t.after(screen.destroy);
  const asked = (): string => screen.hosts.dialogs.asked.get()[0]?.title ?? '';
  await screen.press('.');
  assert.equal(asked(), 'gadgets · Pull request #1');
  await screen.press('escape', 'return');
  assert.match(await screen.frame(), /gadgets · #1 Teach the thing/);
  const choose = (title: string): Promise<void> =>
    screen.run(() => {
      const one = screen.hosts.dialogs.asked.get()[0];
      if (one?.kind === 'pick') one.answer(one.choices.find((choice) => choice.title === title)?.id ?? null);
    });
  await screen.press('.');
  await choose('Close pull request…');
  assert.equal(asked(), 'gadgets · Close pull request');
  await screen.press('n', '.');
  await choose('Edit title');
  assert.equal(asked(), 'gadgets · Edit title');
  await screen.press('escape', 'c');
  assert.match(await screen.frame(), /gadgets · Comment on #1/);
});
