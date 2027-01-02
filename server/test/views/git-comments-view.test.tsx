// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the comments of a repository: which ones go, to which running session, the message as it will be, put in
// its prompt and never sent, or copied.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { chatDraft } from '../../src/ui/drafts';
import { HostContext } from '../../src/ui/host';
import { CommentsView } from '../../src/views/git/comments-view';
import { storeOf } from '../../src/views/git/comments-data';
import { askedComment } from '../../src/views/git/scope';
import type { ComputerMethod } from '../../src/link/computer-methods';
import { createFakeLink, type Answers } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';
import { change, keys, open, repository, type Opened } from './git-fixtures';
import { answers, keep, kept, keptIn, REPO, SESSION, TWO_HUNKS } from './git-comments-fixtures';
import { answer, notice, titleOfDialog } from './screen';

const OTHER = { sessionId: 's2', title: 'Other', cli: 'opencode', isHere: false, state: 'working' };

const draft = (_id: unknown, how: unknown): unknown => ({ ok: true, text: how === 'copy' ? 'MESSAGE of the comments' : 'typed', isAdded: false });

const COMPUTER = { 'get-diff-comment-sessions': [SESSION, OTHER], 'draft-diff-comments': draft };

const ENGINE = { 'get-session-states': [{ sessionId: 's1' }, { sessionId: 's2' }] };

let projects = 0;

const project = (): string => `list${++projects}`;

interface Asked {
  readonly computer?: Partial<Record<ComputerMethod, unknown>>;
  readonly engine?: Answers;
  readonly from?: string;
}

const view = (id: string, { computer = {}, engine = {}, from }: Asked = {}): Promise<Opened> => open('git.comments', answers({ ...ENGINE, ...engine }), { target: { projectId: id, folder: REPO, ...(from === undefined ? {} : { focusOn: { from } }) }, computer: { ...COMPUTER, ...computer }, width: 140 });

const typed = (opened: Opened): (readonly unknown[])[] => opened.link.callsOf('draft-diff-comments').filter((call) => call[1] !== 'copy');

test('lists the comments, says who gets them and shows the message, with what was sent before left unchosen', async () => {
  const id = project();
  keep(id, kept('a'), kept('b', { code: '+GONE', put: { sessionId: 's2', title: 'Other', at: 5 } }), kept('c', { repo: '/other' }));
  const opened = await view(id);
  const screen = await opened.see();
  assert.match(screen, /Comments \(2\) · \/work\/app/);
  assert.match(screen, /1 more in other repositories of this project\./);
  // The session the comments last went to is picked again.
  assert.match(screen, /Session: Other \(working, in another folder\)/);
  assert.match(screen, /\[x] Line 2: words of a/);
  assert.match(screen, /\[ ] Line 2: words of b/);
  assert.match(screen, /The message[\s\S]*MESSAGE of the comments/);
  await opened.destroy();
});

test('space chooses and unchooses, and with none chosen there is no message', async () => {
  const id = project();
  keep(id, kept('a'));
  const opened = await view(id);
  const off = await keys(opened, 'space');
  assert.match(off, /\[ ] Line 2: words of a/);
  assert.match(off, /Choose at least one comment\./);
  await keys(opened, 'p');
  assert.equal(typed(opened).length, 0);
  assert.match(await keys(opened, 'space'), /\[x] Line 2: words of a/);
  await opened.destroy();
});

test('p puts the chosen ones in the prompt of the session, once, and marks them', async () => {
  const id = project();
  keep(id, kept('a'));
  let done = (): void => undefined;
  const waits = new Promise((resolve) => {
    done = (): void => resolve({ ok: true, text: 'typed', isAdded: true });
  });
  const slow = (_id: unknown, how: unknown): unknown => (how === 'type' ? waits : { ok: true, text: 'MESSAGE', isAdded: false });
  const opened = await view(id, { computer: { 'draft-diff-comments': slow } });
  await keys(opened, 'p', 'p');
  assert.match(await opened.see(), /Putting them in the prompt…/);
  await opened.run(() => done());
  assert.match(await opened.see(), /Added after what was already in the prompt of “Fix the cart”\. Not sent\./);
  assert.equal(typed(opened).length, 1);
  assert.deepEqual(typed(opened)[0]?.[0], 's1');
  assert.equal(keptIn(id)[0]?.put?.sessionId, 's1');
  assert.match(await opened.see(), /In the prompt of “Fix the cart”/);
  await opened.destroy();
});

test('what the engine refuses is said, and a session that asks something takes nothing', async () => {
  const id = project();
  keep(id, kept('a'));
  const refused = await view(id, { computer: { 'draft-diff-comments': (_id: unknown, how: unknown) => (how === 'type' ? { error: 'This session is working.' } : { ok: true, text: 'MESSAGE', isAdded: false }) } });
  assert.match(await keys(refused, 'p'), /This session is working\./);
  assert.equal(keptIn(id)[0]?.put, undefined);
  await refused.destroy();
  const asking = await view(id, { engine: { 'get-session-states': [{ sessionId: 's1', attention: true }], 'get-confirmations': [], 'get-asked-permission': { tool: 'Bash' }, 'read-session-tail': {} } });
  await keys(asking, 'p');
  assert.match(notice(asking) ?? '', /Not sent: Claude Code is asking something/);
  assert.equal(typed(asking).length, 0);
  await asking.destroy();
});

test('with OpenCode they go in the box of its Chat, after what is there', async () => {
  const id = project();
  keep(id, kept('a'));
  const opened = await view(id, { computer: { 'get-diff-comment-sessions': [OTHER] } });
  await keys(opened, 'p');
  assert.equal(opened.hosts.stores.drafts.read(chatDraft('s2')), 'typed');
  assert.match(await opened.see(), /It is in the Chat of “Other”, not sent\./);
  await keys(opened, 'p');
  assert.equal(opened.hosts.stores.drafts.read(chatDraft('s2')), 'typed\ntyped');
  await opened.destroy();
});

test('s picks another session, y copies the message', async () => {
  const id = project();
  keep(id, kept('a'));
  const opened = await view(id);
  await keys(opened, 's');
  assert.equal(titleOfDialog(opened), 'Session');
  await answer(opened, null);
  assert.match(await opened.see(), /Session: Fix the cart/);
  await keys(opened, 's');
  await answer(opened, 's2');
  assert.match(await opened.see(), /Session: Other/);
  await keys(opened, 'y');
  assert.ok(notice(opened));
  await opened.destroy();
});

test('with no session they can still be copied, and what cannot be read is said', async () => {
  const id = project();
  keep(id, kept('a'));
  const none = await view(id, { computer: { 'get-diff-comment-sessions': [] } });
  assert.match(await none.see(), /No session of this project is running\. Start one, or copy them\./);
  assert.match(await none.see(), /MESSAGE of the comments/);
  await keys(none, 'p', 's');
  assert.equal(titleOfDialog(none), undefined);
  await none.destroy();
  const failed = await view(id, { computer: { 'get-diff-comment-sessions': { error: 'No such project.' }, 'draft-diff-comments': { error: 'This message would be too long.' } } });
  assert.match(await failed.see(), /No such project\./);
  assert.match(await failed.see(), /This message would be too long\./);
  await keys(failed, 'y');
  assert.equal(notice(failed), undefined);
  await failed.destroy();
  const slow = await view(id, { computer: { 'get-diff-comment-sessions': () => new Promise(() => {}) } });
  assert.match(await slow.see(), /Reading the sessions…/);
  await slow.destroy();
});

test('the sessions are read again when one changes', async () => {
  const id = project();
  keep(id, kept('a'));
  const opened = await view(id);
  const before = opened.link.callsOf('get-diff-comment-sessions').length;
  await opened.run(() => {
    opened.link.emit('cli-busy-state', 's1', true);
    return sleep(30);
  });
  assert.ok(opened.link.callsOf('get-diff-comment-sessions').length > before);
  await opened.destroy();
});

test('one that was being written is added from the list, and any is removed there after a yes', async () => {
  const id = project();
  keep(id, kept('a', { text: '', draft: 'half' }), kept('b', { code: '+eleven', new: [11, 11], before: 'ten', after: 'twelve' }));
  const opened = await view(id);
  assert.match(await opened.see(), /Not added yet/);
  await keys(opened, 'a');
  assert.equal(notice(opened), 'Comment added, 2 in all.');
  assert.match(await opened.see(), /\[x] Line 2: half/);
  await keys(opened, 'd');
  await answer(opened, false);
  assert.equal(keptIn(id).length, 2);
  await keys(opened, 'd');
  await answer(opened, true);
  assert.equal(keptIn(id).length, 1);
  await keys(opened, 'd');
  await answer(opened, true);
  assert.match(await opened.see(), /No comments\./);
  await keys(opened, 'space', 'a', 'd');
  assert.equal(titleOfDialog(opened), undefined);
  await opened.destroy();
});

test('enter shows a comment in its diff, and says so of one whose lines are gone', async () => {
  const id = project();
  keep(id, kept('a'), kept('b', { code: '+GONE', path: 'z.ts' }));
  const opened = await view(id, { from: REPO });
  await keys(opened, 'down', 'return');
  assert.equal(notice(opened), 'Its lines are not in the diff any more.');
  await keys(opened, 'up', 'return');
  assert.deepEqual(opened.place(), { viewId: 'git.changes', target: { projectId: id, folder: REPO } });
  assert.deepEqual(askedComment(id), { repo: REPO, path: 'src/b.ts', where: 'unstaged', id: 'a' });
  await opened.destroy();
  const all = await view(id);
  await keys(all, 'return');
  assert.deepEqual(all.place().target, { projectId: id });
  await all.destroy();
});

test('right reads the message to its end, and escape comes back, then leaves', async () => {
  const id = project();
  keep(id, kept('a', { draft: 'being changed' }));
  const opened = await view(id);
  assert.match(await opened.see(), /Being changed[\s\S]*being changed/);
  await keys(opened, 'right', 'down', 'space');
  assert.equal(keptIn(id)[0]?.text, 'words of a');
  await keys(opened, 'left', 'right', 'escape', 'escape');
  assert.equal(opened.place().viewId, 'git.comments');
  await opened.destroy();
});

test('with no project and no folder there is nothing to list', async () => {
  const opened = await open('git.comments', answers(ENGINE), { target: {}, computer: COMPUTER });
  assert.match(await opened.see(), /No comments\./);
  await opened.destroy();
});

function broken(t: TestContext): string {
  const made = mkdtempSync(join(tmpdir(), 'comments-'));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  const file = join(made, 'taken');
  writeFileSync(file, '');
  return file;
}

test('comments that cannot be saved say so', async (t) => {
  const id = project();
  const dataDir = broken(t);
  storeOf(dataDir, id).store.save(kept('a'));
  const link = createFakeLink(answers(ENGINE), { computer: COMPUTER });
  const screen = await renderInShell(
    <HostContext.Provider value={{ dataDir, ring: () => undefined }}>
      <CommentsView target={{ projectId: id, folder: REPO }} focused />
    </HostContext.Provider>,
    createHosts(link, 'git.comments', { projectId: id, folder: REPO }),
    { width: 160, height: 30 },
  );
  t.after(() => screen.destroy());
  await screen.run(() => sleep(30));
  assert.match(await screen.frame(), /The comments are not saved on this computer/);
});

test('a diff that cannot be read leaves its comments outdated, and one of the branch is placed by its listing', async () => {
  const fails = (): never => {
    throw new Error('busy');
  };
  const id = project();
  keep(id, kept('a'), kept('b', { where: 'branch' }));
  const dark = await view(id, { engine: { 'get-project-git-diff': fails }, computer: { 'get-branch-changes': fails } });
  assert.match(await dark.see(), /Outdated[\s\S]*Branch · Outdated|Branch · Outdated[\s\S]*Outdated/);
  await dark.destroy();
  const refused = await view(id, { engine: { 'get-project-git-info': { error: 'no such project' } }, computer: { 'get-branch-changes': { error: 'no main branch' } } });
  assert.match(await refused.see(), /Outdated/);
  await refused.destroy();
  const listing = { base: { ref: 'main', commit: 'a'.repeat(40) }, changes: [{ path: 'src/b.ts', status: 'modified' }], left: 0 };
  const placed = await view(id, { engine: { 'get-project-git-info': { repositories: [{ path: REPO, mode: 'in-place', git: true }] } }, computer: { 'get-branch-changes': listing, 'get-branch-diff': { ok: true, diff: TWO_HUNKS } } });
  await placed.see();
  assert.match(await placed.see(), /Branch/);
  assert.equal(placed.link.callsOf('get-branch-diff').length, 1);
  await placed.destroy();
});

test('one whose diff is still read is not said to be gone', async () => {
  const id = project();
  keep(id, kept('a'));
  const opened = await view(id, { engine: { 'get-project-git-diff': () => new Promise(() => {}) } });
  await keys(opened, 'return');
  assert.equal(notice(opened), 'Reading the diff…');
  assert.equal(askedComment(id), undefined);
  await opened.destroy();
});

test('a comment of a file Git says was renamed is listed, placed and sent under the new name', async () => {
  const id = project();
  keep(id, kept('a'), kept('b', { where: 'branch' }));
  const renamed = { path: 'src/c.ts', status: 'renamed', oldPath: 'src/b.ts' };
  const moved = change('src/c.ts', 'RM', { status: 'renamed', oldPath: 'src/b.ts' });
  // What is staged is the move alone.
  const diff = (...call: unknown[]): unknown => ({ diff: call[3] === 'unstaged' ? TWO_HUNKS : 'diff --git a/src/b.ts b/src/c.ts\nrename from src/b.ts\nrename to src/c.ts\n' });
  const listing = { base: { ref: 'main', commit: 'a'.repeat(40) }, changes: [renamed], left: 0 };
  const opened = await view(id, { engine: { 'get-project-git-info': { repositories: [repository({ changes: [moved] })] }, 'get-project-git-diff': diff }, computer: { 'get-branch-changes': listing, 'get-branch-diff': { ok: true, diff: TWO_HUNKS } } });
  await opened.see();
  const screen = await opened.see();
  assert.match(screen, /src\/c\.ts/);
  assert.doesNotMatch(screen, /src\/b\.ts|Outdated/);
  assert.deepEqual(opened.link.callsOf('get-branch-diff')[0]?.[2], { base: 'a'.repeat(40), path: 'src/c.ts', from: 'src/b.ts' });
  assert.deepEqual(opened.link.callsOf('get-project-git-diff')[0]?.slice(2), ['src/c.ts', 'unstaged']);
  await opened.destroy();
});

test('at 80 columns the session a comment went to gives way to the words of the comment', async (t) => {
  const id = project();
  keep(id, kept('a', { text: 'Why not sum()?', put: { sessionId: 's1', title: 'Fix the release of the cart', at: 5 } }));
  const opened = await open('git.comments', answers(ENGINE), { target: { projectId: id, folder: REPO }, computer: COMPUTER, width: 80, height: 24 });
  t.after(() => opened.destroy());
  await opened.see();
  assert.match(await opened.see(), /Line 2: Why not sum\(\)\?/);
});

test('at 80 columns the word Outdated is whole, and the words and the session give way to it', async (t) => {
  const id = project();
  keep(id, kept('a', { code: '+GONE', text: 'a long comment '.repeat(8), put: { sessionId: 's1', title: 'A session with a very long name '.repeat(3), at: 5 } }));
  const opened = await open('git.comments', answers(ENGINE), { target: { projectId: id, folder: REPO }, computer: COMPUTER, width: 80, height: 24 });
  t.after(() => opened.destroy());
  await opened.see();
  assert.match(await opened.see(), /\[ ] Line 2: .*Outdated/);
});
