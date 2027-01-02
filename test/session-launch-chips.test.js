// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who started a session: the chips and the group under "Launched by" (shared/src/session-launches.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { launchChip, launchChips, launcherOf, launchGroupOf, launchIndex, launchLabel, previousOf, startedBy } = require(srcPaths.file('shared/src/session-launches'));

const APP = '/Users/demo/app';
const API = '/Users/demo/api';

// A lead that started two sessions, one of them in another folder; and one of nobody's.
const folders = [
  {
    folder: 'a',
    projectPath: APP,
    sessions: [
      { sessionId: 'p', projectPath: APP, name: 'Fix parser', squadName: 'lead' },
      { sessionId: 'c1', projectPath: APP, summary: 'Write the tests', launchedBy: 'p', squadName: 'tester' },
      { sessionId: 'alone', projectPath: APP, summary: 'Something else', launchedBy: null, squadName: null },
    ],
  },
  {
    folder: 'b',
    projectPath: API,
    sessions: [
      { sessionId: 'c2', projectPath: API, aiTitle: 'Review', launchedBy: 'p' },
      { sessionId: 'orphan', projectPath: API, summary: 'Left', launchedBy: 'gone', squadName: 'docs' },
    ],
  },
];

const byId = launchIndex(folders);
const session = (id) => byId.get(id);

test('the index has every session of every folder, by its id', () => {
  assert.deepEqual([...byId.keys()], ['p', 'c1', 'alone', 'c2', 'orphan']);
  assert.equal(launchIndex([]).size, 0);
});

test("a launched session is labelled with its launcher's title, and its own name in the squad", () => {
  assert.equal(launchLabel(session('c1'), byId), '↳ Fix parser · tester');
  assert.equal(launchLabel(session('c2'), byId), '↳ Fix parser');
  // Without its launcher in the list, or without a launcher: nothing.
  assert.equal(launchLabel(session('orphan'), byId), null);
  assert.equal(launchLabel(session('alone'), byId), null);
  assert.equal(launchLabel(session('p'), byId), null);
  assert.equal(launchLabel({ sessionId: 'x', projectPath: APP, launchedBy: 'x' }, new Map([['x', { sessionId: 'x', projectPath: APP }]])), null);
});

test("the launcher a session's header links to", () => {
  assert.equal(launcherOf(session('c2'), byId)?.sessionId, 'p');
  assert.equal(launcherOf(session('orphan'), byId), null);
  assert.equal(launcherOf(session('p'), byId), null);
});

test("the Sessions list's chip: who started it, or how many it started", () => {
  assert.equal(launchChip(session('c1'), byId), '↳ Fix parser · tester');
  assert.equal(launchChip(session('p'), byId), '⇢ 2');
  assert.equal(launchChip(session('alone'), byId), null);
  assert.equal(launchChip(session('orphan'), byId), null);
});

test("a session of an app outside Axiboard has the app's name on its chips and its group", () => {
  const out = { sessionId: 'out', projectPath: APP, summary: 'Fix it', launchedBy: 'client:c1', launchedFrom: 'Claude web', squadName: 'fixer' };
  const long = { ...out, launchedFrom: 'x'.repeat(50), squadName: null };
  assert.equal(launchLabel(out, byId), '↳ Claude web · fixer');
  assert.equal(launchChip(out, byId), '↳ Claude web · fixer');
  assert.equal(launchChip(long, byId), `↳ ${'x'.repeat(39)}…`);
  assert.deepEqual(launchGroupOf(out, byId), { key: 'client:c1', label: 'Started from Claude web' });
});

test('a session the user started from the phone or by voice says so, unless it started others', () => {
  const far = { sessionId: 'far', projectPath: APP, summary: 'Fix it', launchedBy: null, origin: 'phone' };
  assert.equal(launchLabel(far, byId), null);
  assert.equal(launchChip(far, byId), '↳ phone');
  assert.deepEqual(launchGroupOf(far, byId), { key: 'user:phone', label: 'Started from the phone' });
  assert.equal(launchChip({ ...far, origin: 'voice' }, byId), '↳ voice');
  assert.equal(launchChip({ ...session('p'), origin: 'phone' }, byId), '⇢ 2');
  assert.equal(launchGroupOf({ ...session('p'), origin: 'phone' }, byId).key, 'p');
  // What a newer computer may send.
  const newer = JSON.parse(JSON.stringify({ ...far, origin: 'watch' }));
  assert.equal(launchChip(newer, byId), null);
  assert.equal(launchGroupOf(newer, byId).key, 'none');
});

test('a session the user started where it is read is marked as one of the computer, and one from elsewhere is not', () => {
  const here = { sessionId: 'here', projectPath: APP, summary: 'Fix it', launchedBy: null, origin: 'terminal' };
  assert.equal(launchChip(here, byId), '↳ terminal');
  assert.equal(launchChip(here, byId, 'terminal'), null);
  assert.deepEqual(launchGroupOf(here, byId, 'terminal'), { key: 'none', label: 'Not started by a session', last: true });
  assert.equal(launchChip({ ...here, origin: 'phone' }, byId, 'terminal'), '↳ phone');
  assert.equal(launchGroupOf({ ...here, origin: 'voice' }, byId, 'terminal').key, 'user:voice');
  // Who started others is told the same wherever it is read.
  assert.equal(launchChip({ ...session('p'), origin: 'terminal' }, byId, 'terminal'), '⇢ 2');
  assert.equal(launchChip(session('c1'), byId, 'terminal'), '↳ Fix parser · tester');
});

test('the group under "Launched by"', () => {
  assert.deepEqual(launchGroupOf(session('p'), byId), { key: 'p', label: 'Fix parser and the sessions it started' });
  assert.deepEqual(launchGroupOf(session('c2'), byId), { key: 'p', label: 'Fix parser and the sessions it started' });
  assert.deepEqual(launchGroupOf(session('orphan'), byId), { key: 'none', label: 'Not started by a session', last: true });
  const nested = launchIndex([
    {
      folder: 'a',
      projectPath: APP,
      sessions: [
        { sessionId: 'top', projectPath: APP, name: 'Top' },
        { sessionId: 'mid', projectPath: APP, name: 'A title far too long to fit on a chip or in the name of a group', launchedBy: 'top' },
        { sessionId: 'leaf', projectPath: APP, name: 'Leaf', launchedBy: 'mid' },
      ],
    },
  ]);
  assert.deepEqual(launchGroupOf(nested.get('leaf'), nested), { key: 'mid', label: 'Started by A title far too long to fit on a chip o…' });
});

test("a starter's chip uses the first name it has, and says so when it has none", () => {
  const starter = (extra) => ({ sessionId: 'p', projectPath: APP, ...extra });
  const child = { sessionId: 'c', projectPath: APP, launchedBy: 'p' };
  const chip = (extra) => launchChip(child, launchIndex([{ folder: 'f', projectPath: APP, sessions: [starter(extra), child] }]));
  assert.equal(chip({ aiTitle: 'Made by the agent' }), '↳ Made by the agent');
  assert.equal(chip({ firstPrompt: 'Do the thing' }), '↳ Do the thing');
  assert.equal(chip({}), '↳ New session');
  assert.equal(chip({ name: 'n'.repeat(41) }), `↳ ${'n'.repeat(39)}…`);
});

test('a row has both chips: who started the session, and how many it started', () => {
  const middle = { ...session('p'), sessionId: 'm', launchedBy: 'p', squadName: null };
  const index = launchIndex([{ sessions: [session('p'), middle, { ...session('alone'), sessionId: 'n', launchedBy: 'm' }] }]);
  assert.deepEqual(launchChips(middle, index), [launchChip(middle, index), '⇢ 1']);
  assert.deepEqual(launchChips(session('p'), index), ['⇢ 1']);
  assert.deepEqual(launchChips(session('alone'), index), []);
});

test('the sessions that one started, and the one that another continues: the latest link still listed', () => {
  assert.deepEqual(
    startedBy(session('p'), byId).map(({ sessionId }) => sessionId),
    ['c1', 'c2'],
  );
  assert.deepEqual(startedBy(session('alone'), byId), []);
  const links = { alone: { from: ['c1', 'c2', 'gone'], title: 'Review' }, c1: { from: ['gone'], title: 'Gone' } };
  assert.equal(previousOf(session('alone'), links, byId), session('c2'));
  assert.deepEqual([previousOf(session('c1'), links, byId), previousOf(session('p'), links, byId)], [null, null]);
});
