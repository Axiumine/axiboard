// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session whose turn is over and that waits for something else than the user is shown as awaiting, with what it waits
// for: in the lists, on the start page, in the side bar's groups, on its header and under its chat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LiveState, SessionAwaiting } from '@axiboard/shared/remote/dto';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { sidebarRows } from '../../src/ui/sidebar-model';
import { PLAIN_VIEW, type SidebarView } from '../../src/ui/sidebar-marks';
import { VIEWS } from '../../src/views/sessions/index';
import { ProjectHeader } from '../../src/views/projects/header';
import { StateStrip } from '../../src/views/sessions/chat-strip';
import { contextOf, type ListFacts } from '../../src/views/sessions/list-model';
import { SessionHeader } from '../../src/views/sessions/session-header';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';
import { viewIn } from './support/pick';
import { ago, listEngine, PROJECT, session } from './support/lists';
import { renderView } from './support/screens';

const NOW = Date.now();
const AWAITING: SessionAwaiting = { since: NOW - 60_000, until: NOW + 600_000, for: [{ kind: 'ci', checks: 'pull request #204' }] };
const QUIET: LiveState = { busy: false, attention: false, exited: false, starting: false };
const SESSIONS = [session('a', 'Alpha', { projectId: 'p1', modified: ago(5) })];
const STATES = { 'get-session-states': [{ sessionId: 'a', busy: false, awaiting: AWAITING }] };
const SIZE = { width: 140, height: 30 };
const SAID = /Awaiting the checks of pull request #204/;

const data = (live: Record<string, LiveState>): LiveSessions => ({ projects: [PROJECT], folders: [{ folder: 'f', projectPath: '/code/web', sessions: SESSIONS }], live, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => undefined });

test('the Sessions list and the start page say that a session awaits', async () => {
  const list = await renderView(viewIn(VIEWS, 'sessions.list'), {}, listEngine(SESSIONS, STATES), SIZE);
  const frame = await list.frame();
  assert.match(frame, /◌/);
  assert.match(frame, SAID);
  await list.destroy();
  const start = await renderView(viewIn(VIEWS, 'sessions.start'), {}, listEngine(SESSIONS, STATES), SIZE);
  assert.match(await start.frame(), /Alpha.*Open · Web · awaiting/);
  await start.destroy();
});

test('the side bar groups it as awaiting, by state and by next step, and the filter of the state finds it', () => {
  const live = { a: { ...QUIET, awaiting: AWAITING } };
  for (const group of ['state', 'next'] as const) {
    const view: SidebarView = { ...PLAIN_VIEW, group };
    const rows = sidebarRows(data(live), new Set(), [], view);
    assert.ok(rows.some((row) => row.key === 'head:project:p1:awaiting' && row.title === 'Awaiting'));
    assert.equal(rows.find((row) => row.key === 'session:a')?.mark, '◌');
  }
  const facts: ListFacts = { projects: [], live, notices: { ready: new Set(), attention: new Set() }, reviewing: new Set(), launches: new Map(), later: {}, pullRequests: {} };
  const context = contextOf(facts, { inProject: false, searchIds: null, now: NOW });
  assert.deepEqual([context.isAwaiting?.('a'), context.isAwaiting?.('none')], [true, false]);
});

test('the header of a session says what it awaits, and no more once it goes on', async () => {
  const hosts = createHosts(createFakeLink(), 'terminal.live', { sessionId: 'a' });
  const screen = await renderInShell(<SessionHeader target={{ sessionId: 'a' }} data={data({ a: { ...QUIET, awaiting: AWAITING } })} />, hosts, { width: 140, height: 5 });
  assert.match(await screen.frame(), SAID);
  await screen.destroy();
  const after = await renderInShell(<SessionHeader target={{ sessionId: 'a' }} data={data({ a: { ...QUIET, busy: true } })} />, hosts, { width: 140, height: 5 });
  assert.doesNotMatch(await after.frame(), SAID);
  await after.destroy();
});

test('under the chat: what it awaits, what runs in the background, or nothing', async () => {
  for (const [state, said] of [
    [{ ...QUIET, awaiting: AWAITING }, /Awaiting the checks of pull request #204 since .* nothing is asked of you\./],
    [{ ...QUIET, background: { count: 2, since: NOW - 60_000 } }, /2 background tasks running .* The session itself has finished its turn\./],
    [QUIET, /^\s*$/],
  ] as const) {
    const strip = <StateStrip state={state} cli="Claude" waits={false} shown={false} writing={false} now={NOW} stop={() => undefined} />;
    const screen = await renderInShell(strip, createHosts(createFakeLink(), 'sessions.chat', { sessionId: 'a' }), { width: 200, height: 4 });
    assert.match((await screen.frame()).replaceAll('\n', ' '), said);
    await screen.destroy();
  }
});

const BACKGROUND = { count: 1, since: NOW - 60_000 };

test('the rows of the side bar say what it awaits, or what still runs, and nothing of it while it works or asks', () => {
  const detail = (state: LiveState, asked: readonly string[] = []): string | undefined => {
    const read = { ...data({ a: state }), notices: { ready: new Set<string>(), attention: new Set(asked) } };
    return sidebarRows(read, new Set(), [], PLAIN_VIEW).find((row) => row.key === 'session:a')?.detail;
  };
  assert.match(detail({ ...QUIET, awaiting: AWAITING }) ?? '', /^Awaiting the checks of pull request #204 · 1m/);
  assert.match(detail({ ...QUIET, background: BACKGROUND }) ?? '', /^Background task running · 1m/);
  assert.match(detail({ ...QUIET, awaiting: AWAITING, background: BACKGROUND }) ?? '', /^Awaiting/);
  // What a narrow row never cuts.
  const whole = (state: LiveState): string | undefined => sidebarRows(data({ a: state }), new Set(), [], PLAIN_VIEW).find((row) => row.key === 'session:a')?.whole;
  assert.deepEqual([whole({ ...QUIET, awaiting: AWAITING }), whole({ ...QUIET, background: BACKGROUND }), whole({ ...QUIET, background: { count: 2, since: NOW } }), whole(QUIET)], ['Awaiting', 'Background', '2 background', undefined]);
  for (const hidden of [detail({ ...QUIET, busy: true, awaiting: AWAITING }), detail({ ...QUIET, subagents: true, background: BACKGROUND }), detail({ ...QUIET, awaiting: AWAITING }, ['a'])]) assert.equal(hidden, 'Claude');
});

test('the Sessions list and the header say that a task still runs in the background', async () => {
  const states = { 'get-session-states': [{ sessionId: 'a', busy: false, background: BACKGROUND }] };
  const list = await renderView(viewIn(VIEWS, 'sessions.list'), {}, listEngine(SESSIONS, states), SIZE);
  assert.match(await list.frame(), /Background task running · 1m/);
  await list.destroy();
  const hosts = createHosts(createFakeLink(), 'terminal.live', { sessionId: 'a' });
  const screen = await renderInShell(<SessionHeader target={{ sessionId: 'a' }} data={data({ a: { ...QUIET, background: BACKGROUND } })} />, hosts, { width: 140, height: 5 });
  assert.match(await screen.frame(), /Background task running · 1m/);
  await screen.destroy();
});

test('under the chat nothing of it shows while a subagent works', async () => {
  const strip = <StateStrip state={{ ...QUIET, subagents: true, awaiting: AWAITING }} cli="Claude" waits={false} shown={false} writing={false} now={NOW} stop={() => undefined} />;
  const screen = await renderInShell(strip, createHosts(createFakeLink(), 'sessions.chat', { sessionId: 'a' }), { width: 200, height: 4 });
  assert.match(await screen.frame(), /^\s*$/);
  await screen.destroy();
});

test('the header of a project says that one of its sessions awaits', async () => {
  const project = { ...PROJECT, sessions: SESSIONS };
  const read = { ...data({ a: { ...QUIET, awaiting: AWAITING } }), projects: [project] };
  const hosts = createHosts(createFakeLink(), 'sessions.project', { projectId: 'p1' });
  const screen = await renderInShell(<ProjectHeader target={{ projectId: 'p1' }} data={read} />, hosts, { width: 140, height: 5 });
  assert.match(await screen.frame(), /◌ awaiting/);
  await screen.destroy();
});
