// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff with the comments on its lines: writing one by keyboard and mouse, changing and removing it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { CommentPane, type CommentPaneProps } from '../../src/views/git/comment-pane';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { yesClock } from '../../src/ui/prepared';
import { answer, notice, titleOfDialog } from './screen';
import { answers, keep, kept, keptIn, REPO, TWO_HUNKS } from './git-comments-fixtures';
import { assertInOrder } from '../support/in-order';

interface Opened extends Rendered {
  readonly link: FakeLink;
  readonly went: string[];
}

interface Asked {
  readonly extra?: Answers;
  readonly props?: Partial<CommentPaneProps>;
}

let projects = 0;

async function open(t: TestContext, { extra = {}, props = {} }: Asked = {}): Promise<Opened & { readonly project: string }> {
  const project = props.at?.id ?? `pane${++projects}`;
  const link = createFakeLink(answers(extra));
  const went: string[] = [];
  const pane = <CommentPane at={{ id: project, repo: REPO }} path="src/b.ts" where="unstaged" focused onBack={() => went.push('back')} onList={() => went.push('list')} onComments={() => went.push('comments')} {...props} />;
  const screen = await renderInShell(pane, createHosts(link, 'test', {}), { width: 100, height: 30 });
  t.after(() => screen.destroy());
  await screen.settle();
  await screen.settle();
  return { ...screen, link, went, project };
}

const CHANGED = 'The file changed since its diff was shown. Look at it again and pick the lines again.';

/** What the computer answers for the diff from now on, read again as when the repository changes. */
async function readAgain(pane: Opened, value: unknown): Promise<void> {
  await pane.run(() => {
    pane.link.answer('get-project-git-diff', value);
    pane.link.emit('git-graph-repo-changed', REPO);
    return sleep(220);
  });
  await pane.settle();
}

/** As after the moment in which an Enter is not taken. */
function later(t: TestContext): void {
  const at = yesClock.now() + 2000;
  t.mock.method(yesClock, 'now', () => at);
}

/** The rows marked as picked, alone. */
const marked = (frame: string): string =>
  frame
    .split('\n')
    .filter((line) => line.includes('▌'))
    .join('\n');

/** From the first row, a header of a hunk, to "+TWO". */
const toAdded = ['down', 'down', 'down'];

test('enter on a line opens a field, ctrl+s adds the comment and it shows under the line', async (t) => {
  const pane = await open(t);
  assert.match(await pane.frame(), /src\/b\.ts · Unstaged · comments on lines/);
  await pane.press(...toAdded, 'return');
  assert.match(await pane.frame(), /Comment on line 2[\s\S]*ctrl\+s Add Comment · esc Cancel/);
  // With nothing written there is nothing to add.
  await pane.press('ctrl+s');
  assert.equal(keptIn(pane.project).length, 0);
  await pane.type('change this');
  await pane.press('ctrl+s');
  assert.equal(notice(pane), 'Comment added, 1 in all.');
  assert.deepEqual(
    keptIn(pane.project).map((one) => [one.text, one.code, one.draft]),
    [['change this', '+TWO', undefined]],
  );
  assert.match(await pane.frame(), /\+ TWO[\s\S]*▎ Line 2[\s\S]*▎ change this/);
});

test('a comment is changed, what was written is thrown away only after a yes, and it is removed after one', async (t) => {
  const project = `pane${++projects}`;
  keep(project, kept('a', { text: 'first words' }));
  const pane = await open(t, { props: { at: { id: project, repo: REPO } } });
  // The card is under +TWO.
  await pane.press(...toAdded, 'down', 'e');
  await pane.press('escape');
  assert.equal(notice(pane), 'Change canceled.');
  await pane.press('e');
  await pane.type(' and more');
  await pane.press('escape');
  assert.equal(titleOfDialog(pane), 'Discard what you wrote?');
  await answer(pane, false);
  assert.match(await pane.frame(), /and more/);
  await pane.press('escape');
  await answer(pane, true);
  assert.equal(keptIn(project)[0]?.text, 'first words');
  assert.equal(keptIn(project)[0]?.draft, undefined);
  await pane.press('return');
  await pane.type('!');
  await pane.press('ctrl+s');
  assert.equal(notice(pane), 'Comment on line 2 saved.');
  await pane.press('d');
  assert.equal(titleOfDialog(pane), 'Remove this comment?');
  await answer(pane, false);
  assert.equal(keptIn(project).length, 1);
  await pane.press('d');
  await answer(pane, true);
  assert.equal(notice(pane), 'Comment removed, none left.');
  assert.equal(keptIn(project).length, 0);
});

test('a new comment goes with escape, with nothing written at once, with words after a yes', async (t) => {
  const pane = await open(t);
  await pane.press(...toAdded, 'return', 'escape');
  assert.equal(notice(pane), 'Comment canceled.');
  await pane.press('return');
  await pane.type('half');
  await pane.press('escape');
  await answer(pane, true);
  assert.equal(keptIn(pane.project).length, 0);
});

test('what is being written is kept at every key, and enter on its line opens it again', async (t) => {
  const project = `pane${++projects}`;
  keep(project, kept('a', { text: '', draft: 'half a thought' }));
  const pane = await open(t, { props: { at: { id: project, repo: REPO } } });
  assert.match(await pane.frame(), /Line 2 · Not added yet[\s\S]*half a thought/);
  await pane.press(...toAdded, 'return');
  assert.match(await pane.frame(), /Comment on line 2/);
  await pane.type('!');
  assert.equal(keptIn(project).length, 1);
});

test('Shift and the arrows take more lines of a hunk, and escape takes one again, then goes back', async (t) => {
  const pane = await open(t);
  await pane.press('down', 'shift+down', 'shift+down', 'shift+j', 'shift+k');
  assert.match(await pane.frame(), /▌\s+1\s+1\s+one/);
  assertInOrder(marked(await pane.frame()), 'one', '- two', '+ TWO');
  await pane.press('shift+up', 'escape');
  assert.doesNotMatch(await pane.frame(), /▌/);
  assert.deepEqual(pane.went, []);
  await pane.press('escape', 'left');
  assert.deepEqual(pane.went, ['back', 'list']);
  // A header has nothing to pick, and the first line of a hunk nothing above it.
  await pane.press('home', 'shift+down', 'return', 'down', 'shift+up');
  assert.doesNotMatch(await pane.frame(), /▌/);
  // Nor does the selection leave its hunk.
  await pane.press('down', 'down', 'down', 'shift+down');
  assert.doesNotMatch(await pane.frame(), /▌/);
});

test('lines picked with Shift are commented together', async (t) => {
  const pane = await open(t);
  await pane.press('down', 'shift+down', 'shift+down', 'return');
  assert.match(await pane.frame(), /Comment on lines 1–2/);
  await pane.type('both');
  await pane.press('ctrl+s');
  assert.deepEqual(keptIn(pane.project)[0]?.new, [1, 2]);
});

test('] and [ go to the next and previous change, and a plain move drops what was picked', async (t) => {
  const pane = await open(t);
  await pane.press(']', ']', 'return');
  assert.match(await pane.frame(), /Comment on line 10/);
  await pane.press('escape', '[', 'return');
  assert.match(await pane.frame(), /Comment on line 1\b/);
  await pane.press('escape', 'shift+down', 'down');
  assert.doesNotMatch(await pane.frame(), /▌/);
  await pane.press('end', ']', '[', '[', '[');
  assert.equal(titleOfDialog(pane), undefined);
});

test('the menu of a row comments a line, edits or removes a comment', async (t) => {
  const project = `pane${++projects}`;
  keep(project, kept('a'));
  const pane = await open(t, { props: { at: { id: project, repo: REPO } } });
  // A header has no menu.
  await pane.press('.');
  assert.equal(titleOfDialog(pane), undefined);
  await pane.press('down', '.');
  assert.equal(titleOfDialog(pane), 'Lines');
  await answer(pane, null);
  await pane.press('.');
  await answer(pane, 'open');
  assert.match(await pane.frame(), /Comment on line 1/);
  await pane.press('escape', 'down', 'down', 'down', '.');
  await answer(pane, 'open');
  assert.match(await pane.frame(), /Comment on line 2/);
  await pane.press('escape', '.');
  await answer(pane, 'remove');
  await answer(pane, true);
  assert.equal(keptIn(project).length, 0);
});

test('a click stands on a line, a second one comments it, the right button asks, a drag picks', async (t) => {
  const pane = await open(t);
  await pane.click('+ TWO');
  await pane.click('+ TWO');
  assert.match(await pane.frame(), /Comment on line 2/);
  await pane.press('escape');
  await pane.rightClick('+ eleven');
  assert.equal(titleOfDialog(pane), 'Lines');
  await answer(pane, null);
  const at = async (text: string): Promise<{ x: number; y: number }> => {
    const lines = (await pane.frame()).split('\n');
    const y = lines.findIndex((line) => line.includes(text));
    return { x: lines[y]?.indexOf(text) ?? 0, y };
  };
  const from = await at('one');
  const to = await at('+ TWO');
  await pane.run(() => pane.setup.mockMouse.drag(from.x, from.y, to.x, to.y));
  assertInOrder(marked(await pane.frame()), 'one', '+ TWO');
  await pane.run(() => pane.setup.mockMouse.moveTo(to.x, from.y));
  const other = await at('+ twelve');
  await pane.run(() => pane.setup.mockMouse.drag(from.x, from.y, other.x, other.y));
  assert.doesNotMatch(marked(await pane.frame()), /\+ twelve/);
  // A click with Shift reaches from where the cursor is.
  await pane.click('+ eleven');
  const last = await at('+ twelve');
  await pane.run(() => pane.setup.mockMouse.click(last.x, last.y, 0, { modifiers: { shift: true } }));
  assertInOrder(marked(await pane.frame()), '+ eleven', '+ twelve');
  // With Shift on the header of a hunk, which is no line, it is a click like another.
  const header = await at('@@ -10');
  await pane.run(() => pane.setup.mockMouse.click(header.x, header.y, 0, { modifiers: { shift: true } }));
  assert.match(await pane.frame(), /› +@@ -10/);
  await pane.run(() => pane.setup.mockMouse.scroll(last.x, last.y, 'up'));
  await pane.run(() => pane.setup.mockMouse.scroll(last.x, last.y, 'left'));
});

test('a click on a comment stands on it, and another one opens it', async (t) => {
  const project = `pane${++projects}`;
  keep(project, kept('a', { text: 'press me' }));
  const pane = await open(t, { props: { at: { id: project, repo: REPO } } });
  await pane.click('press me');
  await pane.click('press me');
  assert.match(await pane.frame(), /Save Comment/);
});

test('n goes to the comments of the repository when it has some', async (t) => {
  const project = `pane${++projects}`;
  keep(project, kept('a'));
  const pane = await open(t, { props: { at: { id: project, repo: REPO } } });
  await pane.press('n');
  assert.deepEqual(pane.went, ['comments']);
});

test('one whose lines are gone stays on top, marked Outdated, with its code', async (t) => {
  const project = `pane${++projects}`;
  keep(project, kept('a', { code: '+GONE\n+LOST', more: 2, put: { sessionId: 's1', title: 'Fix the cart', at: 1 } }));
  const pane = await open(t, { props: { at: { id: project, repo: REPO } } });
  assert.match(await pane.frame(), /Line 2 · Outdated · In the prompt of “Fix the cart”[\s\S]*\+GONE[\s\S]*… 2 lines more[\s\S]*words of a[\s\S]*@@/);
  // It is written on where it stays, over the diff.
  await pane.press('home', 'e');
  assert.match(await pane.frame(), /Comment on line 2/);
  await pane.press('escape');
});

test('it opens on the lines asked for, or on the comment asked for', async (t) => {
  const lines = await open(t, { props: { open: { first: 6, last: 6 } } });
  assert.match(await lines.frame(), /Comment on line 2/);
  const project = `pane${++projects}`;
  keep(project, kept('b', { new: [11, 11], code: '+eleven', before: 'ten', after: 'twelve' }));
  const card = await open(t, { props: { at: { id: project, repo: REPO }, open: 'b' } });
  await card.press('e');
  assert.match(await card.frame(), /Comment on line 11/);
});

test('a binary file, a side with no change and one that cannot be read take no comment', async (t) => {
  const binary = await open(t, { extra: { 'get-project-git-diff': { ok: true, diff: 'diff --git a/src/b.ts b/src/b.ts\nBinary files a/src/b.ts and b/src/b.ts differ\n' } } });
  assert.match(await binary.frame(), /This diff takes no comments\./);
  await binary.press('escape', 'left');
  assert.deepEqual(binary.went, ['back', 'list']);
  const none = await open(t, { props: { where: 'staged' } });
  assert.match(await none.frame(), /This diff takes no comments\./);
  const failed = await open(t, { extra: { 'get-project-git-diff': { error: 'no such file' } } });
  assert.match(await failed.frame(), /This diff takes no comments\./);
});

test('without the keyboard nothing is typed or picked', async (t) => {
  const pane = await open(t, { props: { focused: false } });
  await pane.press('return');
  assert.equal(titleOfDialog(pane), undefined);
  assert.doesNotMatch(await pane.frame(), /ctrl\+s/);
});

test('the words of a comment are cut to what one may hold', async (t) => {
  const pane = await open(t);
  await pane.press(...toAdded, 'return');
  await pane.paste('x'.repeat(4100));
  assert.equal(keptIn(pane.project)[0]?.draft?.length, 4000);
  // The field shows no more than is kept.
  await pane.type('zz');
  assert.match(await pane.frame(), /A comment holds 4,000 characters at most\./);
  assert.doesNotMatch(await pane.frame(), /zz/);
  assert.equal(keptIn(pane.project)[0]?.draft, 'x'.repeat(4000));
  await pane.press('ctrl+s');
  assert.equal(keptIn(pane.project)[0]?.text.length, 4000);
});

test('a project with all the comments it can keep says so, and what was written stays to be opened again', async (t) => {
  const project = `pane${++projects}`;
  keep(project, ...Array.from({ length: 200 }, (_, at) => kept(`n${at}`, { path: 'other.ts' })));
  const first = await open(t, { props: { at: { id: project, repo: REPO } } });
  await first.press('down', 'return');
  await first.type('over');
  assert.match(await first.frame(), /This project has 200 comments/);
  await first.press('ctrl+s');
  assert.match(await first.frame(), /Comment on line 1/);
  assert.equal(keptIn(project).length, 200);
  const again = await open(t, { props: { at: { id: project, repo: REPO } } });
  await again.press(']', ']', 'return');
  assert.match(await again.frame(), /over/);
});

test('lines picked in a diff that is another one now are picked again, never taken for others', async (t) => {
  for (const asked of [
    { first: 6, last: 6, code: '+OTHER' },
    { first: 99, last: 99, code: '+TWO' },
  ]) {
    const pane = await open(t, { props: { open: asked } });
    assert.equal(notice(pane), CHANGED);
    assert.doesNotMatch(await pane.frame(), /ctrl\+s/);
  }
  const same = await open(t, { props: { open: { first: 6, last: 6, code: '+TWO' } } });
  assert.match(await same.frame(), /Comment on line 2/);
});

test('lines picked with Shift that a new diff puts in two hunks take no comment', async (t) => {
  const pane = await open(t);
  await pane.press('down', 'shift+down', 'shift+down');
  const head = TWO_HUNKS.slice(0, TWO_HUNKS.indexOf('@@'));
  await readAgain(pane, { ok: true, diff: `${head}@@ -1 +1 @@\n one\n@@ -10 +10 @@\n ten\n` });
  await pane.press('return');
  assert.equal(notice(pane), CHANGED);
  assert.doesNotMatch(await pane.frame(), /ctrl\+s/);
  later(t);
  await pane.press('return');
  assert.match(await pane.frame(), /Comment on line 10/);
});

test('the highlight goes with its line, and an Enter right after the change does nothing', async (t) => {
  const pane = await open(t);
  await pane.press(...toAdded);
  const head = TWO_HUNKS.slice(0, TWO_HUNKS.indexOf('@@'));
  await readAgain(pane, { ok: true, diff: `${head}@@ -1,3 +1,5 @@\n+zero\n+half\n one\n-two\n+TWO\n three\n@@ -10,1 +12,3 @@\n ten\n+eleven\n+twelve\n` });
  assert.ok((await pane.frame()).split('\n').some((line) => line.includes('›') && line.includes('+ TWO')));
  await pane.press('return');
  assert.doesNotMatch(await pane.frame(), /ctrl\+s/);
  later(t);
  await pane.press('return');
  assert.match(await pane.frame(), /Comment on line 4/);
});

test('the same diff read again changes nothing, and Enter is taken at once', async (t) => {
  const pane = await open(t);
  await pane.press(...toAdded);
  await readAgain(pane, { ok: true, diff: TWO_HUNKS });
  await pane.press('return');
  assert.match(await pane.frame(), /Comment on line 2/);
});

test('a field that was canceled does not open again when the diff comes back', async (t) => {
  const pane = await open(t, { props: { open: { first: 6, last: 6 } } });
  await pane.press('escape');
  await readAgain(pane, { error: 'busy' });
  assert.match(await pane.frame(), /This diff takes no comments\./);
  await readAgain(pane, { ok: true, diff: TWO_HUNKS });
  assert.match(await pane.frame(), /\+ TWO/);
  assert.doesNotMatch(await pane.frame(), /ctrl\+s/);
});

test('what there was no room for in one file is not shown as written on another', async (t) => {
  const project = `pane${++projects}`;
  keep(project, ...Array.from({ length: 200 }, (_, at) => kept(`m${at}`, { path: 'other.ts' })));
  const first = await open(t, { props: { at: { id: project, repo: REPO } } });
  await first.press('down', 'return');
  await first.type('over');
  const other = await open(t, { props: { at: { id: project, repo: REPO }, path: 'src/a.ts', where: 'staged' } });
  await other.press('down', 'return');
  assert.equal(notice(other), 'What you wrote on src/b.ts is not added yet: there is no room for it.');
  assert.doesNotMatch(await other.frame(), /ctrl\+s|over/);
});
