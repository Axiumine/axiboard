// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done from the diff of a changed file and in its edit mode, as the desktop's Changes view has it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Answers } from '../support/fake-link';
import { change, DIFF, DIFF_ID, keys, open, repository, VERSION, type Opened } from './git-fixtures';

const EDIT = { ok: true, content: 'one\nTWO\nthree\n', base: 'one\ntwo\nthree\n', version: VERSION };

const answers = (extra: Answers = {}, repo = repository()): Answers => ({
  'get-project-vcs': { ok: true, git: true, hg: false },
  'get-project-git-info': { repositories: [repo] },
  'get-project-git-diff': { ok: true, diff: DIFF, diffId: DIFF_ID },
  'stage-project-git-files': { ok: true },
  'read-project-git-edit-file': EDIT,
  'save-project-git-edit-file': { ok: true, version: '2'.repeat(40) },
  ...extra,
});

const view = (extra: Answers = {}, repo = repository(), options = {}): Promise<Opened> => open('git.changes', answers(extra, repo), options);

/** The cursor on the unstaged src/b.ts, and the keyboard on its diff. */
const toDiff = (opened: Opened): Promise<string> => keys(opened, 'down', 'down', 'down', 'down', 'return');

/** Lets the marks be compared, a moment after the text. */
const marked = async (opened: Opened): Promise<string> => {
  await opened.run(() => sleep(300));
  return opened.frame();
};

const labels = (opened: Opened): (string | undefined)[] => opened.hints().map((hint) => hint.label);

test('the diff says the file and its side, and stages or unstages it from there', async () => {
  const opened = await view();
  assert.match(await toDiff(opened), /src\/b\.ts · Unstaged/);
  assert.ok(labels(opened).includes('stage') && labels(opened).includes('edit'));
  await keys(opened, 's');
  assert.deepEqual(opened.link.callsOf('stage-project-git-files').at(-1)?.slice(2), [['src/b.ts'], true]);
  await keys(opened, 'up', 'up', 'return');
  assert.match(await opened.see(), /src\/a\.ts · Staged/);
  assert.ok(labels(opened).includes('unstage'));
});

test('a renamed, an untracked and a conflicted file and a folder each say what they are', async () => {
  const repo = repository({ changes: [change('c.ts', 'UU'), change('new.ts', 'R ', { oldPath: 'old.ts' }), change('logs/', '??')] });
  const opened = await view({}, repo);
  await keys(opened, 'down', 'down', 'return');
  assert.match(await opened.see(), /c\.ts · Merge conflict/);
  assert.deepEqual(opened.link.callsOf('get-project-git-diff').at(-1)?.slice(2), ['c.ts', 'unstaged']);
  assert.ok(labels(opened).includes('mark resolved') && !labels(opened).includes('lines'));
  await keys(opened, 'left', 'down', 'down');
  assert.match(await opened.see(), /old\.ts → new\.ts · Staged/);
  const read = opened.link.callsOf('get-project-git-diff').length;
  await keys(opened, 'down', 'down');
  assert.match(await opened.see(), /logs\/ · Untracked[\s\S]*A folder, listed as one entry: there is no diff of it\./);
  assert.equal(opened.link.callsOf('get-project-git-diff').length, read);
});

test('l picks the lines from the diff, and a repository row beside has nothing of a file', async () => {
  const opened = await view();
  await toDiff(opened);
  assert.match(await keys(opened, 'l'), /\[ \] -two/);
  await keys(opened, 'escape', 'home', 'right');
  assert.ok(!labels(opened).includes('lines'));
});

test('e in the diff edits the file at the changed line, where what differs is marked', async () => {
  const opened = await view();
  await toDiff(opened);
  await keys(opened, 'e');
  assert.match(await marked(opened), /~\s*2\s+TWO/);
  assert.match(await keys(opened, 'ctrl+o'), /Before this change:[\s\S]*- two/);
  await opened.type('X');
  assert.match(await opened.see(), /● Not saved/);
  await keys(opened, 'ctrl+s');
  assert.equal(opened.link.callsOf('save-project-git-edit-file').at(-1)?.[3], 'one\nXTWO\nthree\n');
  assert.doesNotMatch(await opened.see(), /● Not saved/);
});

test('find and the keys of the changes work in edit mode', async () => {
  const opened = await view({ 'read-project-git-edit-file': { ...EDIT, content: 'zero\none\nTWO\nthree\n' } });
  await toDiff(opened);
  await keys(opened, 'e');
  await marked(opened);
  assert.match(await keys(opened, 'ctrl+f'), /Find/);
  assert.doesNotMatch(await keys(opened, 'escape'), /Find {4}/);
  await keys(opened, 'ctrl+n', 'alt+z');
  assert.match(await opened.see(), /The change is taken back/);
  await keys(opened, 'ctrl+s');
  assert.equal(opened.link.callsOf('save-project-git-edit-file').length, 1);
});

test('a staged copy that was not UTF-8 gives the edit no change to take back', async () => {
  const opened = await view({ 'read-project-git-edit-file': { ...EDIT, content: 'one\nTWO\nthree\n', base: 'one\ntw\uFFFD\nthree\n' } });
  await toDiff(opened);
  await keys(opened, 'e');
  await marked(opened);
  await keys(opened, 'ctrl+n');
  assert.match(await opened.see(), /No changes/);
  await opened.destroy();
});

test('an overwrite that is declined leaves the edits, and an edit that is still read closes', async () => {
  const declined = await view({ 'save-project-git-edit-file': { ok: false, code: 'CHANGED', error: 'changed' } });
  await toDiff(declined);
  await keys(declined, 'e');
  await declined.type('X');
  await keys(declined, 'ctrl+s', 'n');
  assert.match(await declined.see(), /● Not saved/);
  assert.equal(declined.link.callsOf('save-project-git-edit-file').length, 1);
  await declined.destroy();
  const slow = await view({ 'read-project-git-edit-file': () => new Promise(() => {}) });
  await toDiff(slow);
  await keys(slow, 'e');
  assert.match(await keys(slow, 'escape'), /src\/b\.ts · Unstaged/);
});

test('a file that is not there to edit is opened instead', async () => {
  const opened = await view({}, repository({ changes: [change('gone.ts', ' D')] }));
  await keys(opened, 'down', 'down', 'return');
  assert.ok(labels(opened).includes('open file') && !labels(opened).includes('edit'));
  await keys(opened, 'e');
  assert.equal(opened.place().viewId, 'files.editor');
});

test('b in the list and the menu ask who changed the file, where the computer can tell', async () => {
  const opened = await view();
  await keys(opened, 'down', 'down', 'down', 'down', 'b');
  assert.deepEqual(opened.place(), { viewId: 'agents.who', target: { focusOn: { filePath: '/work/app/src/b.ts' } } });
  await keys(opened, '.');
  await opened.type('Who changed');
  await keys(opened, 'return');
  assert.equal(opened.place().viewId, 'agents.who');
  await opened.destroy();
  const cannot = await view({}, repository(), { missing: ['get-file-sessions'] });
  await keys(cannot, 'down', 'down', 'down', 'down');
  assert.ok(!labels(cannot).includes('who changed it'));
  await keys(cannot, '.');
  assert.doesNotMatch(await cannot.see(), /Who changed it/);
});

test('Mercurial has no lines to stage', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: false, hg: true } });
  await keys(opened, 'down', 'down', 'down', 'down', 'l', '.');
  assert.doesNotMatch(await opened.see(), /hunks and lines|\[ \]/);
  // Neither beside the list nor beside the diff is there a key for them.
  await keys(opened, 'escape');
  assert.ok(!labels(opened).includes('lines'));
  await keys(opened, 'right');
  assert.ok(!labels(opened).includes('lines'));
});
