// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the issues (src/views/forges/issues.tsx), with a service that is made up.
import { ISSUE_STATES, type IssueState } from '@axiboard/shared/issues-model';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { IssuesView } from '../../../src/views/forges/issues';
import type { Cursor, IssueService } from '../../../src/views/forges/issue-service';
import { createFakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { fakeService, line } from './issue-fixtures';

async function show(t: TestContext, service: IssueService, target: ViewTarget = { projectId: 'p1' }): Promise<Rendered> {
  const link = createFakeLink({ 'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true, gitlab: true }]) });
  const screen = await renderInShell(<IssuesView service={service} target={target} focused />, createHosts(link, 'issues', target), { width: 160, height: 36 });
  t.after(() => screen.destroy());
  return screen;
}

/** A service with no issue, which keeps the states it was asked for. */
function listing(): { service: IssueService; states: IssueState[] } {
  const states: IssueState[] = [];
  const { service } = fakeService({
    list: (_link, _ref, state) => {
      states.push(state);
      return Promise.resolve({ items: [], next: null, counts: '' });
    },
  });
  return { service, states };
}

const hasHint = (screen: Rendered, label: string): boolean => screen.hints().some((hint) => hint.label === label);

test('each issue says where it stands, with the counts above', async (t) => {
  const items = [line({ number: 1, title: 'First bug', comments: 2, confidential: true, labels: [{ name: 'bug', color: 'ff0000' }] }), line({ number: 2, title: 'Old one', open: false, author: 'bob' })];
  const { service } = fakeService({ list: () => Promise.resolve({ items, next: null, counts: '1 open, 1 closed' }) });
  const screen = await show(t, service);
  const frame = await screen.frame();
  assert.match(frame, /1 open, 1 closed/);
  assert.match(frame, /● #1 First bug/);
  assert.match(frame, /open · confidential · ann · 2 comments · bug/);
  assert.match(frame, /✓ #2 Old one/);
  assert.match(frame, /closed · bob/);
  assert.ok(!hasHint(screen, 'load more'));
});

test('the tabs choose the state, and r reads again', async (t) => {
  const { service, states } = listing();
  const screen = await show(t, service);
  assert.match(await screen.frame(), /No issues\./);
  await screen.press('right');
  await screen.press('r');
  assert.deepEqual(states, ['opened', 'closed', 'closed']);
});

test('a tab that is no state shows the open ones', async (t) => {
  const { service, states } = listing();
  const screen = await show(t, service);
  Object.defineProperty(ISSUE_STATES, 'find', { configurable: true, value: () => undefined });
  t.after(() => {
    Reflect.deleteProperty(ISSUE_STATES, 'find');
  });
  await screen.press('right');
  assert.deepEqual(states, ['opened']);
});

test('m loads the next page, and reading again reads as many pages as there are', async (t) => {
  const asked: Cursor[] = [];
  const pages: { next: Cursor } = { next: 'c1' };
  const { service } = fakeService({
    list: (_link, _ref, _state, after) => {
      asked.push(after);
      if (after === null) return Promise.resolve({ items: [line({ number: 1, title: 'On page one' })], next: pages.next, counts: '' });
      return Promise.resolve({ items: [line({ number: 2, title: 'On page two' })], next: null, counts: '' });
    },
  });
  const screen = await show(t, service);
  assert.ok(hasHint(screen, 'load more'));
  await screen.press('m');
  const frame = await screen.frame();
  assert.match(frame, /On page one/);
  assert.match(frame, /On page two/);
  assert.deepEqual(asked, [null, null, 'c1']);
  assert.ok(!hasHint(screen, 'load more'));
  pages.next = null;
  await screen.press('r');
  assert.deepEqual(asked, [null, null, 'c1', null]);
});

test('n starts a new issue', async (t) => {
  let asked = 0;
  const { service } = fakeService({
    templates: () => {
      asked += 1;
      return Promise.resolve({ templates: [], create: () => ({}) });
    },
  });
  const screen = await show(t, service);
  await screen.press('n');
  assert.match(await screen.frame(), /New issue/);
  await screen.press('escape');
  assert.equal(asked, 1);
});

test('enter opens the issue under the cursor, and escape comes back', async (t) => {
  const read: number[] = [];
  const { service } = fakeService({
    list: () => Promise.resolve({ items: [line({ number: 12, title: 'Open me' })], next: null, counts: '' }),
    read: (_link, _ref, number) => {
      read.push(number);
      return Promise.reject(new Error('No such issue.'));
    },
  });
  const screen = await show(t, service, { projectId: 'p1', focusOn: {} });
  await screen.press('return');
  assert.match(await screen.frame(), /Error: No such issue\./);
  assert.deepEqual(read, [12]);
  await screen.press('escape');
  assert.match(await screen.frame(), /Open me/);
});
