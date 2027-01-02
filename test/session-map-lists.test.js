// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map from the lists an app has (shared/src/session-map/from-lists.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { factsFromLists, missingStarters } = require(srcPaths.file('shared/src/session-map/from-lists'));
const { mapRoots } = require(srcPaths.file('shared/src/session-map/tree'));
const { NO_FILTERS, seenMap } = require(srcPaths.file('shared/src/session-map/filters'));
const { originName, originSentence } = require(srcPaths.file('shared/src/session-map/words'));

const AT = '2026-05-02T10:00:00.000Z';
const lists = (sessions, over = {}) => ({
  sessions,
  titleOf: ({ sessionId }) => `Title of ${sessionId}`,
  stateOf: () => 'idle',
  projectOf: ({ projectId }) => (projectId ? { id: projectId, name: projectId.toUpperCase() } : null),
  trackOf: () => null,
  scheduleName: (id) => (id === 'nightly' ? 'Nightly check' : null),
  memoryOf: () => null,
  contextOf: () => null,
  pullRequestOf: () => null,
  ...over,
});
const ANSWER = { questions: [], things: [], from: {}, models: {}, titles: {} };
const facts = (sessions, answer = {}, over = {}) => factsFromLists(lists(sessions, over), { ...ANSWER, ...answer }).sessions;

test('a session has what its row says, and what the computer adds', () => {
  const row = { sessionId: 's1', projectId: 'shop', created: AT, modified: AT, messageCount: 4, runtime: 'codex', squadName: 'tests', agentId: 'qa', agentName: 'Tester' };
  const [session] = facts([row], { models: { s1: 'gpt-5' } }, { trackOf: () => 'Checkout', memoryOf: () => 5, contextOf: () => 6, pullRequestOf: () => 7 });
  const at = Date.parse(AT);
  assert.deepEqual(session, {
    ...{ id: 's1', title: 'Title of s1', project: { id: 'shop', name: 'SHOP' }, state: 'idle', track: 'Checkout', agent: { id: 'qa', name: 'Tester' }, squad: 'tests' },
    ...{ cli: 'codex', model: 'gpt-5', startedAt: at, at, messages: 4, context: 6, memory: 5, pullRequest: 7, from: null, origin: { kind: 'user', name: '' } },
  });
});

test('one the lists say little of is there all the same, before the computer has answered too', () => {
  const made = factsFromLists(lists([{ sessionId: 's1', agentName: 'Old one', created: 'not a date' }]), null);
  const [{ project, agent, cli, startedAt, messages, squad }] = made.sessions;
  assert.deepEqual([project, agent, cli, startedAt, messages, squad], [{ id: null, name: 'No project' }, { id: null, name: 'Old one' }, 'claude', null, 0, null]);
  assert.deepEqual([made.questions, made.things], [[], []]);
});

test('a shell with no agent in it runs on no CLI', () => {
  const [{ cli }] = facts([{ sessionId: 'sh', type: 'terminal' }]);
  assert.equal(cli, 'terminal');
});

test('it comes from who started it; else from the one it continues, or was asked from', () => {
  const from = { next: { sessionId: 'first', link: 'continued' }, both: { sessionId: 'first', link: 'asked' }, self: { sessionId: 'self', link: 'continued' } };
  const sessions = facts([{ sessionId: 'first', launchedBy: 'first' }, { sessionId: 'next' }, { sessionId: 'both', launchedBy: 'lead' }, { sessionId: 'self' }], { from, titles: { lead: 'The lead' } });
  assert.deepEqual(
    sessions.map((session) => session.from),
    [null, { sessionId: 'first', link: 'continued', title: undefined }, { sessionId: 'lead', link: 'started', title: 'The lead' }, null],
  );
});

test('the user, from wherever, a schedule and an app outside are no session', () => {
  const sessions = facts([
    { sessionId: 'a', launchedBy: 'user:phone', origin: 'phone' },
    { sessionId: 'b', scheduleId: 'nightly' },
    { sessionId: 'c', scheduleId: 'deleted' },
    { sessionId: 'd', launchedBy: 'client:1', launchedFrom: 'Claude web' },
  ]);
  assert.ok(sessions.every((session) => session.from === null));
  assert.deepEqual(
    sessions.map(({ origin }) => [origin.kind, origin.name]),
    [
      ['phone', ''],
      ['schedule', 'Nightly check'],
      ['schedule', 'Scheduled task'],
      ['app', 'Claude web'],
    ],
  );
});

test('the starters that are in no list are asked for, once each', () => {
  const sessions = [{ sessionId: 'a', launchedBy: 'gone' }, { sessionId: 'b', launchedBy: 'gone' }, { sessionId: 'c', launchedBy: 'a' }, { sessionId: 'd', launchedBy: 'client:1' }, { sessionId: 'e' }];
  assert.deepEqual(missingStarters(sessions), ['gone']);
  assert.deepEqual(missingStarters(sessions, { e: { sessionId: 'older', link: 'continued' } }), ['gone', 'older']);
});

test('a starter that is in no list leaves its title in its place, or that it was deleted', () => {
  const words = (titles) => {
    const [root] = seenMap(mapRoots({ sessions: facts([{ sessionId: 'a', launchedBy: 'gone' }], { titles }), questions: [], things: [] }), { ...NO_FILTERS, showsAlone: true }).roots;
    return [originName(root), originSentence(root)];
  };
  assert.deepEqual(words({ gone: 'Plan the work' }), ['Plan the work', 'Started by Plan the work, which is in no list any more']);
  assert.deepEqual(words({}), ['Deleted session', 'Started by a session that was deleted']);
});
