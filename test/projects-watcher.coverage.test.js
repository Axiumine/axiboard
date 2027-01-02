// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/projects-watcher.ts: Claude's projects folders, one for each account, watched over a fake file system.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createProjectsWatcher } = require(srcPaths.file('src/main/app/projects-watcher.ts'));

const PROJECTS = '/home/u/.claude/projects';
const OTHER = '/accounts/work/projects';

function setup(over = {}) {
  const log = { errors: [] };
  const watchers = [];
  const timers = [];
  const calls = { resolve: [], detect: [], refresh: [], notify: [], mkdir: [] };
  const fs = {
    existsSync: (target) => (over.exists ? over.exists(target) : true),
    readdirSync: () => over.folders || [],
    watch(root, options, listener) {
      if (over.watchThrows) throw new Error('watch failed');
      const watcher = {
        root,
        options,
        listener,
        errorHandlers: [],
        on(event, fn) {
          this.errorHandlers.push(fn);
        },
      };
      watchers.push(watcher);
      return watcher;
    },
  };
  if (!over.noMkdir) {
    fs.mkdirSync = (target) => {
      calls.mkdir.push(target);
      if (over.mkdirThrows) throw new Error('no space');
    };
  }
  const handed = [];
  const deps = {
    fs,
    path,
    PROJECTS_DIR: PROJECTS,
    DEFAULT_HARNESS: 'claude',
    harnessEnabled: () => over.enabled !== false,
    claudeHarness: {
      listTranscripts: (dir) => {
        if (over.listThrows) throw new Error('unreadable');
        return [`${dir}/t.jsonl`];
      },
    },
    hasPendingLaunches: () => !!over.pending,
    resolvePendingLaunches: (candidates) => calls.resolve.push(candidates),
    detectSessionTransitions: (folder) => calls.detect.push(folder),
    refreshFolder: (folder) => {
      calls.refresh.push(folder);
      if (over.refreshThrows) throw new Error('refresh broke');
    },
    notifyRendererProjectsChanged: (scope) => calls.notify.push(scope),
    setProjectsWatcher: (watcher) => handed.push(watcher),
    setTimeout: (fn, ms) => {
      const timer = { fn, ms, cleared: false, unref: () => undefined };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => {
      timer.cleared = true;
    },
    console: { error: (...args) => log.errors.push(args.map(String).join(' ')) },
  };
  if (over.roots) deps.claudeRoots = () => over.roots;
  return { start: createProjectsWatcher(() => deps).startProjectsWatcher, watchers, timers, calls, log, handed };
}

test('without a list of accounts only the default projects folder is watched', () => {
  const s = setup();
  s.start();
  assert.deepEqual(
    s.watchers.map((w) => [w.root, w.options]),
    [[PROJECTS, { recursive: true }]],
  );
  assert.equal(s.handed.length, 1);
});

test("every account's folder is watched; another account's is made when it is not there, and a failure to make it is let be", () => {
  const s = setup({ roots: [PROJECTS, OTHER] });
  s.start();
  assert.deepEqual(
    s.watchers.map((w) => w.root),
    [PROJECTS, OTHER],
  );
  assert.deepEqual(s.calls.mkdir, [OTHER], 'the default folder is not made');
  const failing = setup({ roots: [OTHER], mkdirThrows: true });
  failing.start();
  assert.equal(failing.watchers.length, 1);
  const bare = setup({ roots: [OTHER], noMkdir: true });
  bare.start();
  assert.equal(bare.watchers.length, 1);
});

test('a folder that is not there, or a CLI that is turned off, is not watched', () => {
  const missing = setup({ exists: () => false });
  missing.start();
  assert.deepEqual(missing.watchers, []);
  const off = setup({ enabled: false });
  off.start();
  assert.deepEqual(off.watchers, []);
});

test('a default folder that is not there yet is looked for, then watched, and what is in it is indexed', () => {
  let there = false;
  const s = setup({ exists: () => there, folders: ['-p', '.git'] });
  s.start();
  assert.deepEqual([s.watchers, s.timers.map((t) => t.ms), s.calls.mkdir], [[], [4000], []]);
  s.timers[0].fn();
  assert.equal(s.timers.length, 2, 'looked for again');
  there = true;
  s.timers[1].fn();
  assert.deepEqual(
    s.watchers.map((w) => [w.root, w.options]),
    [[PROJECTS, { recursive: true }]],
  );
  // No event comes for what was written before: one pass indexes it.
  assert.equal(s.timers[2].ms, 500);
  s.timers[2].fn();
  assert.deepEqual(s.calls.refresh, ['-p']);
  assert.deepEqual(s.calls.notify, ['sessions']);
});

test('what stops the watchers ends the look for a folder', () => {
  const s = setup({ exists: () => false });
  s.start();
  s.handed[0].on('error', () => assert.fail('nothing fails'));
  s.handed[0].close();
  assert.equal(s.timers[0].cleared, true);
});

test('events of transcripts and top-level folders are debounced into one pass; the rest are ignored', () => {
  const s = setup({ roots: [PROJECTS, OTHER], exists: (target) => !target.endsWith('-gone') });
  s.start();
  const [own, other] = s.watchers;
  own.listener('change', null);
  own.listener('change', '');
  own.listener('change', '.git/HEAD');
  own.listener('change', '-p/notes.json');
  assert.deepEqual(s.timers, []);
  own.listener('change', '-p/a.jsonl');
  own.listener('rename', '-q');
  own.listener('rename', '-gone');
  assert.equal(s.timers.length, 3);
  assert.deepEqual(
    s.timers.map((t) => t.cleared),
    [true, true, false],
  );
  assert.equal(s.timers[2].ms, 500);
  other.listener('change', 'acc-p/b.jsonl');
  s.timers[3].fn();
  assert.deepEqual(s.calls.detect, [path.join(OTHER, 'acc-p')]);
  assert.deepEqual(s.calls.refresh, [path.join(OTHER, 'acc-p')]);
  assert.deepEqual(s.calls.notify, ['sessions']);
  assert.deepEqual(s.calls.resolve, [], 'no launch was waiting');
  s.timers[2].fn();
  assert.deepEqual(s.calls.detect.slice(1), ['-p', '-q'], 'a folder that is gone is refreshed without a transition check');
  assert.deepEqual(s.calls.refresh.slice(1), ['-p', '-q', '-gone']);
});

test('a folder written all the time puts the pass off for two seconds at most', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const s = setup();
  s.start();
  const write = () => s.watchers[0].listener('change', '-p/a.jsonl');
  // Every 400 ms, sooner than the half second of quiet.
  for (let round = 0; round < 5; round += 1) {
    write();
    t.mock.timers.tick(400);
  }
  assert.equal(s.timers.length, 5);
  // From here the one that waits is left to run: it is not cleared, and no other is made.
  write();
  write();
  assert.deepEqual([s.timers.length, s.timers[4].cleared], [5, false]);
  s.timers[4].fn();
  assert.deepEqual(s.calls.refresh, ['-p']);
  // The next change starts a wait of its own, put off as before.
  write();
  write();
  assert.deepEqual([s.timers.length, s.timers[5].cleared, s.timers[6].cleared], [7, true, false]);
});

test('a waiting launch claims the transcripts of the changed folders before they are indexed', () => {
  const s = setup({ pending: true });
  s.start();
  s.watchers[0].listener('change', '-p/a.jsonl');
  s.timers[0].fn();
  assert.deepEqual(s.calls.resolve, [[`${PROJECTS}/-p/t.jsonl`]]);
  const broken = setup({ pending: true, listThrows: true });
  broken.start();
  broken.watchers[0].listener('change', '-p/a.jsonl');
  broken.timers[0].fn();
  assert.deepEqual(broken.calls.resolve, [[]]);
  assert.deepEqual(broken.calls.refresh, ['-p']);
});

test('a pass with no folder tells the renderer nothing', () => {
  const s = setup();
  s.start();
  s.watchers[0].listener('change', '-p/a.jsonl');
  s.timers[0].fn();
  s.timers[0].fn();
  assert.deepEqual(s.calls.notify, ['sessions'], 'the second pass had no folder left');
});

test('watch errors and a watcher that cannot start are logged', () => {
  const s = setup();
  s.start();
  s.watchers[0].errorHandlers[0](new Error('EMFILE'));
  assert.deepEqual(s.log.errors, ['Projects watcher error: Error: EMFILE']);
  const failing = setup({ watchThrows: true });
  failing.start();
  assert.deepEqual(failing.log.errors, ['Failed to start projects watcher: Error: watch failed']);
  assert.deepEqual(failing.handed, []);
});

test('a pass that throws, in the timer, is logged and does not escape', () => {
  const s = setup({ refreshThrows: true });
  s.start();
  s.watchers[0].listener('change', '-p/a.jsonl');
  s.timers[0].fn();
  assert.deepEqual(s.log.errors, ['[projects-watch] the pass over the changed folders failed Error: refresh broke']);
});
