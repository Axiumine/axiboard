// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Preload: the sessions that run since before a local.sh changed, each restarted only after a yes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StaleSessions } from '../../../src/views/projects/stale-sessions';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { wait } from '../support/pick';

const session = (id: string, title: string) => ({ sessionId: id, title, folder: 'web', startedAt: Date.now() - 1000, busy: id === 's1' });
const restart = (sessions: unknown[], openCode = 0) => ({ state: 'ready', value: { sessions, openCode, unread: [] }, readAt: Date.now() });

const answers = {
  'get-projects': [{ folder: '-w', projectPath: '/w', sessions: [{ sessionId: 's1', projectPath: '/w', name: 'Alpha' }] }],
  'get-session-states': [{ sessionId: 's1', busy: true }],
  'get-active-sessions': [],
  'stop-session': { ok: true },
  'launch-session': { sessionId: 's1' },
};

async function open(read: unknown): Promise<Rendered & { link: FakeLink }> {
  const link = createFakeLink(answers, { computer: { 'read-overview-source': read } });
  const screen = await renderInShell(<StaleSessions projectId="p1" focused />, createHosts(link, 'files.env', { projectId: 'p1' }), { width: 100, height: 30 });
  await screen.run(() => wait(30));
  return { ...screen, link };
}

const asked = (screen: Rendered): string => screen.hosts.dialogs.asked.get()[0]?.title ?? '';

test('the sessions are listed, and one is restarted after a yes', async () => {
  const many = [session('s1', 'Alpha'), session('s2', ''), session('s3', 'Gamma'), session('s4', 'Delta')];
  const screen = await open(restart(many, 1));
  assert.match(await screen.frame(), /local\.sh changed[\s\S]*• Alpha[\s\S]*• New session[\s\S]*• Gamma[\s\S]*\+ 1 more[\s\S]*OpenCode sessions are not listed/);
  await screen.press('s');
  assert.equal(asked(screen), 'Restart which session?');
  await screen.press('escape', 's', 'return');
  assert.equal(asked(screen), 'Restart session');
  await screen.press('escape');
  assert.equal(screen.link.callsOf('stop-session').length, 0);
  await screen.press('s', 'return', 'y');
  await screen.run(() => wait(30));
  assert.deepEqual(screen.link.callsOf('stop-session'), [['s1']]);
  assert.equal(screen.link.callsOf('launch-session').length, 1);
  assert.ok(screen.link.callsOf('read-overview-source').length > 1);
  await screen.destroy();
});

test('with nothing to restart there is nothing under the files, and what cannot be read is said', async () => {
  const none = await open(restart([]));
  assert.doesNotMatch(await none.frame(), /local\.sh/);
  await none.press('s');
  assert.equal(asked(none), '');
  await none.destroy();
  const failed = await open({ state: 'error', message: 'no disk' });
  assert.match(await failed.frame(), /Could not tell every session to restart: no disk/);
  await failed.destroy();
});

test('while one restarts, no other is asked for', async () => {
  const screen = await open(restart([session('s1', 'Al\u001b[2Jpha')]));
  assert.match(await screen.frame(), /• Alpha/);
  screen.link.answer('stop-session', () => new Promise(() => undefined));
  await screen.press('s', 'return', 'y');
  await screen.run(() => wait(30));
  await screen.press('s');
  assert.equal(asked(screen), '');
  assert.equal(screen.link.callsOf('stop-session').length, 1);
  await screen.destroy();
});
