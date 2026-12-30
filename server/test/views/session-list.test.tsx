// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions list: its rows, and the view with a fake engine.
import { viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session } from '@axiboard/shared/remote/dto';
import { VIEWS } from '../../src/views/sessions/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { STATE_MARKS } from '../../src/ui/sidebar-model';
import { isRunning, listRow, markOf, sessionList, type ListFacts } from '../../src/views/sessions/list-model';
import { forgetViews, keepView, viewOf } from '../../src/views/sessions/view-choices';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);
const NOW = Date.parse('2026-12-20T12:00:00Z');
const live = { busy: false, attention: false, exited: false, starting: false };

const sessions: Session[] = [
  { sessionId: 'a', projectPath: '/code/web', name: 'Alpha', modified: '2026-12-20T11:00:00Z', starred: 1, projectId: 'p1' },
  { sessionId: 'b', projectPath: '/code/web', name: 'Beta', modified: '2026-12-20T10:00:00Z', projectId: 'p1' },
  { sessionId: 'c', projectPath: '/code/api', name: 'Gamma', created: '2026-12-19T10:00:00Z', runtime: 'codex', archived: 1 },
  { sessionId: 'd', projectPath: '/code/api', name: 'Delta', launchedBy: 'a' },
];

const facts: ListFacts = {
  projects: [{ id: 'p1', name: 'Web', root: '/code/web' }],
  live: { a: { ...live, busy: true, busySince: NOW - 44_000 }, b: { ...live, quiet: { workingSince: NOW - 600_000, since: NOW - 600_000 } } },
  notices: { ready: new Set(['b', 'd']), attention: new Set() },
  reviewing: new Set(['d']),
  launches: new Map(sessions.map((session) => [session.sessionId, session])),
  later: { c: { until: '2026-12-25T09:00:00Z', note: '' } },
  pullRequests: { a: [{ url: 'u', repo: 'o/r', number: 7, title: '', isDraft: false, review: null, checks: null, state: 'OPEN', readAt: NOW }] },
};

const all = { ...viewOf('test'), includeClosed: true, showArchived: true };

test('the list has a row for each session, with the set aside ones under Later', () => {
  const list = sessionList(sessions, all, facts, { inProject: false, searchIds: null, now: NOW });
  assert.equal(list.total, 4);
  assert.equal(list.running, 2);
  assert.deepEqual(
    list.rows.map((row) => row.key),
    ['g:__all__', 'a', 'b', 'd', 'g:later', 'c'],
  );
  const searched = sessionList(sessions, all, facts, { inProject: false, searchIds: new Set(['c']), now: NOW });
  assert.deepEqual(
    searched.rows.filter((row) => row.kind === 'session').map((row) => row.key),
    ['c'],
  );
  const grouped = sessionList(sessions, { ...all, group: { by: 'project' } }, { ...facts, later: {} }, { inProject: false, searchIds: null, now: NOW });
  assert.ok(grouped.rows.some((row) => row.kind === 'group' && row.label.startsWith('Web (')));
  const inside = sessionList(sessions, { ...all, group: { by: 'project' } }, { ...facts, later: {} }, { inProject: true, searchIds: null, now: NOW });
  // In a project there is no grouping by project: the pinned ones come first.
  assert.deepEqual(
    inside.rows.filter((row) => row.kind === 'group').map((row) => row.key),
    ['g:pinned', 'g:__all__'],
  );
  const next = sessionList(sessions, { ...all, group: { by: 'next' } }, facts, { inProject: false, searchIds: null, now: NOW });
  assert.ok(next.rows.length > 0);
  const launcher = sessionList(sessions, { ...all, group: { by: 'launcher' } }, facts, { inProject: false, searchIds: null, now: NOW });
  assert.ok(launcher.rows.some((row) => row.kind === 'group' && row.label.includes('sessions it started')));
});

test('a row says its state in words and marks, never by colour alone', () => {
  const list = sessionList(sessions, all, facts, { inProject: false, searchIds: null, now: NOW });
  const rows = Object.fromEntries(list.rows.map((row) => [row.key, listRow(row, facts, NOW)]));
  assert.equal(rows['a']?.title, '★ Alpha');
  assert.equal(rows['a'].mark, '●');
  // One sign for one state, the side bar's.
  for (const state of ['attention', 'busy', 'subagent', 'unread', 'running', 'idle'] as const) assert.equal(markOf(state), STATE_MARKS[state]);
  assert.match(rows['a'].detail ?? '', /#7 · .*working 44s/);
  assert.match(rows['b']?.detail ?? '', /quiet|10m/i);
  assert.match(rows['b']?.detail ?? '', /not read/);
  assert.match(rows['c']?.detail ?? '', /later: .*archived/);
  assert.match(rows['d']?.detail ?? '', /↳ Alpha/);
  assert.equal(listRow({ kind: 'group', key: 'g', label: 'Web (2)' }, facts, NOW).title, 'Web (2)');
  assert.equal(markOf('idle').words, '');
  assert.equal(isRunning({ live: { z: { ...live, exited: true } } }, 'z'), false);
});

const project = { id: 'p1', name: 'Web', root: '/code/web', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] };

function engine(answers: Record<string, unknown> = {}) {
  return createFakeLink({
    'get-project-tree': { projects: [project] },
    'get-projects': (archived: unknown) => [{ folder: 'f', projectPath: '/code/web', sessions: archived ? sessions : sessions.slice(0, 2) }],
    'get-session-states': [{ sessionId: 'a', busy: true }],
    'get-session-notices': { ready: ['b'] },
    'get-confirmations': [],
    'get-sessions-later': { isOn: true, bySession: {} },
    'get-session-pull-requests': { bySession: {} },
    'list-pending-diffs': [],
    'get-changed-sessions': ['b'],
    'search-session-ids': ['b'],
    'search-sessions': ['b', 7],
    'get-session-previews': null,
    'launch-session': { sessionId: 'b' },
    'toggle-star': null,
    ...answers,
  });
}

test('the list opens a session, its menu, a new one and searches the messages', async () => {
  forgetViews();
  const link = engine();
  const screen = await renderView(view('sessions.list'), {}, link, { width: 140, height: 30 });
  assert.match(await screen.frame(), /2 sessions · 1 running/);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.press('down', 'return');
  assert.equal(screen.place().viewId, 'sessions.chat');
  await screen.press('.');
  await screen.type('Pin');
  await screen.press('return');
  assert.deepEqual(link.callsOf('toggle-star'), [['b']]);
  await screen.press('n');
  assert.equal(screen.place().viewId, 'sessions.new');
  await screen.press('f');
  await screen.type('cart');
  await screen.press('return');
  await screen.press('return');
  assert.match(await screen.frame(), /with "cart" in their messages/);
  await screen.press('f', 'return', 'escape');
  await screen.press('escape');
  await screen.press('f', 'escape');
  await screen.press('f', 'return');
  await screen.destroy();
});

test('the view is chosen with v and kept, and a project has its own list', async () => {
  forgetViews();
  const link = engine();
  const screen = await renderView(view('sessions.project'), { projectId: 'p1' }, link, { width: 120, height: 30 });
  await screen.press('v');
  await screen.type('Archived');
  await screen.press('return');
  await screen.press('up', 'return');
  assert.equal(viewOf('p1').showArchived, true);
  await screen.press('v', 'escape');
  await screen.press('n');
  assert.deepEqual(screen.place().target, { projectId: 'p1' });
  await screen.destroy();
});

test('a long last message shows its first rows, and the list stays in view', async () => {
  forgetViews();
  const long = Array.from({ length: 40 }, (_, at) => `row ${at + 1} of the answer`).join('\n\n');
  const closed = sessions.slice(0, 2);
  const link = engine({ 'get-session-states': [], 'get-session-previews': { a: long, b: long }, 'get-projects': [{ folder: 'f', projectPath: '/code/web', sessions: closed }] });
  const screen = await renderView(view('sessions.list'), {}, link, { width: 100, height: 16 });
  const frame = await screen.frame();
  assert.match(frame, /2 sessions · 0 running/);
  assert.match(frame, /Alpha[\s\S]*Beta/);
  assert.match(frame, /row 1 of the answer[\s\S]*row 2 of the answer[\s\S]*row 3 of the answer/);
  assert.doesNotMatch(frame, /row 4 of the answer/);
  await screen.destroy();
});

test('a closed terminal session is resumed by enter', async () => {
  forgetViews();
  keepView('all', { ...viewOf('all'), includeClosed: true });
  const link = engine({ 'get-projects': [{ folder: 'f', projectPath: '/p', sessions: [{ sessionId: 't', projectPath: '/p', type: 'terminal' }] }], 'get-session-states': [] });
  const screen = await renderView(view('sessions.list'), {}, link);
  await screen.press('return');
  assert.equal(link.callsOf('launch-session').length, 1);
  await screen.destroy();
});

test('nothing to list, a failed read and an older engine', async () => {
  forgetViews();
  const link = engine({ 'get-projects': [], 'get-session-states': [], 'get-project-tree': { projects: [] } });
  const screen = await renderView(view('sessions.list'), {}, link);
  assert.match(await screen.frame(), /No sessions/);
  await screen.press('return', '.');
  await screen.destroy();
  const broken = createFakeLink({}, { missing: ['get-sessions-later', 'get-session-pull-requests', 'list-pending-diffs', 'get-changed-sessions'] });
  const failed = await renderView(view('sessions.list'), {}, broken);
  assert.match(await failed.frame(), /Error: No answer for get-project/);
  await failed.destroy();
});

test('a search that says nothing is found, and an engine without the choice of messages', async () => {
  forgetViews();
  const odd = engine({ 'search-sessions': null });
  const screen = await renderView(view('sessions.list'), {}, odd, { width: 140, height: 30 });
  await screen.press('f');
  await screen.type('x');
  await screen.press('return', 'return');
  assert.match(await screen.frame(), /0 sessions/);
  await screen.destroy();
});
