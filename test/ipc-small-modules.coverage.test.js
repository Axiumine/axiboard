// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small ipc/<domain>.ts modules (prompt improver, schedules, tasks, the
// Task Manager, worktrees, shell): each channel gets the arguments a renderer
// sends, and the module hands the dependency exactly what it should, and
// answers what the dependency answered.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recorder, wrappers } = require('../testing/ipc-recorder');

const load = (name) => require(srcPaths.file(name));

/** A method that records its calls and answers `answer` (a function or a value). */
function spy(answer) {
  const calls = [];
  const fn = (...args) => {
    calls.push(args);
    return typeof answer === 'function' ? answer(...args) : answer;
  };
  fn.calls = calls;
  return fn;
}

// --- prompt-improver ---

function improverRig({ global = null } = {}) {
  const rec = recorder();
  const emitted = [];
  const stored = [];
  const deps = {
    promptImprover: { improve: spy((id, prompt, opts) => ({ improved: [id, prompt, opts] })), cancel: spy((id) => id === 's1') },
    PromptImproverModel: {
      normalizeSettings: (s) => ({ normalized: true, ...(s || {}), models: (s && s.models) || {} }),
      validateSettings: (changes) => (changes && changes.bad ? { ok: false, error: 'bad settings' } : { ok: true }),
      DEFAULT_TEMPLATE: 'tpl',
      PLACEHOLDERS: ['{{prompt}}'],
    },
    getSetting: spy(() => global),
    setSetting: (key, value) => stored.push([key, value]),
    commandCatalog: { clis: () => ['claude', 'codex', 'opencode'] },
    harnessEnabled: (id) => id !== 'codex',
    emit: (...args) => emitted.push(args),
  };
  load('ipc/prompt-improver').register(rec.ipcMain, () => deps);
  return { rec, deps, emitted, stored };
}

test('improve-prompt passes the mode and the runtime only when they are strings', async () => {
  const { rec, deps } = improverRig();
  assert.deepEqual(await rec.invoke('improve-prompt', 's1', 'hi', { mode: 'recent', runtime: 'codex' }), { improved: ['s1', 'hi', { mode: 'recent', runtime: 'codex' }] });
  assert.deepEqual(deps.promptImprover.improve.calls.at(-1), ['s1', 'hi', { mode: 'recent', runtime: 'codex' }]);
  rec.invoke('improve-prompt', 's2', 'yo', { mode: 5, runtime: {} });
  assert.deepEqual(deps.promptImprover.improve.calls.at(-1), ['s2', 'yo', { mode: undefined, runtime: null }]);
  for (const options of [undefined, null, 'recent', 0]) {
    rec.invoke('improve-prompt', 's3', 'p', options);
    assert.deepEqual(deps.promptImprover.improve.calls.at(-1), ['s3', 'p', { mode: undefined, runtime: null }], String(options));
  }
});

test('cancel-prompt-improvement answers what the improver says', () => {
  const { rec, deps } = improverRig();
  assert.deepEqual(rec.invoke('cancel-prompt-improvement', 's1'), { ok: true });
  assert.deepEqual(rec.invoke('cancel-prompt-improvement', 'other'), { ok: false });
  assert.deepEqual(deps.promptImprover.cancel.calls, [['s1'], ['other']]);
});

test('get-prompt-improver-settings gives the settings, the template, the placeholders and the enabled CLIs', () => {
  const stored = { promptImprover: { engine: 'codex' } };
  assert.deepEqual(improverRig({ global: stored }).rec.invoke('get-prompt-improver-settings'), {
    settings: { normalized: true, engine: 'codex', models: {} },
    defaultTemplate: 'tpl',
    placeholders: ['{{prompt}}'],
    clis: ['claude', 'opencode'],
  });
  // No global settings yet: the improver starts from the defaults.
  assert.deepEqual(improverRig().rec.invoke('get-prompt-improver-settings').settings, { normalized: true, models: {} });
});

test('set-prompt-improver-settings refuses a bad change and stores nothing', () => {
  const { rec, stored, emitted } = improverRig();
  assert.deepEqual(rec.invoke('set-prompt-improver-settings', { bad: true }), { ok: false, error: 'bad settings' });
  assert.deepEqual(stored, []);
  assert.deepEqual(emitted, []);
});

test('set-prompt-improver-settings merges a change into the stored ones, keeps the rest of global and says so', () => {
  const global = { theme: 'dark', promptImprover: { engine: 'claude', models: { claude: 'a', codex: 'b' } } };
  const { rec, stored, emitted } = improverRig({ global });
  const answer = rec.invoke('set-prompt-improver-settings', { engine: 'codex', models: { codex: 'c' } });
  const next = { normalized: true, engine: 'codex', models: { claude: 'a', codex: 'c' } };
  assert.deepEqual(answer, { ok: true, settings: next });
  assert.deepEqual(stored, [['global', { theme: 'dark', promptImprover: next }]]);
  assert.deepEqual(emitted, [['prompt-improver-settings-changed', next]]);
});

test('set-prompt-improver-settings with nothing stored and no models in the change', () => {
  const { rec, stored } = improverRig();
  assert.deepEqual(rec.invoke('set-prompt-improver-settings', { engine: 'session' }).settings, { normalized: true, engine: 'session', models: {} });
  assert.deepEqual(stored[0][1].promptImprover.models, {});
  // null as a change is a valid empty one.
  assert.deepEqual(rec.invoke('set-prompt-improver-settings', null), { ok: true, settings: { normalized: true, models: {} } });
});

// --- schedules ---

test('the schedule channels pass an empty object for a missing spec or patch', async () => {
  const rec = recorder();
  const projects = Object.fromEntries(['listSchedules', 'createSchedule', 'updateSchedule', 'deleteSchedule', 'resolveScheduleLaunch', 'resolveScheduleContext'].map((name) => [name, spy((...args) => [name, ...args])]));
  load('ipc/schedules').register(rec.ipcMain, wrappers, () => ({ projects, testCheck: spy((spec) => ['testCheck', spec]) }));
  assert.deepEqual(await rec.invoke('list-schedules'), ['listSchedules']);
  assert.deepEqual(await rec.invoke('create-schedule', { cron: 'x' }), ['createSchedule', { cron: 'x' }]);
  assert.deepEqual(await rec.invoke('create-schedule', null), ['createSchedule', {}]);
  assert.deepEqual(await rec.invoke('update-schedule', 'id1', { on: true }), ['updateSchedule', 'id1', { on: true }]);
  assert.deepEqual(await rec.invoke('update-schedule', 'id1'), ['updateSchedule', 'id1', {}]);
  assert.deepEqual(await rec.invoke('delete-schedule', 'id1'), ['deleteSchedule', 'id1']);
  assert.deepEqual(await rec.invoke('resolve-schedule-launch', 'id2'), ['resolveScheduleLaunch', 'id2']);
  assert.deepEqual(await rec.invoke('get-schedule-context', { a: 1 }), ['resolveScheduleContext', { a: 1 }]);
  assert.deepEqual(await rec.invoke('get-schedule-context', undefined), ['resolveScheduleContext', {}]);
  assert.deepEqual(await rec.invoke('test-schedule-check', { cwd: '/p' }), ['testCheck', { cwd: '/p' }]);
});

// --- tasks ---

test('the task channels reach the task manager with the project and the label', () => {
  const rec = recorder();
  const names = ['listTasks', 'listTasksForProjects', 'getRun', 'startTask', 'stopTask', 'stopAllTasks', 'restartTask', 'sendInput', 'resize'];
  const taskManager = Object.fromEntries(names.map((name) => [name, spy((...args) => [name, ...args])]));
  load('ipc/tasks').register(rec.ipcMain, () => ({ taskManager }));
  assert.deepEqual(rec.invoke('list-project-tasks', '/p'), ['listTasks', '/p']);
  assert.deepEqual(rec.invoke('list-tasks-for-projects', ['/p', '/q']), ['listTasksForProjects', ['/p', '/q']]);
  assert.deepEqual(rec.invoke('get-task-run', '/p', 'dev'), ['getRun', '/p', 'dev']);
  assert.deepEqual(rec.invoke('start-task', '/p', 'dev'), ['startTask', '/p', 'dev']);
  assert.deepEqual(rec.invoke('stop-task', '/p', 'dev'), ['stopTask', '/p', 'dev']);
  assert.deepEqual(rec.invoke('stop-all-tasks', '/p'), ['stopAllTasks', '/p']);
  assert.deepEqual(rec.invoke('restart-task', '/p', 'dev'), ['restartTask', '/p', 'dev']);
  rec.send('task-input', '/p', 'dev', 'ls\n');
  rec.send('task-resize', '/p', 'dev', 80, 24);
  assert.deepEqual(taskManager.sendInput.calls, [['/p', 'dev', 'ls\n']]);
  assert.deepEqual(taskManager.resize.calls, [['/p', 'dev', 80, 24]]);
});

// --- task-manager ---

function managerRig(over = {}) {
  const rec = recorder();
  const log = [];
  const session = {
    stopRequested: false,
    pty: {
      kill: () => {
        log.push('kill');
        return 'killed';
      },
    },
  };
  const deps = {
    isProcessOwner: (owner) => !!owner && owner.kind !== 'bogus',
    mainWindow: null,
    ownerRootPid: (owner) => (owner.id === 'gone' ? null : 4242),
    processMonitor: {
      stopTree: (pid, stop) => ({ stopTree: pid, result: stop() }),
      killInTree: (root, pid, signal) => ({ killInTree: [root, pid, signal] }),
      killTree: (root) => ({ killTree: root }),
    },
    taskManager: {
      stopTask: (projectPath, label) => {
        log.push(['stopTask', projectPath, label]);
        return 'task-stopped';
      },
    },
    ownedSession: (id) => (id === 'none' ? null : session),
    ...over,
  };
  load('ipc/task-manager').register(rec.ipcMain, () => deps);
  return { rec, log, session, deps };
}

function fakeWindow({ destroyed = false, minimized = false } = {}) {
  const calls = [];
  return {
    calls,
    isDestroyed: () => destroyed,
    isMinimized: () => minimized,
    restore: () => calls.push('restore'),
    show: () => calls.push('show'),
    focus: () => calls.push('focus'),
    webContents: { send: (...args) => calls.push(['send', ...args]) },
  };
}

test('task-manager-open-owner brings the main window forward and tells it which owner to show', () => {
  const owner = { kind: 'session', id: 's1' };
  const shown = fakeWindow({ minimized: true });
  assert.equal(managerRig({ mainWindow: shown }).rec.invoke('task-manager-open-owner', owner), true);
  assert.deepEqual(shown.calls, ['restore', 'show', 'focus', ['send', 'task-manager-open-owner', owner]]);
  const open = fakeWindow();
  assert.equal(managerRig({ mainWindow: open }).rec.invoke('task-manager-open-owner', owner), true);
  assert.deepEqual(open.calls, ['show', 'focus', ['send', 'task-manager-open-owner', owner]]);
});

test('task-manager-open-owner refuses a bad owner, no window and a destroyed one', () => {
  const window = fakeWindow();
  assert.equal(managerRig({ mainWindow: window }).rec.invoke('task-manager-open-owner', { kind: 'bogus' }), false);
  assert.equal(managerRig({ mainWindow: null }).rec.invoke('task-manager-open-owner', { kind: 'task' }), false);
  const destroyed = fakeWindow({ destroyed: true });
  assert.equal(managerRig({ mainWindow: destroyed }).rec.invoke('task-manager-open-owner', { kind: 'task' }), false);
  assert.deepEqual([window.calls, destroyed.calls], [[], []]);
});

test('stop-owner stops the tree of a task through the task manager, and of a session through its PTY', async () => {
  const rig = managerRig();
  assert.deepEqual(await rig.rec.invoke('stop-owner', { kind: 'task', projectPath: '/p', label: 'dev' }), { stopTree: 4242, result: 'task-stopped' });
  assert.deepEqual(await rig.rec.invoke('stop-owner', { kind: 'session', id: 's1' }), { stopTree: 4242, result: 'killed' });
  assert.equal(rig.session.stopRequested, true);
  assert.deepEqual(rig.log, [['stopTask', '/p', 'dev'], 'kill']);
  // A session that is not there any more: nothing to stop, and nothing is marked.
  assert.deepEqual(await rig.rec.invoke('stop-owner', { kind: 'session', id: 'none' }), { stopTree: 4242, result: null });
  assert.deepEqual(await rig.rec.invoke('stop-owner', { kind: 'session', id: 'gone' }), { ok: false, error: 'Not running' });
});

test('kill-owned-process sends SIGTERM, or SIGKILL when forced, to a pid of the owner tree', async () => {
  const { rec } = managerRig();
  assert.deepEqual(await rec.invoke('kill-owned-process', { kind: 'task', id: 't' }, '77', false), { killInTree: [4242, 77, 'SIGTERM'] });
  assert.deepEqual(await rec.invoke('kill-owned-process', { kind: 'task', id: 't' }, 78, true), { killInTree: [4242, 78, 'SIGKILL'] });
  assert.deepEqual(await rec.invoke('kill-owned-process', { kind: 'task', id: 'gone' }, 1, true), { ok: false, error: 'Not running' });
});

test('force-stop-owner marks a session stopped, or stops a task, then kills the whole tree', async () => {
  const rig = managerRig();
  assert.deepEqual(await rig.rec.invoke('force-stop-owner', { kind: 'session', id: 's1' }), { killTree: 4242 });
  assert.equal(rig.session.stopRequested, true);
  assert.deepEqual(rig.log, []);
  assert.deepEqual(await rig.rec.invoke('force-stop-owner', { kind: 'task', projectPath: '/p', label: 'dev' }), { killTree: 4242 });
  assert.deepEqual(rig.log, [['stopTask', '/p', 'dev']]);
  assert.deepEqual(await rig.rec.invoke('force-stop-owner', { kind: 'task', id: 'gone' }), { ok: false, error: 'Not running' });
});

// --- worktrees ---

test('the worktree channels normalise the paths and the options before they reach worktrees.js', async () => {
  const rec = recorder();
  const names = [
    'listProjectWorktrees',
    'getSettings',
    'setSettings',
    'listRepoBranches',
    'suggestWorktreePath',
    'runPostCreate',
    'removeWorktree',
    'deleteBranch',
    'mergedWorktrees',
    'lockWorktree',
    'unlockWorktree',
    'moveWorktree',
    'repairWorktrees',
    'prunePreview',
    'pruneWorktrees',
    'attachToProject',
    'detachFromProject',
    'worktreeChanges',
    'worktreeFileDiff',
  ];
  const worktrees = Object.fromEntries(names.map((name) => [name, spy((...args) => [name, ...args])]));
  const trusted = [];
  const createProjectWorktree = (id, spec) => ['create', id, spec];
  load('ipc/worktrees').register(
    rec.ipcMain,
    {
      guarded: wrappers.guarded,
      trustingNewFolders:
        (fn) =>
        (id, ...rest) => {
          trusted.push(id);
          return fn(id, ...rest);
        },
      createProjectWorktree,
    },
    () => ({ worktrees }),
  );
  const call = (channel, ...args) => rec.invoke(channel, ...args);
  assert.deepEqual(await call('get-project-worktrees', 'p'), ['listProjectWorktrees', 'p']);
  assert.deepEqual(await call('get-worktree-settings', 'p'), ['getSettings', 'p']);
  assert.deepEqual(await call('set-worktree-settings', 'p', { a: 1 }), ['setSettings', 'p', { a: 1 }]);
  assert.deepEqual(await call('set-worktree-settings', 'p'), ['setSettings', 'p', {}]);
  assert.deepEqual(await call('list-worktree-branches', 'p', '/r'), ['listRepoBranches', 'p', '/r']);
  assert.deepEqual(await call('list-worktree-branches', 'p', undefined), ['listRepoBranches', 'p', '']);
  assert.deepEqual(await call('suggest-worktree-path', 'p', '/r', 'main'), ['suggestWorktreePath', 'p', '/r', 'main']);
  assert.deepEqual(await call('suggest-worktree-path', 'p', null, null), ['suggestWorktreePath', 'p', '', '']);
  assert.deepEqual(await call('worktree-create', 'p', { branch: 'b' }), ['create', 'p', { branch: 'b' }]);
  assert.deepEqual(await call('worktree-run-post-create', 'p', '/w'), ['runPostCreate', 'p', '/w']);
  assert.deepEqual(await call('worktree-remove', 'p', '/w', { force: true }), ['removeWorktree', 'p', '/w', { force: true }]);
  assert.deepEqual(await call('worktree-remove', 'p', 0, 0), ['removeWorktree', 'p', '', {}]);
  assert.deepEqual(await call('worktree-delete-branch', 'p', '/r', 'b', { force: true }), ['deleteBranch', 'p', '/r', 'b', { force: true }]);
  assert.deepEqual(await call('worktree-delete-branch', 'p', '/r', '', null), ['deleteBranch', 'p', '/r', '', {}]);
  assert.deepEqual(await call('worktree-merged', 'p', '/r', 'main'), ['mergedWorktrees', 'p', '/r', 'main']);
  assert.deepEqual(await call('worktree-merged', 'p', '/r'), ['mergedWorktrees', 'p', '/r', '']);
  assert.deepEqual(await call('worktree-lock', 'p', '/w', 'why'), ['lockWorktree', 'p', '/w', 'why']);
  assert.deepEqual(await call('worktree-lock', 'p', '/w'), ['lockWorktree', 'p', '/w', '']);
  assert.deepEqual(await call('worktree-unlock', 'p', '/w'), ['unlockWorktree', 'p', '/w']);
  assert.deepEqual(await call('worktree-move', 'p', '/w', '/n'), ['moveWorktree', 'p', '/w', '/n']);
  assert.deepEqual(await call('worktree-repair', 'p', '/r', ['/a', 7]), ['repairWorktrees', 'p', '/r', ['/a', '7']]);
  assert.deepEqual(await call('worktree-repair', 'p', '/r', 'nope'), ['repairWorktrees', 'p', '/r', []]);
  assert.deepEqual(await call('worktree-prune-preview', 'p', '/r'), ['prunePreview', 'p', '/r']);
  assert.deepEqual(await call('worktree-prune', 'p', '/r', { expire: 1 }), ['pruneWorktrees', 'p', '/r', { expire: 1 }]);
  assert.deepEqual(await call('worktree-prune', 'p', '/r'), ['pruneWorktrees', 'p', '/r', {}]);
  assert.deepEqual(await call('worktree-attach', 'p', '/w'), ['attachToProject', 'p', '/w']);
  assert.deepEqual(await call('worktree-detach', 'p', '/w'), ['detachFromProject', 'p', '/w']);
  assert.deepEqual(await call('worktree-changes', 'p', '/w'), ['worktreeChanges', 'p', '/w']);
  assert.deepEqual(await call('worktree-file-diff', 'p', '/w', 'a.txt'), ['worktreeFileDiff', 'p', '/w', 'a.txt']);
  assert.deepEqual(await call('worktree-file-diff', 'p', '/w', undefined), ['worktreeFileDiff', 'p', '/w', '']);
  // Only a move and an attach add folders the project did not have: those two are trusted.
  assert.deepEqual(trusted, ['p', 'p']);
});

// --- shell ---

function shellRig(over = {}) {
  const rec = recorder();
  const logged = [];
  const opened = [];
  const deps = {
    log: { info: (...args) => logged.push(args) },
    shell: {
      openExternal: (url) => {
        opened.push(['external', url]);
        return 'opened';
      },
      openPath: async (target) => {
        opened.push(['path', target]);
        return '';
      },
    },
    path: { resolve: (p) => `/abs/${p}` },
    fs: { existsSync: (p) => p !== '/abs/missing', statSync: (p) => ({ isDirectory: () => p !== '/abs/file' }) },
    revealFile: (filePath) => {
      if (filePath === 'boom') throw new Error('cannot reveal');
      return { revealed: filePath };
    },
    ...over,
  };
  load('ipc/shell').register(rec.ipcMain, () => deps);
  return { rec, logged, opened };
}

test('open-external logs the address and opens only http and https ones', () => {
  const { rec, logged, opened } = shellRig();
  assert.equal(rec.invoke('open-external', 'https://example.com/a'), 'opened');
  assert.equal(rec.invoke('open-external', 'HTTP://example.com'), 'opened');
  assert.equal(rec.invoke('open-external', 'file:///etc/passwd'), undefined);
  assert.equal(rec.invoke('open-external', 'javascript:alert(1)'), undefined);
  assert.deepEqual(opened, [
    ['external', 'https://example.com/a'],
    ['external', 'HTTP://example.com'],
  ]);
  assert.equal(logged.length, 4);
  assert.deepEqual(logged[2], ['[open-external IPC]', 'file:///etc/passwd']);
});

test('open-path reveals an existing folder and nothing else', async () => {
  const { rec, opened } = shellRig();
  assert.deepEqual(await rec.invoke('open-path', 'dir'), { ok: true });
  assert.deepEqual(await rec.invoke('open-path', 'missing'), { error: 'Not a folder' });
  assert.deepEqual(await rec.invoke('open-path', 'file'), { error: 'Not a folder' });
  assert.deepEqual(await rec.invoke('open-path', undefined), { ok: true });
  assert.deepEqual(opened, [
    ['path', '/abs/dir'],
    ['path', '/abs/'],
  ]);
});

test('open-path answers the error the OS gives, or the one that was thrown', async () => {
  const refused = shellRig({ shell: { openPath: async () => 'no file manager', openExternal() {} } });
  assert.deepEqual(await refused.rec.invoke('open-path', 'dir'), { error: 'no file manager' });
  const thrown = shellRig({
    path: {
      resolve: () => {
        throw new Error('bad path');
      },
    },
  });
  assert.deepEqual(await thrown.rec.invoke('open-path', 'x'), { error: 'bad path' });
});

test('reveal-file spreads what the reveal answered, or reports why it failed', () => {
  const { rec } = shellRig();
  assert.deepEqual(rec.invoke('reveal-file', '/a/b'), { ok: true, revealed: '/a/b' });
  assert.deepEqual(rec.invoke('reveal-file', 'boom'), { ok: false, error: 'cannot reveal' });
});
