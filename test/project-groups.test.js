// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects grouped by state and rolled up from their sessions (shared/src/project-groups.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { groupProjects, launchTarget, projectRowStats, projectSessions, rollupState, shownRollup } = require(srcPaths.file('shared/src/project-groups'));
const { noticesFrom } = require(srcPaths.file('shared/src/session-rows'));

const now = Date.parse('2026-11-01T15:00:00Z');
const project = (id, extra = {}) => ({
  id,
  name: id,
  root: `/Users/alex/Axiboard/${id}`,
  status: 'active',
  snoozedUntil: null,
  defaultCwd: null,
  folders: [],
  tracks: [],
  schedules: [],
  sessions: [],
  ...extra,
});

test('projects split into active, snoozed and done; a snoozed one needing you is active again', () => {
  const projects = [project('web'), project('later', { snoozedUntil: '2026-11-02T08:00:00Z' }), project('woke', { snoozedUntil: '2026-11-01T14:00:00Z' }), project('asks', { snoozedUntil: '2026-11-02T08:00:00Z', sessions: [{ sessionId: 's-asks', projectPath: '/p' }] }), project('old', { status: 'done' })];
  const attention = noticesFrom({ attention: ['s-asks'] });
  const groups = groupProjects(projects, { now, live: {}, notices: attention });
  assert.deepEqual(
    groups.active.map((p) => p.id),
    ['web', 'woke', 'asks'],
  );
  assert.deepEqual(
    groups.snoozed.map((p) => p.id),
    ['later'],
  );
  assert.deepEqual(
    groups.done.map((p) => p.id),
    ['old'],
  );
});

test('starred projects at work go above Active; snoozed and done ones stay on their shelf, first there', () => {
  const projects = [project('web'), project('fav', { starred: true }), project('later', { snoozedUntil: '2026-11-02T08:00:00Z' }), project('later-fav', { snoozedUntil: '2026-11-03T08:00:00Z', starred: true }), project('old'), project('old-fav', { status: 'done', starred: true })];
  projects[4].status = 'done';
  const groups = groupProjects(projects, { now, live: {}, notices: noticesFrom({}) });
  assert.deepEqual(
    groups.starred.map((p) => p.id),
    ['fav'],
  );
  assert.deepEqual(
    groups.active.map((p) => p.id),
    ['web'],
  );
  assert.deepEqual(
    groups.snoozed.map((p) => p.id),
    ['later-fav', 'later'],
  );
  assert.deepEqual(
    groups.done.map((p) => p.id),
    ['old-fav', 'old'],
  );
});

test('the Starred section keeps the order it was dragged into; one starred since comes after, in the order it came', () => {
  const projects = [project('new-a', { starred: true }), project('second', { starred: true, starRank: 1 }), project('new-b', { starred: true, starRank: null }), project('first', { starred: true, starRank: 0 })];
  const groups = groupProjects(projects, { now, live: {}, notices: noticesFrom({}) });
  assert.deepEqual(
    groups.starred.map((p) => p.id),
    ['first', 'second', 'new-a', 'new-b'],
  );
});

test('a project reads as its most urgent session', () => {
  const p = project('web', {
    sessions: [{ sessionId: 'a', projectPath: '/p' }],
    tracks: [
      {
        id: 't1',
        name: 'API',
        status: 'active',
        cwd: null,
        cli: null,
        sessions: [
          { sessionId: 'b', projectPath: '/p' },
          { sessionId: 'c', projectPath: '/p' },
        ],
      },
    ],
  });
  assert.deepEqual(
    projectSessions(p).map((s) => s.sessionId),
    ['a', 'b', 'c'],
  );
  const idle = { busy: false, attention: false, exited: false, starting: false };
  const notices = noticesFrom({ ready: ['a'] });
  assert.equal(rollupState(projectSessions(p), {}, notices), 'unread');
  assert.equal(rollupState(projectSessions(p), { b: { ...idle, busy: true } }, notices), 'busy');
  assert.equal(rollupState(projectSessions(p), { b: { ...idle, busy: true }, c: { ...idle, attention: true } }, notices), 'attention');
  assert.equal(rollupState([], {}, notices), 'idle');
  // A subagent at work reads under a session working itself and over an unread one.
  assert.equal(rollupState(projectSessions(p), { b: { ...idle, subagents: true } }, notices), 'subagent');
  assert.equal(rollupState(projectSessions(p), { b: { ...idle, subagents: true }, c: { ...idle, busy: true } }, notices), 'busy');
  assert.equal(rollupState(projectSessions(p), { b: { ...idle, subagents: true }, c: { ...idle, attention: true } }, notices), 'attention');
});

test('a project shows that a session of it awaits: after one that works, before one that was not read', () => {
  const p = project('web', {
    sessions: [
      { sessionId: 'a', projectPath: '/p' },
      { sessionId: 'b', projectPath: '/p' },
    ],
  });
  const idle = { busy: false, attention: false, exited: false, starting: false };
  const awaiting = { ...idle, awaiting: { since: 1, until: 2, for: [] } };
  const notices = noticesFrom({ ready: ['a'] });
  const state = (live) => shownRollup(projectSessions(p), live, notices);
  assert.deepEqual([state({ b: awaiting }), state({ a: { ...idle, busy: true }, b: awaiting }), state({}), shownRollup([], {}, notices)], ['awaiting', 'busy', 'unread', 'idle']);
});

test("a session starts in the track's folder, then the project's default, then its own folder", () => {
  const track = { id: 't1', name: 'API', status: 'active', cwd: '/code/api', cli: null, sessions: [] };
  assert.deepEqual(launchTarget(project('web'), null), { projectPath: '/Users/alex/Axiboard/web', projectId: 'web', trackId: null });
  assert.equal(launchTarget(project('web', { defaultCwd: '/code/web' }), null).projectPath, '/code/web');
  assert.deepEqual(launchTarget(project('web', { defaultCwd: '/code/web' }), track), { projectPath: '/code/api', projectId: 'web', trackId: 't1' });
});

test('a project row counts plan phases done, open todos, open tracks and sessions, as numbers', () => {
  const phase = (done) => ({ title: 'Phase', line: 0, headingDone: null, items: [], ticked: 0, done });
  const item = (done) => ({ line: 0, text: 'x', done });
  const p = project('web', {
    sessions: [
      { sessionId: 'a', projectPath: '/p' },
      { sessionId: 'z', projectPath: '/p', archived: 1 },
    ],
    tracks: [
      { id: 't1', name: 'API', status: 'active', cwd: null, cli: null, sessions: [{ sessionId: 'b', projectPath: '/p' }] },
      { id: 't2', name: 'Old', status: 'done', cwd: null, cli: null, sessions: [] },
    ],
  });
  const plan = { plan: { phases: [phase(true), phase(false), phase(false)], done: 1, total: 3, next: null }, todos: [item(false), item(true), item(false)] };
  const values = (rows) => rows.map((row) => `${row.label} ${row.value}`);
  assert.deepEqual(values(projectRowStats(p, plan)), ['Plan 1/3', 'Todos 2/3', 'Tracks 1', 'Sessions 2']);
  assert.deepEqual(values(projectRowStats(project('empty'), { plan: { phases: [], done: 0, total: 0, next: null }, todos: [] })), ['Plan —', 'Todos —', 'Tracks —', 'Sessions —']);
  assert.deepEqual(values(projectRowStats(project('empty'), undefined)).slice(0, 2), ['Plan …', 'Todos …']);
  assert.deepEqual(values(projectRowStats(project('empty'), null)).slice(0, 2), ['Plan —', 'Todos —']);
});
