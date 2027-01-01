// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a commit of the Timeline offers: the file as it was, its place in the History, and its id and message.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/files/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { PROJECT } from '../fixtures';
import { answer, notice, titleOfDialog, viewOf } from '../screen';
import { renderView } from '../support/screens';

const timeline = viewOf(VIEWS, 'files.timeline');
const commit = { hash: 'a'.repeat(40), shortHash: 'aaaaaaa', authorName: 'Ada', date: 0, subject: 'feat: tides', path: 'old.ts', oldPath: null };
const history = { ok: true, repoRoot: '/w', uncommitted: false, entries: [commit] };

const engine = (attached: boolean, more: Record<string, unknown> = {}): FakeLink =>
  createFakeLink(
    {
      'get-file-timeline': history,
      'get-file-timeline-diff': { ok: true, oldContent: 'x\n', newContent: 'y\n' },
      'get-project-tree': { projects: [{ ...PROJECT, folders: attached ? [{ path: '/w/', mode: 'in-place' }] : [] }] },
      ...more,
    },
    { computer: { 'get-file-at-commit': { ok: true, content: 'const tide = 1;\n' } } },
  );

const at = (focusOn: Record<string, string>): ViewTarget => ({ projectId: 'p1', folder: '/w', focusOn });
const open = (link: FakeLink, focusOn: Record<string, string> = { path: 'a.ts' }) => renderView(timeline, at(focusOn), link, { width: 120 });

test('the menu opens the file at that version, under the name it had, and Escape comes back', async () => {
  const link = engine(true);
  const screen = await open(link);
  await screen.press('.');
  assert.equal(titleOfDialog(screen), 'aaaaaaa');
  await answer(screen, 'version');
  assert.match(await screen.frame(), /a\.ts at aaaaaaa[\s\S]*feat: tides[\s\S]*const tide = 1;/);
  assert.deepEqual(link.callsOf('get-file-at-commit'), [['/w', 'a.ts', commit.hash, 'old.ts']]);
  await screen.press('escape', 'v');
  assert.match(await screen.frame(), /a\.ts at aaaaaaa/);
  await screen.press('escape');
  await screen.rightClick('feat: tides');
  await answer(screen, 'changes');
  assert.match(await screen.frame(), /aaaaaaa · feat: tides/);
});

test('Show in History opens the commit in the attached repository, and the id and message are copied', async () => {
  const screen = await open(engine(true));
  await screen.press('.');
  await answer(screen, 'history');
  assert.deepEqual(screen.place(), { viewId: 'git.graph', target: { projectId: 'p1', folder: '/w/', focusOn: { commit: commit.hash } } });
  await screen.press('h', 'y');
  assert.match(notice(screen) ?? '', /clipboard|cannot copy/);
  await screen.press('shift+y');
  await screen.press('.');
  await answer(screen, 'copy-id');
  await screen.press('.');
  await answer(screen, 'copy-message');
  await screen.press('.');
  await answer(screen, null);
});

test('a folder’s commit opens in the History, or says to attach the repository', async () => {
  const attached = await open(engine(true), { path: 'src', dir: '1' });
  await attached.press('return');
  assert.equal(attached.place().viewId, 'git.graph');
  const detached = await open(engine(false), { path: 'src', dir: '1' });
  await detached.press('return');
  assert.equal(notice(detached), 'Attach the repository to the project to see the commit in History.');
});

test('a version that cannot be read or is no text says so', async () => {
  const refused = await open(engine(true, {}));
  refused.hosts.link.answer('get-file-at-commit', { ok: false });
  await refused.press('v');
  assert.match(await refused.frame(), /Could not read this version\./);
  const said = await open(engine(true));
  said.hosts.link.answer('get-file-at-commit', { ok: false, error: 'gone' });
  await said.press('v');
  assert.match(await said.frame(), /gone/);
  const nothing = await open(engine(true));
  nothing.hosts.link.answer('get-file-at-commit', null);
  await nothing.press('v');
  assert.match(await nothing.frame(), /Could not read this version\./);
  const binary = await open(engine(true));
  binary.hosts.link.answer('get-file-at-commit', { ok: true, content: 'a\0b' });
  await binary.press('v');
  assert.match(await binary.frame(), /This version is not a text file\./);
});

test('the uncommitted changes offer only their changes, and an empty Timeline nothing', async () => {
  const screen = await open(engine(true, { 'get-file-timeline': { ...history, uncommitted: true } }));
  await screen.press('.');
  assert.equal(titleOfDialog(screen), 'Working tree');
  await answer(screen, 'changes');
  assert.match(await screen.frame(), /Uncommitted changes/);
  const empty = await open(engine(true, { 'get-file-timeline': { ...history, entries: [] } }));
  await empty.press('.');
  assert.equal(titleOfDialog(empty), undefined);
});
