// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list keeps and shows: the order once all is read, the folds during a search, the sessions of a
// project's folder, and those that died before they saved a message.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewDefinition } from '../../src/ui/contract';
import { deadOf, isDead, keepDead } from '../../src/ui/dead-sessions';
import { VIEWS } from '../../src/views/sessions/index';
import { DEFAULT_CHOICES, listPreference } from '../../src/views/sessions/list-choices';
import type { ListFacts, RowExtras } from '../../src/views/sessions/list-model';
import { rowDetail } from '../../src/views/sessions/list-rows';
import { archiveEach, move, pin, rename } from '../../src/views/sessions/session-actions';
import { answer } from './screen';
import { fakeDeps } from './support/fakes';
import { ago, listEngine, session } from './support/lists';
import { viewIn } from './support/pick';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);

test('the order is taken once the running sessions are known, so that they are on top', async () => {
  const asked: ((states: unknown) => void)[] = [];
  const states = (): Promise<unknown> =>
    new Promise((resolve) => {
      asked.push(resolve);
    });
  const link = listEngine([session('a', 'Alpha', { modified: ago(60) }), session('b', 'Beta', { modified: ago(120) })], { 'get-session-states': states });
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  // By recent activity a running one that does nothing has no better place: only "running first" puts it on top.
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(false), { ...DEFAULT_CHOICES, view: { ...DEFAULT_CHOICES.view, sort: { by: 'priority', dir: 'desc' } } }));
  assert.match(await screen.frame(), /Alpha[\s\S]*Beta/);
  await screen.run(() => {
    for (const known of asked) known([{ sessionId: 'b' }]);
  });
  assert.match(await screen.frame(), /Beta[\s\S]*Alpha/);
  await screen.destroy();
});

test('a search opens the folded groups; what is folded while it is on is of that search alone', async () => {
  const screen = await renderView(view('sessions.list'), {}, listEngine(), { width: 140, height: 30 });
  await screen.run(() => screen.hosts.stores.preferences.set(listPreference(false), { ...DEFAULT_CHOICES, view: { ...DEFAULT_CHOICES.view, group: { by: 'project' } } }));
  // The cursor stayed on its session: home takes it to the head of the group.
  await screen.press('home', 'left');
  assert.doesNotMatch(await screen.frame(), /Alpha/);
  await screen.press('f');
  await screen.type('Alp');
  assert.match(await screen.frame(), /Alpha/);
  await screen.press('return', 'left');
  assert.doesNotMatch(await screen.frame(), /Alpha/);
  await screen.press('right');
  assert.match(await screen.frame(), /Alpha/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Alpha/);
  await screen.destroy();
});

test('one message is one msg; a session in the folder of a project is listed in the project', async () => {
  const extras: RowExtras = { conflicts: {}, memory: new Map(), branches: {}, continued: new Set(), messages: true };
  const facts: ListFacts = { projects: [], live: {}, notices: { ready: new Set(), attention: new Set() }, reviewing: new Set(), launches: new Map(), later: {}, pullRequests: {}, extras };
  assert.match(rowDetail(session('x', 'X', { messageCount: 1 }), facts, { now: Date.now() }), /1 msg(?!s)/);
  const link = listEngine([session('f', 'By folder', { projectPath: '/code/web/app' }), session('o', 'Elsewhere', { projectPath: '/code/other' })]);
  const screen = await renderView(view('sessions.project'), { projectId: 'p1' }, link, { width: 140, height: 30 });
  assert.match(await screen.frame(), /By folder/);
  assert.doesNotMatch(await screen.frame(), /Elsewhere/);
  await screen.destroy();
});

test('one that died before it saved a message stays in the list, opens as its terminal, and archiving drops it', async () => {
  const link = listEngine([]);
  keepDead(link, { sessionId: 'x', projectPath: '/code/web', name: 'Crashed', modified: ago(1) });
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  assert.match(await screen.frame(), /Crashed/);
  await screen.press('return');
  assert.deepEqual([screen.place().viewId, screen.place().target.sessionId], ['terminal.live', 'x']);
  // A search reads every session, the archived ones too: the row is among them.
  await screen.press('f');
  await screen.type('Cra');
  assert.match(await screen.frame(), /Crashed/);
  await screen.press('escape', '.');
  await answer(screen, 'archive');
  assert.deepEqual(link.callsOf('archive-session'), [['x', 1]]);
  assert.doesNotMatch(await screen.frame(), /Crashed/);
  await screen.destroy();
});

test('"Archive all" drops the rows of the dead ones too', async () => {
  const deps = fakeDeps({ 'archive-session': null });
  const gone = { sessionId: 'x', projectPath: '/code/web' };
  keepDead(deps.link, gone);
  await archiveEach(deps, [session('x', 'Crashed')], () => false);
  assert.ok(!isDead(deps.link, 'x'));
});

test('a new name, a pin and a move reach the row of a dead one, which no read brings', async () => {
  const deps = fakeDeps({ 'rename-session': null, 'toggle-star': null, 'set-session-assignment': null }, ['New name', 'p1|']);
  const dead = session('x', 'Crashed');
  keepDead(deps.link, dead);
  await rename(deps, dead);
  await pin(deps, dead);
  await move(deps, dead, [{ id: 'p1', name: 'Demo', root: '/r', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] }]);
  const kept = deadOf(deps.link).get().get('x');
  assert.deepEqual([kept?.name, kept?.starred, kept?.projectId, kept?.trackId], ['New name', 1, 'p1', null]);
});
