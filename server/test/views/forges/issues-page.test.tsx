// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page (src/views/forges/issue-page.tsx), with a service that is made up.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { IssuesView } from '../../../src/views/forges/issues';
import type { IssueAction, IssueRead, IssueService } from '../../../src/views/forges/issue-service';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { madeUpNetwork } from '../../support/picture-network';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { fakeService, issueRead, message, page, side, startItem, type FakeService } from './issue-fixtures';

const TARGET = { projectId: 'p1', focusOn: { number: '7' } };
const LINK = { file: 'issues', itemText: 'o/r#7', sessionId: 's1', kind: 'ticked', at: '2030-01-01T00:00:00Z' };

interface Shown {
  readonly answers?: Answers;
  readonly options?: FakeLinkOptions;
}

async function show(t: TestContext, service: IssueService, { answers = {}, options = {} }: Shown = {}): Promise<Rendered> {
  const link = createFakeLink({ 'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true }]), 'get-project-plan': {}, 'get-session-states': [], ...answers }, options);
  const screen = await renderInShell(<IssuesView service={service} target={TARGET} focused />, createHosts(link, 'issues', TARGET), { width: 140, height: 40 });
  t.after(() => screen.destroy());
  return screen;
}

const REPLY = message({
  edit: (body) => ({ kind: 'edit', body }),
  remove: { kind: 'remove' },
  hide: (reason) => ({ kind: 'hide', reason }),
  show: { kind: 'show' },
  reactions: [
    { label: '👍 +1', mine: false, change: { kind: 'react' } },
    { label: '👎 -1', mine: true, change: { kind: 'unreact' } },
  ],
});

const full = (given: Partial<IssueRead> = {}): IssueRead =>
  issueRead({
    page: page({ confidential: true, labels: [{ name: 'bug', color: 'ff0000' }], facts: ['Assigned to ann'], body: 'The description text' }),
    facts: ['Participants: ann'],
    entries: [
      { kind: 'event', key: 'e0', text: 'bob added the bug label', at: null },
      { kind: 'comment', key: 'm1', byline: 'carol', at: null, marks: ' · edited', body: 'Same here', reactions: '+1 2' },
      { kind: 'comment', key: 'm2', byline: 'dave', at: null, marks: '', body: '', reactions: '' },
    ],
    messages: new Map([
      ['description', message({ author: 'ann', body: 'The description text', edit: (body) => ({ kind: 'body', body }) })],
      ['m1', REPLY],
    ]),
    hasMore: true,
    sides: [side()],
    states: [{ confirm: 'As completed', title: 'Close issue', text: 'It is closed.', destructive: true, params: { kind: 'close' } }],
    ...given,
  });

function reading(read: () => IssueRead): FakeService & { pages: number[] } {
  const pages: number[] = [];
  const fake = fakeService({
    read: (_link, _ref, _number, count) => {
      pages.push(count);
      return Promise.resolve(read());
    },
  });
  return { ...fake, pages };
}

/** Opens the menu of the page and chooses by the words on screen. */
async function choose(screen: Rendered, words: string): Promise<void> {
  await screen.press('.');
  await screen.click(words);
}

const said = (screen: Rendered): string => screen.hosts.dialogs.notice.get()?.text ?? '';

test('the page shows the head, its labels, the lines of the sidebar, the description and the timeline', async (t) => {
  const screen = await show(t, reading(full).service);
  const frame = await screen.frame();
  assert.match(frame, /#7 Broken thing/);
  assert.match(frame, /Open · confidential · #7 · ann opened/);
  assert.match(frame, /● bug/);
  assert.match(frame, /Assigned to ann/);
  assert.match(frame, /Participants: ann/);
  assert.match(frame, /Description/);
  assert.match(frame, /bob added the bug label/);
  assert.match(frame, /carol/);
  await screen.press('down', 'down', 'down');
  assert.match(await screen.frame(), /No description provided\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'pictures'));
});

test('a closed issue with no text says so, and only its address can be taken', async (t) => {
  const bare = () => issueRead({ page: page({ open: false }), comment: null, title: null });
  const screen = await show(t, reading(bare).service);
  const frame = await screen.frame();
  assert.match(frame, /Closed · #7 · ann opened/);
  assert.match(frame, /No description provided\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'load more'));
  await screen.press('.');
  const menu = await screen.frame();
  assert.match(menu, /Copy the address/);
  assert.doesNotMatch(menu, /Edit title|Comment|Start a session/);
  await screen.press('return');
  assert.match(said(screen), /Sent to the clipboard|cannot copy/);
  await screen.press('c');
  assert.equal(said(screen), 'Sign in to GitHub to comment.');
  await screen.press('s');
  assert.equal(said(screen), 'The forge did not say which repository this is.');
  await screen.press('v');
  assert.equal(said(screen), 'No session has worked on this yet.');
});

test('m loads more of the timeline, and r reads again', async (t) => {
  const { service, pages } = reading(full);
  const screen = await show(t, service);
  await screen.press('m');
  await screen.press('r');
  assert.deepEqual(pages, [1, 2, 2]);
});

test('c writes a comment, and the issue is read again', async (t) => {
  const { service, pages, edits } = reading(full);
  const screen = await show(t, service);
  await screen.press('c');
  assert.match(await screen.frame(), /Comment on #7/);
  await screen.type('Me too');
  await screen.press('ctrl+s');
  assert.deepEqual(edits, [{ kind: 'comment', body: 'Me too' }]);
  assert.equal(pages.length, 2);
});

test('escape keeps what was written, and comes back to the page, not to the list', async (t) => {
  const { service, edits } = reading(full);
  const screen = await show(t, service);
  await screen.press('c');
  await screen.type('Half');
  await screen.press('escape');
  assert.match(await screen.frame(), /#7 Broken thing/);
  await screen.press('c');
  assert.match(await screen.frame(), /Half/);
  assert.deepEqual(edits, []);
});

test('the menu of the page offers what the account may do', async (t) => {
  const { service, edits } = reading(full);
  const screen = await show(t, service);
  await screen.press('.');
  await screen.press('return');
  assert.match(await screen.frame(), /Comment on #7/);
  await screen.press('escape');

  await choose(screen, 'Edit title');
  assert.match(await screen.frame(), /enter saves/);
  await screen.press('escape');

  await choose(screen, 'Edit description');
  assert.match(await screen.frame(), /The description text/);
  await screen.type(' now');
  await screen.press('ctrl+s');
  assert.deepEqual(edits.at(-1), { kind: 'body', body: 'The description text now' });

  await choose(screen, 'Labels…');
  assert.match(await screen.frame(), /\[ ] ui/);
  await screen.press('escape');

  await choose(screen, 'Close issue: As completed');
  assert.match(await screen.frame(), /Close issue #7[\s\S]*It is closed\./);
  await screen.press('n');

  await choose(screen, 'Comment, then close issue');
  assert.match(await screen.frame(), /Close issue #7 with a comment/);
  await screen.type('Done');
  await screen.press('ctrl+s');
  assert.deepEqual(edits.slice(-2), [{ kind: 'comment', body: 'Done' }, { kind: 'close' }]);

  await choose(screen, 'Copy the address');
  assert.match(said(screen), /Sent to the clipboard|cannot copy/);
});

/** The cursor on carol's comment, and its menu. */
async function onReply(screen: Rendered): Promise<void> {
  await screen.press('home', 'down', 'down', 'return');
}

test('a comment is copied, quoted, edited, hidden, shown, reacted to and deleted after a yes', async (t) => {
  const { service, edits } = reading(full);
  const screen = await show(t, service);
  await onReply(screen);
  const menu = await screen.frame();
  for (const words of ["carol's comment", 'Copy link', 'Quote reply', 'Edit', 'Hide…', 'Show comment', 'Add a reaction', 'Delete…']) assert.ok(menu.includes(words), words);
  await screen.press('return');
  assert.match(said(screen), /Sent to the clipboard|cannot copy/);

  await onReply(screen);
  await screen.click('Quote reply');
  assert.match(await screen.frame(), /> Same here/);
  await screen.press('escape');

  await onReply(screen);
  await screen.click('Edit');
  await screen.type('!');
  await screen.press('ctrl+s');
  assert.deepEqual(edits.at(-1), { kind: 'edit', body: 'Same here!' });

  await onReply(screen);
  await screen.click('Hide…');
  await screen.press('return');
  assert.deepEqual(edits.at(-1), { kind: 'hide', reason: 'SPAM' });

  await onReply(screen);
  await screen.click('Show comment');
  assert.deepEqual(edits.at(-1), { kind: 'show' });

  await onReply(screen);
  await screen.click('Add a reaction');
  assert.match(await screen.frame(), /yours: take it back/);
  await screen.press('return');
  assert.deepEqual(edits.at(-1), { kind: 'react' });

  await onReply(screen);
  await screen.click('Delete…');
  assert.match(await screen.frame(), /Delete this comment\? It cannot be undone\./);
  await screen.press('y');
  assert.deepEqual(edits.at(-1), { kind: 'remove' });
});

test('the description has its own menu, and an event has the page menu', async (t) => {
  const { service, edits } = reading(full);
  const screen = await show(t, service);
  await screen.press('return');
  await screen.click('Edit');
  assert.match(await screen.frame(), /Edit description/);
  await screen.type('.');
  await screen.press('ctrl+s');
  assert.deepEqual(edits, [{ kind: 'body', body: 'The description text.' }]);
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /Issue #7/);
});

test('the text of a hidden comment is shown when asked', async (t) => {
  const hidden = () =>
    full({
      entries: [{ kind: 'comment', key: 'm1', byline: 'carol', at: null, marks: '', body: '*This comment was hidden: spam.*', reactions: '' }],
      messages: new Map([['m1', message({ hidden: 'spam', body: 'Buy this' })]]),
    });
  const screen = await show(t, reading(hidden).service);
  await screen.press('down');
  assert.match(await screen.frame(), /This comment was hidden: spam\./);
  await screen.press('return');
  await screen.click('Show it');
  assert.match(await screen.frame(), /Buy this/);
});

test('i shows the pictures of the page, and the menus offer them', async (t) => {
  madeUpNetwork(t, () => ({ status: 404 }));
  const pictured = () => full({ messages: new Map([['description', message({ pictures: [{ url: 'https://pictures.example.test/a.png', alt: '' }] })]]) });
  const screen = await show(t, reading(pictured).service);
  assert.match(await screen.frame(), /1 picture/);
  await screen.press('i');
  assert.match(await screen.frame(), /Picture 1 of 1/);
  await screen.press('escape');
  assert.match(await screen.frame(), /#7 Broken thing/);
  await choose(screen, 'Pictures…');
  assert.match(await screen.frame(), /Picture 1 of 1/);
  await screen.press('escape');
  await screen.press('return');
  await screen.click('Pictures…');
  assert.match(await screen.frame(), /Picture 1 of 1/);
});

test('s starts a session, v opens the ones that worked on it, and the menu has both', async (t) => {
  const sessions = { 'get-project-plan': { links: [LINK] }, 'get-projects': [{ projectPath: '/work/repo', sessions: [{ sessionId: 's1', name: 'Did it', projectPath: '/work/repo', modified: null }] }] };
  const screen = await show(t, reading(() => full({ start: startItem() })).service, { answers: sessions, options: { missing: ['start-agent-duel'] } });
  assert.match(await screen.frame(), /1 session worked on this: v/);
  await screen.press('.');
  const menu = await screen.frame();
  assert.match(menu, /Start a session on this…/);
  assert.match(menu, /Sessions that worked on this/);
  await screen.press('escape');
  await screen.press('s');
  assert.equal(screen.place().viewId, 'sessions.new');
  await screen.press('v');
  assert.equal(screen.place().viewId, 'sessions.chat');
});

const deleting: IssueAction = { title: 'Delete issue…', gone: true, ask: () => Promise.resolve({ kind: 'delete' }) };

test('a deleted issue goes back to the list', async (t) => {
  const { service, edits } = reading(() => full({ actions: [deleting] }));
  const screen = await show(t, service);
  await choose(screen, 'Delete issue…');
  assert.deepEqual(edits, [{ kind: 'delete' }]);
  assert.match(await screen.frame(), /No issues\./);
});

test('a merge request of this project opens, another one has its address copied', async (t) => {
  const related = [
    { number: 3, title: 'Fix', state: 'opened', url: 'https://git.example.test/g/p/-/merge_requests/3', here: true },
    { number: 4, title: 'Else', state: 'merged', url: 'https://git.example.test/g/x/-/merge_requests/4', here: false },
  ];
  const screen = await show(t, reading(() => full({ related })).service);
  await choose(screen, 'Merge requests that mention it…');
  await screen.press('down', 'return');
  assert.match(said(screen), /Sent to the clipboard|cannot copy/);
  await choose(screen, 'Merge requests that mention it…');
  await screen.press('escape');
  await choose(screen, 'Merge requests that mention it…');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'gitlab.mrs', target: { projectId: 'p1', folder: '/work/repo', focusOn: { iid: '3' } } });
});

test('the pictures of a hidden comment are not offered until its text is asked for', async (t) => {
  const hidden = () =>
    full({
      entries: [{ kind: 'comment', key: 'm1', byline: 'carol', at: null, marks: '', body: '*This comment was hidden: spam.*', reactions: '' }],
      messages: new Map([['m1', message({ hidden: 'spam', body: 'Buy this', pictures: [{ url: 'https://pictures.example.test/ad.png', alt: '' }] })]]),
    });
  const screen = await show(t, reading(hidden).service);
  assert.ok(!screen.hints().some((hint) => hint.label === 'pictures'));
  await screen.press('down', 'return');
  assert.doesNotMatch(await screen.frame(), /Pictures…/);
  await screen.click('Show it');
  assert.ok(screen.hints().some((hint) => hint.label === 'pictures'));
});

test('a delete answered after the page was left takes no other page away', async (t) => {
  let answer = (): void => undefined;
  const { service } = reading(() => full({ actions: [deleting] }));
  const slow: IssueService = {
    ...service,
    edit: () =>
      new Promise((resolve) => {
        answer = () => resolve({ ok: true });
      }),
  };
  const screen = await show(t, slow);
  await choose(screen, 'Delete issue…');
  await screen.press('escape');
  assert.match(await screen.frame(), /No issues\./);
  await screen.press('n');
  assert.match(await screen.frame(), /New issue/);
  await screen.run(() => answer());
  assert.match(await screen.frame(), /New issue/);
});

test('an issue asked for by its address is read from the remote of that address', async (t) => {
  const remotes: (string | undefined)[] = [];
  const { service } = fakeService({
    read: (_link, ref) => {
      remotes.push(ref.remote);
      return Promise.resolve(issueRead());
    },
  });
  const link = createFakeLink({ 'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true }]), 'get-project-plan': {}, 'get-session-states': [] });
  const target = { projectId: 'p1', focusOn: { number: '7', remote: 'upstream' } };
  const screen = await renderInShell(<IssuesView service={service} target={target} focused />, createHosts(link, 'issues', target), { width: 140, height: 40 });
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /#7 Broken thing/);
  assert.deepEqual([...new Set(remotes)], ['upstream']);
});
