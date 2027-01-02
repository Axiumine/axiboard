// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Staging by line and by hunk: ranges with Shift and the mouse, the menu of a line, and discarding a hunk.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { LinesPane } from '../../src/views/git/lines-pane';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { DIFF_ID } from './git-fixtures';
import { answer, notice, titleOfDialog } from './screen';

const HEAD = 'diff --git a/src/b.ts b/src/b.ts\n--- a/src/b.ts\n+++ b/src/b.ts\n';
const DIFF = `${HEAD}@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n@@ -10,2 +10,3 @@\n ten\n+new\n eleven\n`;

interface Opened extends Rendered {
  readonly link: FakeLink;
  readonly done: boolean[];
  readonly changed: () => number;
}

async function open(t: TestContext, extra: Answers = {}, side: 'staged' | 'unstaged' = 'unstaged', height = 24): Promise<Opened> {
  const link = createFakeLink({
    'get-project-git-diff': { ok: true, diff: DIFF, diffId: DIFF_ID },
    'stage-project-git-lines': { ok: true },
    ...extra,
  });
  const done: boolean[] = [];
  let changes = 0;
  const count = (): void => {
    changes += 1;
  };
  const pane = <LinesPane file={{ id: 'p', folder: '/work/app', path: 'src/b.ts', side }} focused onDone={(did) => done.push(did)} onChanged={count} />;
  const screen = await renderInShell(pane, createHosts(link, 'test', {}), { width: 100, height });
  t.after(() => screen.destroy());
  await screen.settle();
  return { ...screen, link, done, changed: () => changes };
}

/** What discarding the hunk under the cursor says. */
async function discarded(opened: Opened): Promise<string> {
  await opened.press('d');
  await answer(opened, true);
  return notice(opened) ?? '';
}

/** The lines sent by the last call. */
const sent = (opened: Opened): unknown => opened.link.callsOf('stage-project-git-lines').at(-1)?.at(-1);

/** From the first row of the diff to "-two". */
const toRemoved = ['down', 'down', 'down', 'down', 'down'];

const place = async (opened: Opened, text: string): Promise<{ x: number; y: number }> => {
  const lines = (await opened.frame()).split('\n');
  const y = lines.findIndex((line) => line.includes(text));
  assert.notEqual(y, -1, `no ${text}`);
  return { x: lines[y]?.indexOf(text) ?? 0, y };
};

/** The entries the menu of the line under the cursor offers, and the menu left. */
async function offered(opened: Opened): Promise<string[]> {
  await opened.press('.');
  const [asked] = opened.hosts.dialogs.asked.get();
  assert.ok(asked?.kind === 'pick');
  const ids = asked.choices.map((choice) => choice.id);
  await answer(opened, null);
  return ids;
}

test('with the keyboard elsewhere the cursor keeps its row', async (t) => {
  const link = createFakeLink({ 'get-project-git-diff': { ok: true, diff: DIFF, diffId: DIFF_ID } });
  const pane = <LinesPane file={{ id: 'p', folder: '/work/app', path: 'src/b.ts', side: 'unstaged' }} focused={false} onDone={() => undefined} onChanged={() => undefined} />;
  const screen = await renderInShell(pane, createHosts(link, 'test', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /› diff --git/);
});

test('Shift and the arrows pick a range from where they started, and drop it going back', async (t) => {
  const opened = await open(t);
  await opened.press(...toRemoved, 'shift+down', 'shift+down');
  assert.match(await opened.frame(), /\[x\] -two[\s\S]*\[x\] \+TWO/);
  await opened.press('shift+up', 'shift+up');
  assert.match(await opened.frame(), /\[x\] -two[\s\S]*\[ \] \+TWO/);
  await opened.press('return');
  assert.deepEqual(sent(opened), [5]);
  assert.equal(notice(opened), 'Stage 1 line: done');
  // Part of the file is left: the pane stays and reads it again.
  assert.deepEqual([opened.done, opened.changed()], [[], 1]);
  assert.equal(opened.link.callsOf('get-project-git-diff').length, 2);
  // A move of its own starts a new range over what is picked.
  await opened.press('c', 'down', 'shift+j', 'shift+k');
  assert.match(await opened.frame(), /\[ \] -two[\s\S]*\[x\] \+TWO/);
  await opened.press('c');
  assert.doesNotMatch(await opened.frame(), /\[x\]/);
});

test('a click picks a line, a drag a range, and Shift with a click reaches from the last', async (t) => {
  const opened = await open(t);
  await opened.click('+TWO');
  assert.match(await opened.frame(), /\[x\] \+TWO/);
  await opened.click('+TWO');
  assert.doesNotMatch(await opened.frame(), /\[x\]/);
  const from = await place(opened, '-two');
  const to = await place(opened, '+new');
  await opened.run(() => opened.setup.mockMouse.drag(from.x, from.y, to.x, to.y));
  assert.match(await opened.frame(), /\[x\] -two[\s\S]*\[x\] \+TWO[\s\S]*\[x\] \+new/);
  // Released: the pointer over a row picks nothing.
  await opened.run(() => opened.setup.mockMouse.moveTo(from.x, from.y));
  await opened.press('c');
  await opened.click('-two');
  const last = await place(opened, '+new');
  await opened.run(() => opened.setup.mockMouse.click(last.x, last.y, 0, { modifiers: { shift: true } }));
  await opened.press('return');
  assert.deepEqual(sent(opened), [5, 6, 10]);
  assert.deepEqual(opened.done, [true]);
});

test('the menu of a line stages it, its hunk or what is picked, and clears the picks', async (t) => {
  const opened = await open(t);
  await opened.rightClick('+TWO');
  assert.equal(titleOfDialog(opened), 'Lines');
  await answer(opened, 'selection');
  assert.deepEqual(sent(opened), [6]);
  await opened.press('.');
  await answer(opened, 'hunk');
  assert.deepEqual(sent(opened), [5, 6]);
  await opened.click('+new');
  await opened.press('.');
  await answer(opened, 'clear');
  assert.doesNotMatch(await opened.frame(), /\[x\]/);
  // On a header of the diff there is no menu, and leaving the menu does nothing.
  await opened.press('home', '.');
  assert.equal(titleOfDialog(opened), undefined);
  await opened.press('end', '.');
  await answer(opened, null);
  assert.equal(opened.link.callsOf('stage-project-git-lines').length, 2);
});

test('discarding a hunk asks, then has git take its lines out of the working file', async (t) => {
  const opened = await open(t);
  await opened.press(...toRemoved, 'd');
  assert.equal(titleOfDialog(opened), 'Discard this hunk of “b.ts”?');
  await answer(opened, false);
  assert.equal(opened.link.callsOf('stage-project-git-lines').length, 0);
  await opened.press('d');
  await answer(opened, true);
  assert.deepEqual(opened.link.callsOf('stage-project-git-lines')[0], ['p', '/work/app', 'src/b.ts', 'discard', DIFF_ID, [5, 6]]);
  assert.equal(opened.changed(), 1);
  await opened.press('.');
  await answer(opened, 'discard');
  await answer(opened, true);
  assert.equal(opened.link.callsOf('stage-project-git-lines').length, 2);
  // The file is not read and written back here.
  assert.equal(opened.link.callsOf('save-project-git-edit-file').length, 0);
});

test('a hunk git does not take out is said', async (t) => {
  const opened = await open(t, { 'stage-project-git-lines': { ok: false, code: 'STALE', error: 'The file changed since its diff was shown. Look at it again and pick the lines again.' } });
  await opened.press(...toRemoved);
  assert.match(await discarded(opened), /Could not discard: The file changed/);
  opened.link.answer('stage-project-git-lines', { ok: false, error: 'patch does not apply' });
  assert.match(await discarded(opened), /Could not discard: patch does not apply/);
  // Words that begin as the title does are not said twice.
  opened.link.answer('stage-project-git-lines', { ok: false, error: 'Could not discard these lines: a filter changes this file.' });
  const said = await discarded(opened);
  assert.match(said, /Could not discard these lines: a filter/);
  assert.doesNotMatch(said, /Could not discard: Could not discard/);
  assert.equal(opened.changed(), 0);
});

test('only an unstaged hunk of a tracked file can be discarded', async (t) => {
  const staged = await open(t, {}, 'staged');
  await staged.press(...toRemoved, 'd');
  assert.equal(titleOfDialog(staged), undefined);
  assert.ok(!(await offered(staged)).includes('discard'));
  const added = `${HEAD.replace('--- a/src/b.ts', '--- /dev/null')}@@ -0,0 +1,2 @@\n+a\n+b\n`;
  const fresh = await open(t, { 'get-project-git-diff': { ok: true, diff: added, diffId: DIFF_ID } });
  await fresh.press('down', 'down', 'down', 'down', 'd');
  assert.equal(titleOfDialog(fresh), undefined);
});

test('a refusal of staging is said, and nothing is done while the diff is read or is empty', async (t) => {
  const refused = await open(t, { 'stage-project-git-lines': { ok: false, error: 'locked index' } });
  await refused.press(...toRemoved, 'return');
  assert.equal(notice(refused), 'Could not stage: locked index');
  const loading = await open(t, { 'get-project-git-diff': () => new Promise(() => {}) });
  await loading.press('space', 'h', 'shift+down', 'return', '.', 'd', 'c');
  assert.equal(titleOfDialog(loading), undefined);
  const empty = await open(t, { 'get-project-git-diff': { ok: true } });
  assert.match(await empty.frame(), /No changes/);
  await empty.press('shift+down', 'shift+up', 'space', 'return');
  assert.equal(empty.link.callsOf('stage-project-git-lines').length, 0);
  await empty.press('escape');
  assert.deepEqual(empty.done, [false]);
});

test('a long diff scrolls with the wheel', async (t) => {
  const opened = await open(t, {}, 'unstaged', 8);
  const { x, y } = await place(opened, 'diff --git');
  const wheel = async (direction: 'up' | 'down' | 'left'): Promise<void> => {
    for (let turn = 0; turn < 4; turn += 1) await opened.run(() => opened.setup.mockMouse.scroll(x, y, direction));
  };
  await wheel('down');
  await wheel('left');
  assert.doesNotMatch(await opened.frame(), /diff --git/);
  await wheel('up');
  await opened.press('shift+up');
  assert.match(await opened.frame(), /diff --git/);
});

test('with its only hunk discarded the pane is left', async (t) => {
  const single = `${HEAD}@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n`;
  const opened = await open(t, { 'get-project-git-diff': { ok: true, diff: single, diffId: DIFF_ID } });
  await opened.press(...toRemoved, 'd');
  await answer(opened, true);
  assert.equal(opened.link.callsOf('stage-project-git-lines').length, 1);
  assert.deepEqual([opened.done, opened.changed()], [[true], 0]);
});

test('a submodule and a link have no lines to write back, so no hunk of theirs is discarded', async (t) => {
  for (const mode of ['160000', '120000']) {
    const indexed = `index 1111111..2222222 ${mode}\n--- a`;
    const diff = `${HEAD.replace('--- a', indexed)}@@ -1 +1 @@\n-Subproject commit 1111111\n+Subproject commit 2222222\n`;
    const opened = await open(t, { 'get-project-git-diff': { ok: true, diff, diffId: DIFF_ID } });
    await opened.press(...toRemoved, 'd');
    assert.equal(titleOfDialog(opened), undefined);
    assert.ok(!opened.hints().some((hint) => hint.label === 'discard hunk'));
  }
});

test('a second enter while the lines are staged sends nothing more', async (t) => {
  const opened = await open(t, { 'stage-project-git-lines': () => new Promise(() => {}) });
  await opened.press(...toRemoved, 'return', 'return');
  assert.equal(opened.link.callsOf('stage-project-git-lines').length, 1);
});

test('a range started in a diff that was read again since picks nothing of the old one', async (t) => {
  const opened = await open(t);
  await opened.press(...toRemoved, 'shift+down');
  opened.link.answer('get-project-git-diff', { ok: true, diff: DIFF, diffId: 'e'.repeat(40) });
  await opened.press('return');
  assert.doesNotMatch(await opened.frame(), /\[x\]/);
  // The cursor stayed on the row the range had reached: it starts a new one there.
  await opened.press('shift+down');
  assert.match(await opened.frame(), /\[ \] -two[\s\S]*\[x\] \+TWO/);
});
