// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the issues (src/views/forges/issue-list.tsx), with a service that is made up.
import { ISSUE_STATES, type IssueState } from '@axiboard/shared/issues-model';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { IssuesView } from '../../../src/views/forges/issues';
import type { Cursor, IssueListing, IssueService, ListFilter } from '../../../src/views/forges/issue-service';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { EMPTY_LISTING, fakeService, filterOf, line, startItem } from './issue-fixtures';

const SESSION = { sessionId: 's1', name: 'Fix it', projectPath: '/work/repo', modified: null };
const LINK = { file: 'issues', itemText: 'o/r#7', sessionId: 's1', kind: 'started', at: '2030-01-01T00:00:00Z' };

interface Shown {
  readonly answers?: Answers;
  readonly options?: FakeLinkOptions;
  readonly target?: ViewTarget;
}

async function show(t: TestContext, service: IssueService, { answers = {}, options = {}, target = { projectId: 'p1' } }: Shown = {}): Promise<Rendered> {
  const link = createFakeLink(
    {
      'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true, gitlab: true }]),
      'get-project-plan': { links: [LINK] },
      'get-projects': [{ projectPath: '/work/repo', sessions: [SESSION] }],
      'get-session-states': [],
      ...answers,
    },
    options,
  );
  const screen = await renderInShell(<IssuesView service={service} target={target} focused />, createHosts(link, 'issues', target), { width: 160, height: 36 });
  t.after(() => screen.destroy());
  return screen;
}

const listingService = (list: ListFilter['list'], given: Partial<ListFilter> = {}): IssueService => fakeService({ filter: filterOf(list, given) }).service;

const fixed = (listing: Partial<IssueListing>, given: Partial<ListFilter> = {}): IssueService => listingService(() => Promise.resolve({ ...EMPTY_LISTING, ...listing }), given);

const hasHint = (screen: Rendered, label: string): boolean => screen.hints().some((hint) => hint.label === label);

test('each issue says where it stands, with its labels, its milestone and the counts above', async (t) => {
  const items = [line({ number: 1, title: 'First bug', comments: 2, confidential: true, milestone: 'v2', assignees: ['cat', 'dan'], labels: [{ name: 'bug', color: 'ff0000' }] }), line({ number: 2, title: 'Old one', open: false, author: 'bob' })];
  const screen = await show(t, fixed({ items, counts: '1 open, 1 closed' }));
  const frame = await screen.frame();
  assert.match(frame, /1 open, 1 closed/);
  assert.match(frame, /● #1 First bug/);
  assert.match(frame, /● bug/);
  assert.match(frame, /open · confidential · ann · milestone v2 · 2 comments · assigned to cat, dan/);
  assert.match(frame, /✓ #2 Old one/);
  assert.match(frame, /closed · bob/);
  assert.ok(!hasHint(screen, 'load more'));
  assert.ok(!hasHint(screen, 'clear'));
  assert.doesNotMatch(frame, /f changes or clears it/);
});

test('the tabs choose the state, and r reads again', async (t) => {
  const states: IssueState[] = [];
  const seen = (state: IssueState): ListFilter =>
    filterOf(
      () => {
        states.push(state);
        return Promise.resolve(EMPTY_LISTING);
      },
      { withState: seen },
      state,
    );
  const screen = await show(t, fakeService({ filter: seen('opened') }).service);
  assert.match(await screen.frame(), /No issues\./);
  assert.ok(!hasHint(screen, 'start'));
  await screen.press('right');
  await screen.press('r');
  assert.deepEqual(states, ['opened', 'closed', 'closed']);
});

test('a tab that is no state shows the open ones', async (t) => {
  const asked: IssueState[] = [];
  const service = listingService(() => Promise.resolve(EMPTY_LISTING), {
    withState: (state) => {
      asked.push(state);
      return filterOf(() => Promise.resolve(EMPTY_LISTING));
    },
  });
  const screen = await show(t, service);
  Object.defineProperty(ISSUE_STATES, 'find', { configurable: true, value: () => undefined });
  t.after(() => {
    Reflect.deleteProperty(ISSUE_STATES, 'find');
  });
  await screen.press('right');
  assert.deepEqual(asked, ['opened']);
});

test('m loads the next page, and reading again reads as many pages as there are', async (t) => {
  const asked: Cursor[] = [];
  const pages: { next: Cursor } = { next: 'c1' };
  const service = listingService((_link, _ref, after) => {
    asked.push(after);
    const first = after === null;
    return Promise.resolve({ ...EMPTY_LISTING, items: [line({ number: first ? 1 : 2, title: first ? 'On page one' : 'On page two' })], next: first ? pages.next : null });
  });
  const screen = await show(t, service);
  assert.ok(hasHint(screen, 'load more'));
  await screen.press('m');
  const frame = await screen.frame();
  assert.match(frame, /On page one/);
  assert.match(frame, /On page two/);
  // The next page alone is read.
  assert.deepEqual(asked, [null, 'c1']);
  assert.ok(!hasHint(screen, 'load more'));
  await screen.press('r');
  assert.deepEqual(asked, [null, 'c1', null, 'c1']);
  pages.next = null;
  await screen.press('r');
  assert.deepEqual(asked, [null, 'c1', null, 'c1', null]);
});

test('f opens the filters: what they answer is listed, and left, they change nothing', async (t) => {
  const named = (title: string, given: Partial<ListFilter> = {}): ListFilter => filterOf(() => Promise.resolve({ ...EMPTY_LISTING, items: [line({ title })] }), { key: title, ...given });
  const answers: (ListFilter | null)[] = [null, named('Found by menu')];
  const screen = await show(t, fakeService({ filter: named('All of them', { choose: () => Promise.resolve(answers.shift() ?? null) }) }).service);
  await screen.press('f');
  assert.match(await screen.frame(), /All of them/);
  await screen.press('f');
  assert.match(await screen.frame(), /Found by menu/);
});

test('a search that is made is said above the list, and a filter that cannot be read is said', async (t) => {
  const searched = filterOf(() => Promise.resolve(EMPTY_LISTING), { key: 'q', shown: 'Search: words' });
  const filter = filterOf(() => Promise.resolve(EMPTY_LISTING), { search: () => Promise.resolve(searched), choose: () => Promise.reject(new Error('No list.')) });
  const screen = await show(t, fakeService({ filter }).service);
  await screen.press('f');
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'No list.');
  await screen.press('/');
  assert.match(await screen.frame(), /Search: words · f changes or clears it/);
});

test('n opens the new issue page', async (t) => {
  let asked = 0;
  const { service } = fakeService({
    templates: () => {
      asked += 1;
      return Promise.resolve({ templates: [], create: () => ({}) });
    },
  });
  const screen = await show(t, service);
  await screen.press('n');
  assert.match(await screen.frame(), /Describe the issue/);
  await screen.press('escape');
  assert.match(await screen.frame(), /No issues\./);
  assert.equal(asked, 1);
});

test('enter opens the issue under the cursor, and escape comes back', async (t) => {
  const read: number[] = [];
  const { service } = fakeService({
    filter: filterOf(() => Promise.resolve({ ...EMPTY_LISTING, items: [line({ number: 12, title: 'Open me' })] })),
    read: (_link, _ref, number) => {
      read.push(number);
      return Promise.reject(new Error('No such issue.'));
    },
  });
  const screen = await show(t, service, { target: { projectId: 'p1', focusOn: {} } });
  await screen.press('return');
  assert.match(await screen.frame(), /Error: No such issue\./);
  assert.deepEqual(read, [12]);
  await screen.press('escape');
  assert.match(await screen.frame(), /Open me/);
});

const STARTABLE = [line({ number: 7, title: 'Broken', url: 'https://example.test/issues/7', start: startItem() })];
const ALONE = { missing: ['start-agent-duel'] as const };

test('s on a row opens the new session form with the message and the item', async (t) => {
  const screen = await show(t, fixed({ items: STARTABLE }), { options: ALONE });
  await screen.press('s');
  assert.deepEqual(screen.place(), { viewId: 'sessions.new', target: { projectId: 'p1', focusOn: { prompt: 'Work on it.', planFile: 'issues', planText: 'o/r#7' } } });
});

test('a row counts the sessions that worked on it, and v opens the one', async (t) => {
  const screen = await show(t, fixed({ items: STARTABLE }));
  assert.match(await screen.frame(), /1 session/);
  await screen.press('v');
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's1' } });
});

test('the menu of a row starts, opens the sessions and copies the address', async (t) => {
  const screen = await show(t, fixed({ items: STARTABLE }), { options: ALONE });
  await screen.press('.');
  const menu = await screen.frame();
  for (const words of ['Issue #7', 'Start a session on this…', 'Sessions that worked on this', 'Copy the address']) assert.ok(menu.includes(words), words);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'sessions.new');
});

test('the menu of a row opens the sessions that worked on it', async (t) => {
  const screen = await show(t, fixed({ items: STARTABLE }));
  await screen.press('.');
  await screen.click('Sessions that worked on this');
  assert.equal(screen.place().viewId, 'sessions.chat');
});

test('a right click opens the menu, which copies the address alone where nothing can be started', async (t) => {
  const screen = await show(t, fixed({ items: [line({ number: 3, title: 'No repository' })] }));
  await screen.rightClick('No repository');
  const menu = await screen.frame();
  assert.doesNotMatch(menu, /Start a session/);
  assert.doesNotMatch(menu, /Sessions that worked/);
  await screen.press('return');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /Sent to the clipboard|cannot copy/);
});

test('s on a row of no known repository says so', async (t) => {
  const screen = await show(t, fixed({ items: [line({ number: 3, title: 'No repository' })] }));
  await screen.press('s');
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'The forge did not say which repository this is.');
});
