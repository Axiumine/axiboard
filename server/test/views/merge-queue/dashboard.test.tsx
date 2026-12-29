// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program's own dashboard in a terminal: opened at its size, fed by events, closed with the view.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useState, type ReactNode } from 'react';
import { Dashboard } from '../../../src/views/merge-queue/dashboard';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

/** An answer the test gives when it wants. */
function held() {
  const { promise, resolve } = Promise.withResolvers<unknown>();
  return { promise, settle: resolve };
}

function Watched(): ReactNode {
  const [open, setOpen] = useState(true);
  return open ? <Dashboard projectId="p1" focused onClose={() => setOpen(false)} /> : <text>left the dashboard</text>;
}

const refused = (): never => {
  throw new Error('no such dashboard');
};

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
}

async function show(t: TestContext, answers: Answers): Promise<Shown> {
  const link = createFakeLink({ 'resize-merge-queue-dashboard': { ok: true }, 'merge-queue-dashboard-input': { ok: true }, 'close-merge-queue-dashboard': refused, ...answers });
  const screen = await renderInShell(<Watched />, createHosts(link, 'merge-queue.queue', {}), { width: 100, height: 20 });
  t.after(() => screen.destroy());
  return { screen, link };
}

test('what comes before the dashboard is known is kept, what is of another is dropped', async (t) => {
  const opening = held();
  const { screen, link } = await show(t, { 'open-merge-queue-dashboard': () => opening.promise });
  assert.match(await screen.frame(), /read only/);
  await screen.press('a');
  await screen.resize(90, 18);
  await screen.run(() => {
    link.emit('merge-queue-dashboard-data', 'd1', 'first words');
    link.emit('merge-queue-dashboard-data', 'other', 'not mine');
    link.emit('merge-queue-changed', 'p1');
  });
  assert.equal(link.callsOf('open-merge-queue-dashboard').length, 1);
  assert.equal(link.callsOf('merge-queue-dashboard-input').length, 0);
  assert.equal(link.callsOf('resize-merge-queue-dashboard').length, 0);
  await screen.run(() => opening.settle({ id: 'd1' }));
  const frame = await screen.frame();
  assert.match(frame, /first words/);
  assert.doesNotMatch(frame, /not mine/);
  await screen.run(() => {
    link.emit('merge-queue-dashboard-data', 'd1', '\r\nmore words');
    link.emit('merge-queue-dashboard-data', 'other', '\r\nstill not mine');
  });
  const after = await screen.frame();
  assert.match(after, /more words/);
  assert.doesNotMatch(after, /not mine/);
});

test('keys and the size go to the dashboard, and its end closes it until o opens another', async (t) => {
  const { screen, link } = await show(t, { 'open-merge-queue-dashboard': { id: 'd1' } });
  await screen.press('z');
  assert.deepEqual(link.callsOf('merge-queue-dashboard-input').at(-1), ['d1', 'z']);
  await screen.resize(90, 18);
  assert.equal(link.callsOf('resize-merge-queue-dashboard').at(-1)?.[0], 'd1');
  await screen.run(() => link.emit('merge-queue-dashboard-exit', 'd1'));
  assert.match(await screen.frame(), /The dashboard closed\./);
  assert.deepEqual(link.callsOf('close-merge-queue-dashboard'), [['d1']]);
  await screen.press('o');
  assert.doesNotMatch(await screen.frame(), /The dashboard closed\./);
  assert.equal(link.callsOf('open-merge-queue-dashboard').length, 2);
});

test('an end that comes before the dashboard is known closes it too', async (t) => {
  const opening = held();
  const { screen, link } = await show(t, { 'open-merge-queue-dashboard': () => opening.promise });
  await screen.run(() => link.emit('merge-queue-dashboard-exit', 'd1'));
  await screen.run(() => opening.settle({ id: 'd1' }));
  assert.match(await screen.frame(), /The dashboard closed\./);
});

test('a dashboard that does not open says why', async (t) => {
  const broken = (): never => {
    throw new Error('git-mq stopped');
  };
  for (const [answer, shown] of [
    [{ error: 'git-mq is missing' }, /git-mq is missing/],
    [{}, /The dashboard closed\./],
    [broken, /git-mq stopped/],
  ] as const) {
    const { screen } = await show(t, { 'open-merge-queue-dashboard': answer });
    assert.match(await screen.frame(), shown);
  }
});

test('a dashboard opened after the view was left is closed at once', async (t) => {
  const opening = held();
  const { screen, link } = await show(t, { 'open-merge-queue-dashboard': () => opening.promise });
  await screen.press('shift+tab');
  assert.match(await screen.frame(), /left the dashboard/);
  assert.equal(link.callsOf('close-merge-queue-dashboard').length, 0);
  await screen.run(() => opening.settle({ id: 'd9' }));
  assert.deepEqual(link.callsOf('close-merge-queue-dashboard'), [['d9']]);
});
