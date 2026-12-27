// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import { launchChip, launcherOf, launchGroupOf, launchIndex, launchLabel } from '../launches';
import type { Folder, Session } from '../model';

const APP = '/Users/demo/app';
const API = '/Users/demo/api';

// A lead that started two sessions, one of them in another folder; and one of nobody's.
const folders: Folder[] = [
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
const session = (id: string) => byId.get(id)!;

test('the index has every session of every folder, by its id', () => {
  expect([...byId.keys()]).toEqual(['p', 'c1', 'alone', 'c2', 'orphan']);
  expect(launchIndex([]).size).toBe(0);
});

test("a launched session is labelled with its launcher's title, and its own name in the squad", () => {
  expect(launchLabel(session('c1'), byId)).toBe('↳ Fix parser · tester');
  expect(launchLabel(session('c2'), byId)).toBe('↳ Fix parser');
  // Without its launcher in the list, or without a launcher: nothing.
  expect(launchLabel(session('orphan'), byId)).toBeNull();
  expect(launchLabel(session('alone'), byId)).toBeNull();
  expect(launchLabel(session('p'), byId)).toBeNull();
  expect(launchLabel({ sessionId: 'x', projectPath: APP, launchedBy: 'x' }, new Map([['x', { sessionId: 'x', projectPath: APP }]]))).toBeNull();
});

test("the launcher a session's header links to", () => {
  expect(launcherOf(session('c2'), byId)?.sessionId).toBe('p');
  expect(launcherOf(session('orphan'), byId)).toBeNull();
  expect(launcherOf(session('p'), byId)).toBeNull();
});

test("the Sessions list's chip: who started it, or how many it started", () => {
  expect(launchChip(session('c1'), byId)).toBe('↳ Fix parser · tester');
  expect(launchChip(session('p'), byId)).toBe('⇢ 2');
  expect(launchChip(session('alone'), byId)).toBeNull();
  expect(launchChip(session('orphan'), byId)).toBeNull();
});

test("a session of an app outside Axiboard has the app's name on its chips and its group", () => {
  const out = { sessionId: 'out', projectPath: APP, summary: 'Fix it', launchedBy: 'client:c1', launchedFrom: 'Claude web', squadName: 'fixer' };
  const long = { ...out, launchedFrom: 'x'.repeat(50), squadName: null };
  expect(launchLabel(out, byId)).toBe('↳ Claude web · fixer');
  expect(launchChip(out, byId)).toBe('↳ Claude web · fixer');
  expect(launchChip(long, byId)).toBe(`↳ ${'x'.repeat(39)}…`);
  expect(launchGroupOf(out, byId)).toEqual({ key: 'client:c1', label: 'Started from Claude web' });
});

test('a session the user started from the phone or by voice says so, unless it started others', () => {
  const far = { sessionId: 'far', projectPath: APP, summary: 'Fix it', launchedBy: null, origin: 'phone' as const };
  expect(launchLabel(far, byId)).toBeNull();
  expect(launchChip(far, byId)).toBe('↳ phone');
  expect(launchGroupOf(far, byId)).toEqual({ key: 'user:phone', label: 'Started from the phone' });
  expect(launchChip({ ...far, origin: 'voice' }, byId)).toBe('↳ voice');
  expect(launchChip({ ...session('p'), origin: 'phone' }, byId)).toBe('⇢ 2');
  expect(launchGroupOf({ ...session('p'), origin: 'phone' }, byId).key).toBe('p');
  // What a newer computer may send.
  const newer: Session = JSON.parse(JSON.stringify({ ...far, origin: 'watch' }));
  expect(launchChip(newer, byId)).toBeNull();
  expect(launchGroupOf(newer, byId).key).toBe('none');
});

test('the group under "Launched by"', () => {
  expect(launchGroupOf(session('p'), byId)).toEqual({ key: 'p', label: 'Fix parser and the sessions it started' });
  expect(launchGroupOf(session('c2'), byId)).toEqual({ key: 'p', label: 'Fix parser and the sessions it started' });
  expect(launchGroupOf(session('orphan'), byId)).toEqual({ key: 'none', label: 'Not started by a session', last: true });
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
  expect(launchGroupOf(nested.get('leaf')!, nested)).toEqual({ key: 'mid', label: 'Started by A title far too long to fit on a chip o…' });
});
