// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { sessionStates } = require(srcPaths.file('session-states'));

test('each live session is listed once, under its real id', () => {
  const claude = { runtime: 'claude', projectPath: '/p', projectId: 'p1', trackId: null, _cliBusy: true, _openedAt: 10 };
  const forked = { runtime: 'claude', projectPath: '/p', realSessionId: 'real-id', _needsAttention: true, _openedAt: 20 };
  const codexStarting = { runtime: 'codex', projectPath: '/q', pendingLaunch: { tag: 'x' }, _openedAt: 30 };
  const shell = { isPlainTerminal: true, runtime: 'claude', projectPath: '/tmp', exited: true, _openedAt: 40 };
  const active = new Map([
    ['c1', claude],
    ['temp-id', forked],
    ['real-id', forked],
    ['t-codex', codexStarting],
    ['sh1', shell],
  ]);

  assert.deepEqual(sessionStates(active), [
    { sessionId: 'c1', type: 'cli', runtime: 'claude', projectPath: '/p', projectId: 'p1', trackId: null, busy: true, subagents: false, attention: false, exited: false, starting: false, startedAt: 10 },
    { sessionId: 'real-id', type: 'cli', runtime: 'claude', projectPath: '/p', projectId: null, trackId: null, busy: false, subagents: false, attention: true, exited: false, starting: false, startedAt: 20 },
    { sessionId: 't-codex', type: 'cli', runtime: 'codex', projectPath: '/q', projectId: null, trackId: null, busy: false, subagents: false, attention: false, exited: false, starting: true, startedAt: 30 },
    { sessionId: 'sh1', type: 'terminal', runtime: null, projectPath: '/tmp', projectId: null, trackId: null, busy: false, subagents: false, attention: false, exited: true, starting: false, startedAt: 40 },
  ]);
});

test('a terminal of a CLI the user added says which one; no other session has the field', () => {
  const [mine, shell] = sessionStates(
    new Map([
      ['a', { isPlainTerminal: true, otherCli: { id: 'mine', name: 'Mine' } }],
      ['b', { isPlainTerminal: true }],
    ]),
  );
  assert.deepEqual([mine.type, mine.runtime, mine.otherCli], ['terminal', null, { id: 'mine', name: 'Mine' }]);
  assert.equal('otherCli' in shell, false);
});

test('attention from the title counts too', () => {
  const [state] = sessionStates(new Map([['x', { runtime: 'codex', _titleAttention: true }]]));
  assert.equal(state.attention, true);
});

test('a session whose subagent works says so, and an exited one never does', () => {
  const sessions = new Map([
    ['a', { runtime: 'claude', _subagentsBusy: true, _openedAt: 1 }],
    ['b', { runtime: 'claude', _subagentsBusy: true, exited: true, _openedAt: 2 }],
  ]);
  const [a, b] = sessionStates(sessions);
  assert.equal(a.subagents, true);
  assert.equal(b.subagents, false);
});

test("the tokens in a session's context go with it while they are known", () => {
  const [known, unknown] = sessionStates(
    new Map([
      ['a', { _context: { tokens: 5, window: null } }],
      ['b', { _context: undefined }],
    ]),
  );
  assert.deepEqual(known.context, { tokens: 5, window: null });
  assert.equal('context' in unknown, false);
});

test('a session at work that has gone quiet says since when', () => {
  const [quiet, moving] = sessionStates(
    new Map([
      ['a', { _quiet: { workingSince: 1, since: 5 } }],
      ['b', {}],
    ]),
  );
  assert.deepEqual(quiet.quiet, { workingSince: 1, since: 5 });
  assert.equal('quiet' in moving, false);
});

test("an attention for a question of Axiboard's says that it is one", () => {
  const [asking, other] = sessionStates(
    new Map([
      ['a', { _confirming: true }],
      ['b', { _needsAttention: true }],
    ]),
  );
  assert.deepEqual([asking.attention, asking.confirming], [true, true]);
  assert.equal('confirming' in other, false);
});

test('what a session awaits, whether that waits for it in turn, and what it runs in the background go with it', () => {
  const awaiting = { since: 1, until: 2, for: [] };
  const background = { count: 1, since: 3 };
  const [all, none] = sessionStates(
    new Map([
      ['a', { _awaiting: awaiting, _inCircle: true, _background: background }],
      ['b', {}],
    ]),
  );
  assert.deepEqual([all.awaiting, all.inCircle, all.background, all.busy], [awaiting, true, background, false]);
  for (const field of ['awaiting', 'inCircle', 'background']) assert.equal(field in none, false, field);
});
