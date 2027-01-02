// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { describeOpenWindows, windowsToRestore, MAX_WINDOWS } = require(srcPaths.file('window-restore'));

function fakeWindow(bounds, { destroyed = false, minimized = false, normal = null } = {}) {
  return {
    isDestroyed: () => destroyed,
    isMinimized: () => minimized,
    getBounds: () => ({ ...bounds }),
    getNormalBounds: () => ({ ...(normal || bounds) }),
  };
}

const options = {
  toolKinds: new Set(['task-manager', 'stats']),
  projectTabs: new Set(['overview', 'plan', 'files', 'git', 'settings']),
  projectExists: (id) => id !== 'gone',
  sessionRuns: (id) => !id.startsWith('ended'),
};

test('the open windows are kept with their place and size; closed ones are not', () => {
  const tools = new Map([
    ['task-manager', fakeWindow({ x: 10, y: 20, width: 640, height: 560 })],
    ['stats', fakeWindow({ x: 0, y: 0, width: 500, height: 500 }, { destroyed: true })],
  ]);
  const projects = new Map([
    ['p1\ngit', fakeWindow({ x: 100, y: 120, width: 1000, height: 760 })],
    ['p2\nfiles', fakeWindow({ x: 0, y: 0, width: 300, height: 300 }, { minimized: true, normal: { x: 40, y: 50, width: 900, height: 700 } })],
  ]);
  assert.deepEqual(describeOpenWindows(tools, projects), [
    { kind: 'task-manager', bounds: { x: 10, y: 20, width: 640, height: 560 } },
    { kind: 'project', projectId: 'p1', tab: 'git', bounds: { x: 100, y: 120, width: 1000, height: 760 } },
    { kind: 'project', projectId: 'p2', tab: 'files', bounds: { x: 40, y: 50, width: 900, height: 700 } },
  ]);
});

test('the saved list opens again what still can be, each window once', () => {
  const saved = [
    { kind: 'task-manager', bounds: { x: 10, y: 20, width: 640, height: 560 } },
    { kind: 'task-manager' },
    { kind: 'project', projectId: 'p1', tab: 'git', bounds: { x: 100.4, y: 120, width: 1000, height: 760 } },
    { kind: 'project', projectId: 'p1', tab: 'files' },
    { kind: 'project', projectId: 'p1', tab: 'git' },
    { kind: 'project', projectId: 'gone', tab: 'git' },
    { kind: 'project', projectId: '*', tab: 'map' },
    { kind: 'project', projectId: 'p1', tab: 'map' },
    { kind: 'project', projectId: 'p1', tab: 'session' },
    { kind: 'something-else' },
    { kind: 'project', projectId: '', tab: 'plan' },
    null,
    'stats',
  ];
  assert.deepEqual(windowsToRestore(saved, options), [
    { kind: 'task-manager', bounds: { x: 10, y: 20, width: 640, height: 560 } },
    { kind: 'project', projectId: 'p1', tab: 'git', bounds: { x: 100, y: 120, width: 1000, height: 760 } },
    { kind: 'project', projectId: 'p1', tab: 'files' },
    { kind: 'project', projectId: '*', tab: 'map' },
  ]);
});

test('a session window is kept with its sessions, and opens again with those that still run', () => {
  const bounds = { x: 5, y: 6, width: 900, height: 600 };
  const kept = describeOpenWindows(null, null, [{ win: fakeWindow(bounds), scope: 's0', sessionIds: ['ended-1', 's1', 's2'] }]);
  assert.deepEqual(kept, [{ kind: 'session', scope: 's0', sessionIds: ['ended-1', 's1', 's2'], bounds }]);
  assert.deepEqual(windowsToRestore([...kept, ...kept, { kind: 'session', scope: 's1', sessionIds: ['s1'] }], options), [
    { kind: 'session', scope: 's0', sessionIds: ['s1', 's2'], bounds },
    { kind: 'session', scope: 's1', sessionIds: ['s1'] },
  ]);
  const bad = [{ scope: 's0', sessionIds: ['ended-1'] }, { scope: 's0' }, { sessionIds: ['s1'] }, { scope: 's0', sessionIds: [7, ''] }];
  assert.deepEqual(
    windowsToRestore(
      bad.map((entry) => ({ kind: 'session', ...entry })),
      options,
    ),
    [],
    'one whose sessions all ended is not started again',
  );
});

test('bounds that make no sense are dropped, the window itself is kept', () => {
  const saved = [
    { kind: 'stats', bounds: { x: 0, y: 0, width: 20, height: 500 } },
    { kind: 'project', projectId: 'p1', tab: 'plan', bounds: { x: 'a', y: 0, width: 800, height: 600 } },
  ];
  assert.deepEqual(windowsToRestore(saved, options), [{ kind: 'stats' }, { kind: 'project', projectId: 'p1', tab: 'plan' }]);
});

test('a window of the GitLab tab, kept by an older Axiboard, opens on the Git tab, once for a project', () => {
  const bounds = { x: 10, y: 20, width: 900, height: 700 };
  assert.deepEqual(
    windowsToRestore(
      [
        { kind: 'project', projectId: 'p1', tab: 'gitlab', bounds },
        { kind: 'project', projectId: 'p1', tab: 'git' },
        { kind: 'project', projectId: 'p2', tab: 'gitlab' },
        { kind: 'project', projectId: 'p3' },
      ],
      options,
    ),
    [
      { kind: 'project', projectId: 'p1', tab: 'git', bounds },
      { kind: 'project', projectId: 'p2', tab: 'git' },
    ],
  );
});

test('nothing saved, or something that is not a list, opens nothing; the list has a limit', () => {
  assert.deepEqual(windowsToRestore(undefined, options), []);
  assert.deepEqual(windowsToRestore({ kind: 'stats' }, options), []);
  const many = Array.from({ length: 40 }, (_, i) => ({ kind: 'project', projectId: `p${i}`, tab: 'git' }));
  assert.equal(windowsToRestore(many, options).length, MAX_WINDOWS);
  const lookupFails = {
    ...options,
    projectExists: () => {
      throw new Error('db closed');
    },
  };
  assert.deepEqual(windowsToRestore([{ kind: 'project', projectId: 'p1', tab: 'git' }], lookupFails), []);
});
