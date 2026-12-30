// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page (src/views/forges/issues.tsx), with a service that is made up.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { IssuesView } from '../../../src/views/forges/issues';
import type { IssueRead, IssueService } from '../../../src/views/forges/issue-service';
import { createFakeLink } from '../../support/fake-link';
import { forgesAnswer } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { fakeService, issueRead, page, side, type FakeService } from './issue-fixtures';

const TARGET = { projectId: 'p1', focusOn: { number: '7' } };

async function show(t: TestContext, service: IssueService): Promise<Rendered> {
  const link = createFakeLink({ 'get-project-forges': forgesAnswer([{ path: '/work/repo', github: true }]) });
  const screen = await renderInShell(<IssuesView service={service} target={TARGET} focused />, createHosts(link, 'issues', TARGET), { width: 140, height: 40 });
  t.after(() => screen.destroy());
  return screen;
}

const full = (): IssueRead =>
  issueRead({
    page: page({ confidential: true, labels: [{ name: 'bug', color: 'ff0000' }], facts: ['Assigned to ann'], body: 'The description text' }),
    entries: [
      { kind: 'event', key: 'e0', text: 'bob added the bug label', at: null },
      { kind: 'comment', key: 'm1', byline: 'carol', at: null, marks: ' · edited', body: 'Same here', reactions: '+1 2' },
      { kind: 'comment', key: 'm2', byline: 'dave', at: null, marks: '', body: '', reactions: '' },
    ],
    hasMore: true,
    sides: [side()],
    states: [{ confirm: 'As completed', title: 'Close issue', text: 'It is closed.', destructive: true, params: { kind: 'close' } }],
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

test('the page shows the head, the description and the timeline', async (t) => {
  const screen = await show(t, reading(full).service);
  const frame = await screen.frame();
  assert.match(frame, /#7 Broken thing/);
  assert.match(frame, /Open · confidential · #7 · ann opened/);
  assert.match(frame, /Assigned to ann/);
  assert.match(frame, /Description/);
  assert.match(frame, /bob added the bug label/);
  assert.match(frame, /carol/);
  await screen.press('down', 'down', 'down');
  assert.match(await screen.frame(), /No description provided\./);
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
  assert.doesNotMatch(menu, /Edit title/);
  await screen.press('return');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /Sent to the clipboard|cannot copy/);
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

test('the menu of the page offers what the account may do', async (t) => {
  const screen = await show(t, reading(full).service);
  await screen.press('.');
  await screen.press('return');
  assert.match(await screen.frame(), /Comment on #7/);
  await screen.press('escape');

  await screen.press('return');
  await screen.click('Edit title');
  assert.match(await screen.frame(), /enter sends/);
  await screen.press('escape');

  await screen.press('.');
  await screen.click('Labels…');
  assert.match(await screen.frame(), /\[ ] ui/);
  await screen.press('escape');

  await screen.press('.');
  await screen.click('Close issue: As completed');
  assert.match(await screen.frame(), /It is closed\./);
  await screen.press('n');

  await screen.press('.');
  await screen.click('Copy the address');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /Sent to the clipboard|cannot copy/);
});
