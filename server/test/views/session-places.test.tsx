// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The places of the rows after a start: what is read first is as old as the last run, so the Sessions list, the side bar
// and the Session Overview order it anew once the engine has read what changed, but not under a cursor the user moved.
// From then on the rows keep their places again, until a re-sort.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { ReactNode } from 'react';
import { useLiveSessions } from '../../src/ui/live-sessions';
import { Sidebar } from '../../src/ui/sidebar';
import { useSidebarView } from '../../src/ui/sidebar-view';
import { VIEWS } from '../../src/views/sessions/index';
import type { FakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { ago, listEngine, session } from './support/lists';
import { closeScreens, engine, show } from './support/overview';
import { viewIn } from './support/pick';
import { renderView } from './support/screens';

afterEach(closeScreens);

/** Both run; `alpha` and `beta` say how many minutes ago each was last at work. */
const sessions = (alpha: number, beta: number) => [session('a', 'Alpha', { projectId: 'p1', modified: ago(alpha) }), session('b', 'Beta', { projectId: 'p1', modified: ago(beta) })];
const folders = (alpha: number, beta: number) => [{ folder: 'f', projectPath: '/code/web', sessions: sessions(alpha, beta) }];
const running = (): FakeLink => listEngine(sessions(60, 120), { 'get-session-states': [{ sessionId: 'a' }, { sessionId: 'b' }] });

const ALPHA_FIRST = /Alpha[\s\S]*Beta/;
const BETA_FIRST = /Beta[\s\S]*Alpha/;

/** The engine has read what changed, and says so. */
const changed = (screen: Rendered, link: FakeLink, alpha: number, beta: number): Promise<void> => {
  link.answer('get-projects', folders(alpha, beta));
  return screen.run(() => link.emit('projects-changed', 'sessions'));
};

const list = (link: FakeLink) => renderView(viewIn(VIEWS, 'sessions.list'), {}, link, { width: 140, height: 30 });

test('the Sessions list orders its rows anew once the lists are of now, its cursor on the top row, and then keeps them', async () => {
  const link = running();
  const screen = await list(link);
  assert.match(await screen.frame(), /› [^\n]*Alpha[\s\S]*Beta/);
  await changed(screen, link, 60, 1);
  assert.match(await screen.frame(), /› [^\n]*Beta[\s\S]*Alpha/);
  // Two sessions at work write in turn: no row changes place under the cursor.
  await changed(screen, link, 0, 1);
  assert.match(await screen.frame(), /› [^\n]*Beta[\s\S]*Alpha/);
  await screen.destroy();
});

test('until the lists are of now, each new read of them is put in order, the cursor on the top row', async () => {
  const link = running();
  const screen = await list(link);
  // A read that no change of what was worked on brought: the lists are still of the last run.
  for (const [alpha, beta, order] of [
    [60, 1, /› [^\n]*Beta[\s\S]*Alpha/],
    [0, 1, /› [^\n]*Alpha[\s\S]*Beta/],
  ] as const) {
    link.answer('get-projects', folders(alpha, beta));
    await screen.run(() => link.emit('session-detected', 'none', 'other'));
    assert.match(await screen.frame(), order);
  }
  await screen.destroy();
});

test('once the rows have their places, a session started meanwhile does not take the cursor', async () => {
  const link = running();
  const screen = await list(link);
  await changed(screen, link, 60, 1);
  link.answer('get-session-states', [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }]);
  link.answer('get-projects', [{ folder: 'f', projectPath: '/code/web', sessions: [...sessions(60, 1), session('c', 'Newcomer', { projectId: 'p1', modified: ago(0) })] }]);
  await screen.run(() => link.emit('projects-changed', 'sessions'));
  assert.match(await screen.frame(), /Newcomer[\s\S]*› [^\n]*Beta[\s\S]*Alpha/);
  await screen.destroy();
});

test('once the cursor of the Sessions list has moved, no new read moves a row, until a re-sort', async () => {
  const link = running();
  const screen = await list(link);
  await screen.press('down');
  await changed(screen, link, 60, 1);
  assert.match(await screen.frame(), /Alpha[\s\S]*› [^\n]*Beta/);
  await screen.press('s');
  assert.match(await screen.frame(), BETA_FIRST);
  await screen.destroy();
});

function Bar(): ReactNode {
  const data = useLiveSessions();
  const side = useSidebarView(data);
  return <Sidebar data={data} focused current={{}} width="100%" columns={60} view={side.view} onFold={side.fold} onOlder={side.older} onOpen={() => undefined} onMenu={() => undefined} />;
}

const bar = (link: FakeLink) => renderInShell(<Bar />, createHosts(link, 'x.y', {}), { width: 60, height: 30 });

test('the side bar orders its rows anew once the lists are of now, and from then on keeps them', async () => {
  const link = running();
  const screen = await bar(link);
  assert.match(await screen.frame(), ALPHA_FIRST);
  await changed(screen, link, 60, 1);
  assert.match(await screen.frame(), BETA_FIRST);
  await changed(screen, link, 0, 1);
  assert.match(await screen.frame(), BETA_FIRST);
  await screen.destroy();
});

test('a side bar whose cursor has moved keeps its rows where they are', async () => {
  const link = running();
  const screen = await bar(link);
  await screen.press('down');
  await changed(screen, link, 60, 1);
  assert.match(await screen.frame(), ALPHA_FIRST);
  await screen.destroy();
});

const card = (sessionId: string, name: string, minutes: number) => ({ sessionId, name, projectId: 'harbor', projectPath: '/work/harbor-app', runtime: 'claude', modified: ago(minutes) });
const cardFolders = (tide: number, zoom: number) => [{ folder: 'h', projectPath: '/work/harbor-app', sessions: [card('s1', 'Tide table', tide), card('s2', 'Map zoom', zoom)] }];

async function cardsShown() {
  const link = engine();
  link.answer('get-projects', cardFolders(60, 5));
  const screen = await show({ link });
  assert.match(await screen.frame(), /Map zoom[\s\S]*Tide table/);
  return screen;
}

test('the cards placed from what was read before a start are placed anew once the lists are of now', async () => {
  const screen = await cardsShown();
  screen.link.answer('get-projects', cardFolders(1, 5));
  await screen.run(() => screen.link.emit('projects-changed'));
  assert.match(await screen.frame(), /Tide table[\s\S]*Map zoom/);
});

test('cards the user has gone among keep their places', async () => {
  const screen = await cardsShown();
  // As ctrl and the right arrow do in the program, where the shell has the keys.
  await screen.command('focus-pane-right');
  screen.link.answer('get-projects', cardFolders(1, 5));
  await screen.run(() => screen.link.emit('projects-changed'));
  assert.match(await screen.frame(), /Map zoom[\s\S]*Tide table/);
});
