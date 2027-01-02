// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a diff and of the list of comments, what asks before words are lost, where the comments are kept, and the
// files of a branch.
import { placedOn } from '@axiboard/shared/diff-comment-list';
import { CommentsStore } from '@axiboard/shared/diff-comment-store';
import { parseUnifiedDiff } from '@axiboard/shared/git-diff-model';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Dialogs } from '../../src/ui/contract';
import { branchRowOf, branchRows } from '../../src/views/git/branch-rows';
import { panelAt } from '../../src/views/git/changes-state';
import { addComment, cancelComment, editComment, removeComment } from '../../src/views/git/comment-acts';
import { commentLabel, headOf, hunkBeside, lineBeside, quoteOf, rowsOf, spanAt, wrapText } from '../../src/views/git/comment-model';
import { diskStorage, memoryStorage } from '../../src/views/git/comments-data';
import { entriesOf, entryRow, marksOf } from '../../src/views/git/comments-rows';
import { askComment, askedComment, leaveBranch, showBranch, tookComment } from '../../src/views/git/scope';
import { kept, TWO_HUNKS } from './git-comments-fixtures';

test('a text is broken at a space where there is one, and where there is none', () => {
  assert.deepEqual(wrapText('one two three\nfour', 7), ['one two', 'three', 'four']);
  assert.deepEqual(wrapText('abcdefgh', 3), ['abc', 'def', 'gh']);
  assert.deepEqual(wrapText('ab', 0), ['a', 'b']);
});

test('the lines of a comment are quoted with what was left out, and its head says its state', () => {
  assert.deepEqual(quoteOf({ code: '+a\n+b', more: 1 }), ['+a', '+b', '… 1 line more']);
  assert.deepEqual(quoteOf({ code: '+a', more: 0 }), ['+a']);
  const comment = kept('a', { draft: 'x' });
  assert.equal(headOf(comment, comment), 'Line 2 · Being changed');
});

test('the rows of a diff have the comments under their lines, and the keys move among them', () => {
  const parsed = parseUnifiedDiff(TWO_HUNKS);
  const sides = { unstaged: parsed, staged: null, branch: undefined };
  const rows = rowsOf(parsed, placedOn([kept('a')], { repo: '/work/app', path: 'src/b.ts', where: 'unstaged', sides }), 40);
  assert.deepEqual(
    rows.map((row) => row.kind),
    ['hunk', 'line', 'line', 'line', 'card', 'card', 'line', 'hunk', 'line', 'line', 'line'],
  );
  assert.equal(lineBeside(rows, 'line:6', 1)?.index, 7);
  assert.equal(lineBeside(rows, 'line:7', -1)?.index, 6);
  assert.equal(lineBeside(rows, 'line:7', 1), undefined);
  assert.equal(lineBeside(rows, 'hunk:3', 1), undefined);
  assert.equal(hunkBeside(rows, 'line:4', 1)?.index, 9);
  assert.equal(hunkBeside(rows, 'line:11', -1)?.index, 9);
  assert.equal(hunkBeside(rows, 'line:11', 1), undefined);
  const row = rows.find((one) => one.kind === 'line' && one.index === 6);
  assert.ok(row?.kind === 'line');
  assert.equal(spanAt(parsed, row, null)?.count, 1);
  assert.equal(spanAt(parsed, row, { from: 4, to: 6 })?.count, 3);
  assert.equal(spanAt(parsed, row, { from: 4, to: 5 })?.count, 1);
  assert.equal(commentLabel({ count: 1 }), 'Comment on Line');
  assert.equal(commentLabel({ count: 3 }), 'Comment on Selection (3 Lines)');
});

test('the list of comments has a row for each file, and says what there is of each', () => {
  const listed = [
    { comment: kept('a', { where: 'branch', put: { sessionId: 's', title: 'Cart', at: 1 } }), at: null },
    { comment: kept('b', { text: '' }), at: undefined },
    { comment: kept('c', { path: 'z.ts', text: '', draft: 'half\nway' }), at: undefined },
  ];
  const entries = entriesOf(listed);
  assert.deepEqual(
    entries.map((entry) => entry.key),
    ['file:src/b.ts', 'a', 'b', 'file:z.ts', 'c'],
  );
  assert.deepEqual(
    entries.map((entry) => entryRow(entry, new Set(['a', 'b'])).title),
    ['src/b.ts', '[x] Line 2: words of a', '[ ] Line 2: ', 'z.ts', '[ ] Line 2: half way'],
  );
  // The word stands apart, where a narrow row never cuts it.
  const outdated = entryRow(entries[1] ?? assert.fail(), new Set());
  assert.deepEqual([outdated.tone, outdated.state, outdated.detail], ['warning', 'Outdated', 'Branch · In the prompt of “Cart”']);
  assert.equal(entryRow(entries[2] ?? assert.fail(), new Set()).state, undefined);
  assert.equal(marksOf(listed[0] ?? assert.fail()), 'Branch · Outdated · In the prompt of “Cart”');
  assert.equal(marksOf(listed[2] ?? assert.fail()), 'Not added yet');
});

const dialogs = (yes: boolean, asked: string[]): Dialogs => ({
  confirm: ({ title }) => {
    asked.push(title);
    return Promise.resolve(yes);
  },
  prompt: () => Promise.resolve(null),
  pick: () => Promise.resolve(null),
  notice: () => undefined,
});

const sides = { unstaged: parseUnifiedDiff(TWO_HUNKS), staged: null, branch: undefined };

test('nothing is added or asked where nothing was written, and an edit keeps what was being changed', async () => {
  const store = new CommentsStore('acts', memoryStorage());
  const asked: string[] = [];
  const commenting = { store, dialogs: dialogs(false, asked) };
  assert.equal(addComment(commenting, kept('a', { text: '' }), sides), false);
  store.save(kept('a', { text: '' }));
  assert.equal(await removeComment(commenting, kept('a', { text: '' })), true);
  store.save(kept('b'));
  assert.equal(await cancelComment(commenting, kept('b', { draft: '  ' })), true);
  editComment(commenting, kept('b'));
  assert.equal(store.list()[0]?.draft, 'words of b');
  editComment(commenting, kept('b', { draft: 'other' }));
  assert.equal(store.list()[0]?.draft, 'words of b');
  assert.deepEqual(asked, []);
  assert.equal(await removeComment(commenting, kept('b', { text: '', draft: 'words' })), false);
});

function folder(t: TestContext): string {
  const made = mkdtempSync(join(tmpdir(), 'comments-'));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  return made;
}

test('the comments are kept in a file of their own, under the desktop keys', (t) => {
  const file = join(folder(t), 'server', 'diff-comments.json');
  const disk = diskStorage(file);
  assert.equal(disk.getItem('diffComments:p'), null);
  assert.deepEqual(disk.keys(), []);
  disk.setItem('diffComments:p', '[1]');
  disk.setItem('diffComments:q', '[2]');
  assert.equal(disk.getItem('diffComments:p'), '[1]');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { 'diffComments:p': [1], 'diffComments:q': [2] });
  disk.removeItem('diffComments:p');
  assert.deepEqual(disk.keys(), ['diffComments:q']);
});

test('a broken file holds nothing, and one that cannot be read is not written over', (t) => {
  const made = folder(t);
  const file = join(made, 'diff-comments.json');
  for (const text of ['{', '[1]', 'null']) {
    writeFileSync(file, text);
    assert.deepEqual(diskStorage(file).keys(), []);
  }
  mkdirSync(join(made, 'taken'));
  const taken = diskStorage(join(made, 'taken'));
  assert.throws(() => taken.keys());
  assert.throws(() => taken.setItem('diffComments:p', '[]'));
});

test('with no data folder they are kept in memory alone', () => {
  const disk = memoryStorage();
  assert.equal(disk.getItem('a'), null);
  disk.setItem('a', '1');
  assert.deepEqual([disk.getItem('a'), disk.keys()], ['1', ['a']]);
  disk.removeItem('a');
  assert.deepEqual(disk.keys(), []);
});

test('the files of a branch, as a list and as a tree', () => {
  const changes = [
    { path: 'lib/a.ts', status: 'modified', worktreeStatus: 'M' },
    { path: 'lib/b.ts', status: 'untracked', worktreeStatus: '?' },
    { path: 'c.ts', status: 'modified' },
  ];
  assert.deepEqual(
    branchRows(changes, { tree: false, collapsed: new Set() }).map((row) => branchRowOf(row).mark),
    ['M', 'U', 'U'],
  );
  const open = branchRows(changes, { tree: true, collapsed: new Set() });
  assert.deepEqual(
    open.map((row) => branchRowOf(row).title),
    ['lib/', 'a.ts', 'b.ts', 'c.ts'],
  );
  const closed = branchRows(changes, { tree: true, collapsed: new Set(['lib']) });
  assert.deepEqual(
    closed.map((row) => [row.key, branchRowOf(row).mark]),
    [
      ['lib/', '▸'],
      ['c.ts', 'U'],
    ],
  );
});

test('the diff comes back on another row, but where what is written is of no row or of that one', () => {
  assert.deepEqual(panelAt({ kind: 'diff' }, 'a'), { panel: { kind: 'diff' } });
  assert.deepEqual(panelAt({ kind: 'lines' }, 'a'), { panel: { kind: 'diff' } });
  assert.deepEqual(panelAt({ kind: 'commit', folder: '/w' }, 'a'), {});
  assert.deepEqual(panelAt({ kind: 'comment', key: 'a' }, 'a'), {});
  assert.deepEqual(panelAt({ kind: 'comment', key: 'b' }, 'a'), { panel: { kind: 'diff' } });
});

test('a comment asked to be shown waits until it is on screen', () => {
  showBranch('scoped', '/work/app');
  askComment('scoped', { repo: '/work/app', path: 'a', where: 'staged', id: 'x' });
  assert.equal(askedComment('scoped')?.id, 'x');
  askComment('scoped', { repo: '/work/app', path: 'a', where: 'branch', id: 'y' });
  tookComment('scoped');
  assert.equal(askedComment('scoped'), undefined);
  leaveBranch('scoped');
});
