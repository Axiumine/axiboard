// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions that worked on an issue or a merge request (src/views/forges/linked.ts).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { useKeys } from '../../../src/ui/hooks';
import { Message } from '../../../src/ui/kit';
import { useLinked } from '../../../src/views/forges/linked';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const ITEM = { kind: 'issues', itemText: 'o/r#7' } as const;

const linked = (sessionId: string, kind: string, over: Record<string, unknown> = {}) => ({ file: 'issues', itemText: 'o/r#7', sessionId, kind, at: '2030-01-01T00:00:00Z', ...over });

const session = (sessionId: string, name: string) => ({ sessionId, name, projectPath: '/work/repo', modified: null });

const ANSWERS: Answers = {
  'get-project-plan': { links: [linked('s1', 'started'), linked('s2', 'ticked'), linked('gone', 'started'), linked('s1', 'ticked'), linked('s3', 'started', { itemText: 'o/r#8' })] },
  'get-projects': [{ projectPath: '/work/repo', sessions: [session('s1', 'First'), session('s2', 'Second'), session('s3', 'Third')] }],
  'get-session-states': [{ sessionId: 's2', busy: true }],
};

function Probe(): ReactNode {
  const sessions = useLinked('p1');
  useKeys(true, [
    { key: 'v', run: () => void sessions.open(ITEM) },
    { key: 'n', run: () => void sessions.open(null) },
  ]);
  return <Message text={`badge: ${sessions.badge(ITEM) || 'none'}; of nothing: ${sessions.badge(null) || 'none'}`} />;
}

async function show(t: TestContext, answers: Answers = ANSWERS, options: FakeLinkOptions = {}): Promise<Rendered> {
  const link = createFakeLink(answers, options);
  const screen = await renderInShell(<Probe />, createHosts(link, 'probe', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  return screen;
}

test('the badge counts each known session once, and several are chosen from, the newest first', async (t) => {
  const screen = await show(t);
  assert.match(await screen.frame(), /badge: 2 sessions; of nothing: none/);
  await screen.press('v');
  const menu = await screen.frame();
  assert.match(menu, /Sessions that worked on this/);
  assert.match(menu, /ticked ·/);
  assert.ok(menu.indexOf('First') < menu.indexOf('Second'));
  await screen.press('down', 'return');
  // The second one runs: it opens on its terminal.
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's2' } });
  await screen.press('v');
  await screen.press('escape');
  assert.equal(screen.place().viewId, 'terminal.live');
});

test('a session started is said so', async (t) => {
  const answers = { ...ANSWERS, 'get-project-plan': { links: [linked('s1', 'started'), linked('s2', 'started')] } };
  const screen = await show(t, answers);
  await screen.press('v');
  assert.match(await screen.frame(), /started ·/);
});

test('one session alone opens at once, whatever the engine says runs', async (t) => {
  const screen = await show(t, { ...ANSWERS, 'get-project-plan': { links: [linked('s1', 'started')] }, 'get-session-states': null });
  assert.match(await screen.frame(), /badge: 1 session;/);
  await screen.press('v');
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's1' } });
});

test('with no link no session is read, and it says none worked on it', async (t) => {
  const screen = await show(t, { 'get-project-plan': {} });
  assert.match(await screen.frame(), /badge: none/);
  await screen.press('v');
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'No session has worked on this yet.');
  await screen.press('n');
  assert.equal(screen.hosts.link.callsOf('get-projects').length, 0);
});

test('a computer with no plan has no links', async (t) => {
  const screen = await show(t, {}, { missing: ['get-project-plan'] });
  assert.match(await screen.frame(), /badge: none/);
  assert.equal(screen.hosts.link.calls.length, 0);
});
