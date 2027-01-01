// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The views around a diff: `f` moves in their lists, and Escape closes the diff's find before it leaves.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import { VIEWS as ALERTS } from '../../src/views/alerts/index';
import { VIEWS as FILES } from '../../src/views/files/index';
import { FilesPane } from '../../src/views/git/files-pane';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, renderView } from '../support/render-view';
import { viewOf } from './screen';
import { at, view } from './worktrees-fixtures';

const fileOf = (path: string): FileChange => ({ path, oldPath: null, status: 'modified', insertions: 1, deletions: 1 });

test('the files of two revisions: f moves in the list, v turns the layout from either side', async () => {
  // The path is the fifth parameter, after the project, the folder and the two revisions.
  const link = createFakeLink({ 'get-git-graph-file-diff-between': (...asked: readonly unknown[]) => ({ oldContent: `old ${String(asked[4])}\n`, newContent: `new ${String(asked[4])}\n` }) });
  let closed = 0;
  const pane = (
    <FilesPane
      id="p"
      folder="/work/app"
      from={'a'.repeat(40)}
      to={null}
      files={[fileOf('one.unknown'), fileOf('two.unknown')]}
      focused
      record={{ review: `${'a'.repeat(40)}..`, reset: null }}
      onClose={() => {
        closed += 1;
      }}
    />
  );
  const screen = await renderInShell(pane, createHosts(link, 'test', {}), { width: 120, height: 20 });
  const together = /old one\.unknown.*new one\.unknown/;
  assert.doesNotMatch(await screen.frame(), together);
  await screen.press('v');
  assert.match(await screen.frame(), together);
  await screen.press('right', 'v');
  assert.doesNotMatch(await screen.frame(), together);
  await screen.press('f');
  assert.match(await screen.frame(), /new two\.unknown/);
  await screen.press('shift+f');
  assert.match(await screen.frame(), /new one\.unknown/);
  await screen.press('/', 'escape');
  assert.doesNotMatch(await screen.frame(), /Find/);
  await screen.press('escape');
  assert.equal(closed, 0);
  await screen.press('escape');
  assert.equal(closed, 1);
  await screen.destroy();
});

test('the changes of a worktree: f moves to the next file, and Escape closes the find first', async () => {
  const opened = await view();
  await at(opened, 2);
  await opened.press('c');
  await opened.see();
  await opened.press('right', 'f');
  await opened.see();
  assert.equal(opened.link.callsOf('worktree-file-diff').at(-1)?.at(-1), 'y.ts');
  await opened.press('/', 'escape');
  assert.match(await opened.see(), /What feat holds/);
  await opened.press('escape');
  assert.doesNotMatch(await opened.see(), /What feat holds/);
  await opened.destroy();
});

const waiting = (diffId: string, oldFilePath: string) => ({ sessionId: 's1', diffId, oldFilePath, oldContent: 'one\n', newContent: `${diffId}\n`, tabName: oldFilePath });

test('the changes to review: f goes to the next one that waits', async () => {
  const link = createFakeLink({ 'list-pending-diffs': [waiting('d1', 'a.unknown'), waiting('d2', 'b.unknown')], 'mcp-diff-response': { ok: true } });
  const screen = await renderView(viewOf(ALERTS, 'alerts.changes'), {}, link, { height: 30 });
  // The answers are named before the diff's many keys: a narrow status line cuts the last ones.
  const named = screen.hints().map((hint) => hint.label);
  assert.ok(named.includes('accept') && named.indexOf('accept') < named.indexOf('find'), named.join(', '));
  await screen.run(() => new Promise((resolve) => setTimeout(resolve, 1100)));
  await screen.press('f', 'a', 'return');
  assert.equal(link.callsOf('mcp-diff-response').at(-1)?.[1], 'd2');
  await screen.press('shift+f', 'a', 'return');
  assert.equal(link.callsOf('mcp-diff-response').at(-1)?.[1], 'd1');
  await screen.destroy();
});

const commit = { hash: 'a'.repeat(40), shortHash: 'aaaaaaa', authorName: 'Ada', date: 0, subject: 'feat: tides', path: 'a.unknown', oldPath: null };

test('the timeline: Escape closes the find of a commit’s diff before it goes back', async () => {
  const link = createFakeLink({ 'get-file-timeline': { ok: true, repoRoot: '/w', uncommitted: false, entries: [commit] }, 'get-file-timeline-diff': { ok: true, oldContent: 'old line\n', newContent: 'new line\n' } });
  const screen = await renderView(viewOf(FILES, 'files.timeline'), { projectId: 'p1', folder: '/w', focusOn: { path: 'a.unknown' } }, link, { width: 120 });
  await screen.press('return');
  await screen.press('/', 'escape');
  assert.match(await screen.frame(), /new line/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /new line/);
  await screen.destroy();
});
