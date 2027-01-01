// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The number on the queue's tab, the sender by its session's title, and a rejected commit saved as a trial.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { useBadged } from '../../../src/ui/tab-badges';
import { QueueBadge } from '../../../src/views/merge-queue/queue-badge';
import { Entries } from '../../../src/views/merge-queue/queue-entries';
import { createFakeLink, type Answers } from '../../support/fake-link';
import { idleChange } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { failureOf, itemOf, stateOf } from './fixtures';

const REJECTED = itemOf({ id: 'r1', title: 'Add login', state: 'rejected', sessionId: 's1', sender: 'Builder', branch: 'topic', failure: failureOf() });

function Tab(): ReactNode {
  const [tab] = useBadged([{ id: 'merge-queue.queue', title: 'Merge queue' }]);
  return <text>{tab?.title}</text>;
}

async function badge(answers: Answers, projectId?: string): Promise<Rendered> {
  const target = projectId ? { projectId } : {};
  return renderInShell(
    <>
      <QueueBadge target={target} data={{ projects: [], folders: [], live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined }} />
      <Tab />
    </>,
    createHosts(createFakeLink(answers), 'merge-queue.queue', target),
    { width: 60, height: 5 },
  );
}

test('the tab carries how many things of the queue wait', async (t) => {
  const screen = await badge({ 'get-merge-queue': stateOf({ items: [REJECTED], drain: 'stopped' }) }, 'p1');
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /Merge queue \(2\)/);
});

test('with no project, or no queue to read, it carries none', async (t) => {
  const none = await badge({});
  t.after(() => none.destroy());
  assert.doesNotMatch(await none.frame(), /\(\d\)/);
  const lost = await badge({ 'get-merge-queue': { error: 'no' } }, 'p1');
  t.after(() => lost.destroy());
  assert.doesNotMatch(await lost.frame(), /\(\d\)/);
});

async function entries(answers: Answers, state = stateOf({ items: [REJECTED] })): Promise<Rendered> {
  const queue = { change: idleChange, act: () => Promise.resolve(true) };
  return renderInShell(<Entries projectId="p1" state={state} queue={queue} focused onLog={() => undefined} />, createHosts(createFakeLink(answers), 'merge-queue.queue', {}), { width: 120, height: 30 });
}

test('the sender is named by its session, and a rejected commit is saved as a trial', async (t) => {
  const screen = await entries({ 'get-projects': [{ folder: 'app', projectPath: '/work/app', sessions: [{ sessionId: 's1', projectPath: '/work/app', name: 'Fix the login' }] }] });
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /Fix the login/);
  await screen.press('return');
  assert.match(await screen.frame(), /Save as a trial for…/);
  await screen.press('escape');
});

test('a session with no title goes by its summary, and a sender with no name is a session', async (t) => {
  const items = [itemOf({ id: 'a', title: 'Fix', sessionId: 's2', sender: 'Builder' }), itemOf({ id: 'b', title: 'Tidy' })];
  const screen = await entries({ 'get-projects': [{ folder: 'app', projectPath: '/work/app', sessions: [{ sessionId: 's2', projectPath: '/work/app', summary: 'Sort the docs' }] }] }, stateOf({ items }));
  t.after(() => screen.destroy());
  const frame = await screen.frame();
  assert.match(frame, /Sort the docs/);
  assert.match(frame, /a session/);
});

test('without a branch, a repository or trials there is none to save', async (t) => {
  const screen = await entries({}, stateOf({ repository: null, items: [REJECTED] }));
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /Builder/);
  await screen.press('return');
  assert.doesNotMatch(await screen.frame(), /Save as a trial/);
});
