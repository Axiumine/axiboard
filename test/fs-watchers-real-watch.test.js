// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of fs-watchers.test.js.

const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fileWatch, fakeWorld } = require('./helpers/fs-watchers-world');
const { createHarnessWatchers } = require(srcPaths.file('src/main/app/harness-watchers.ts'));

test('with the real fs.watch: a file that is gone for longer than the writes take to settle is followed again once it is back', async (t) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-watch-'));
  const file = path.join(dir, 'followed.txt');
  const away = path.join(dir, 'elsewhere.txt');
  fs.writeFileSync(file, 'one');
  const emitted = [];
  const handlers = {};
  // The times of the watch are made fifty times shorter, so that the look for a file that is gone runs in a moment.
  const quick = (fn, ms) => setTimeout(fn, Math.ceil(ms / 50));
  const context = {
    path,
    fs,
    setTimeout: quick,
    clearTimeout,
    emit: (...args) => emitted.push(args),
    log: { error: () => {} },
  };
  fileWatch.register(
    {
      handle: (name, fn) => {
        handlers[name] = fn;
      },
    },
    () => context,
  );
  const until = async (done) => {
    for (let waited = 0; !done() && waited < 60_000; waited += 10) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(done(), 'it happened in time');
  };
  try {
    const watched = { ...handlers['watch-file'](null, file) };
    // The watches of the system are shared by all the programs of the computer: with none left there is nothing to try.
    if (/EMFILE|ENOSPC/.test(watched.error ?? '')) {
      t.skip(watched.error);
      return;
    }
    assert.deepEqual(watched, { ok: true });
    fs.renameSync(file, away);
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.deepEqual(emitted, [], 'a file that is gone is not reported');
    fs.renameSync(away, file);
    await until(() => emitted.length === 1);
    assert.deepEqual(emitted, [['file-changed', file]]);
    fs.writeFileSync(file, 'two');
    await until(() => emitted.length === 2);
  } finally {
    handlers['unwatch-file'](null, file);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- The sessions of the other CLIs ---

/** A CLI that keeps transcripts in <YYYY>/<MM>/<DD>/ folders (codex), with or without an index of titles. */
function folderHarness(id, { titles = false } = {}) {
  return {
    id,
    folderPrefix: `${id}:`,
    sessionsRoot: () => `/home/${id}/sessions`,
    folderPath: (folder) => `/home/${id}/sessions/${folder}`,
    listTranscripts: (dir) => [`${dir}/one.jsonl`],
    ...(titles && { titleIndexPath: () => `/home/${id}/session_index.jsonl`, readSessionTitles: () => new Map() }),
  };
}

/** A CLI that keeps its sessions in one database (OpenCode). */
const databaseHarness = { id: 'opencode', folderPrefix: 'opencode:', watchPaths: () => ['/home/oc/opencode.db', '/home/oc/opencode.db-wal'] };

function harnessWatching(world, { harnesses, enabled = () => true, pending = false, titlesChanged = false, changed = [], refreshFails = [] }) {
  const { calls } = world;
  const context = {
    path,
    fs: world.fs,
    setTimeout: world.setTimeout,
    clearTimeout: world.clearTimeout,
    availableHarnesses: () => harnesses,
    harnessEnabled: enabled,
    getHarnessForFolder: (folder) => harnesses.find((h) => h.folderPrefix && folder.startsWith(h.folderPrefix)),
    hasPendingLaunches: () => pending,
    resolvePendingLaunches: (...args) => calls.push(['resolve', ...args.map((arg) => (Array.isArray(arg) ? [...arg] : arg))]),
    pendingLaunchTags: (h) => [`tag-of-${h.id}`],
    sessionCache: {
      changedFolders: (h) => {
        calls.push(['changedFolders', h.id]);
        if (changed instanceof Error) throw changed;
        return changed;
      },
    },
    refreshFolder: (folder) => {
      calls.push(['refresh', folder]);
      if (refreshFails.includes(folder)) throw new Error(`cannot read ${folder}`);
    },
    refreshHarnessTitles: (h) => {
      calls.push(['titles', h.id]);
      return titlesChanged;
    },
    notifyRendererProjectsChanged: (...args) => calls.push(['notify', ...args]),
    opencodeTools: { checkMoves: () => calls.push(['checkMoves']) },
    log: { info: (...args) => calls.push(['info', ...args]), error: (...args) => calls.push(['error', ...args]) },
  };
  return Object.assign(
    context,
    createHarnessWatchers(() => context),
  );
}

test("a CLI's transcript folders are watched recursively, and a new transcript refreshes its day's folder", () => {
  const codex = folderHarness('codex');
  const world = fakeWorld({ existing: ['/home/codex/sessions'] });
  const app = harnessWatching(world, { harnesses: [{ id: 'claude', folderPrefix: null }, codex], pending: true, titlesChanged: false });
  app.startHarnessWatchers();
  assert.deepEqual(
    world.watchers.map((w) => [w.target, w.options]),
    [['/home/codex/sessions', { recursive: true }]],
  );
  assert.deepEqual(world.calls.splice(0), [['info', '[harness-watch] watching codex at /home/codex/sessions']]);
  const [watcher] = world.watchers;
  for (const name of [null, 'notes.txt', '2025/01', '2025/01/02/x.json', path.join('2025', '01', '02', 'a.jsonl'), path.join('2025', '01', '03', 'b.jsonl')]) watcher.listener('change', name);
  assert.deepEqual(
    world.timers.map((timer) => [timer.ms, timer.cleared]),
    [
      [500, true],
      [500, false],
    ],
  );
  world.fire();
  assert.deepEqual(world.calls, [
    ['resolve', ['/home/codex/sessions/2025/01/02/one.jsonl', '/home/codex/sessions/2025/01/03/one.jsonl']],
    ['refresh', 'codex:2025/01/02'],
    ['refresh', 'codex:2025/01/03'],
    ['titles', 'codex'],
    ['notify', 'sessions'],
  ]);
});

test('a folder that cannot be refreshed is logged and the others still are; only a change of titles tells the windows when nothing else did', () => {
  const codex = folderHarness('codex', { titles: true });
  const world = fakeWorld({ existing: ['/home/codex/sessions'] });
  const app = harnessWatching(world, { harnesses: [codex], titlesChanged: true, refreshFails: ['codex:2025/01/02'] });
  app.startHarnessWatchers();
  assert.deepEqual(
    world.watchers.map((w) => [w.target, w.options]),
    [
      ['/home/codex/sessions', { recursive: true }],
      ['/home/codex', null],
    ],
  );
  assert.deepEqual(world.calls.splice(0), [
    ['info', '[harness-watch] watching codex at /home/codex/sessions'],
    ['info', '[harness-title-watch] watching codex at /home/codex/session_index.jsonl'],
  ]);
  const [transcripts, titles] = world.watchers;
  transcripts.listener('change', path.join('2025', '01', '02', 'a.jsonl'));
  world.fire();
  assert.deepEqual(world.calls.splice(0), [
    ['refresh', 'codex:2025/01/02'],
    ['error', '[harness-watch]', 'codex:2025/01/02', 'cannot read codex:2025/01/02'],
    ['titles', 'codex'],
    ['notify', 'sessions'],
  ]);
  titles.listener('change', 'other.jsonl');
  assert.deepEqual(world.timers, []);
  titles.listener('rename', 'session_index.jsonl');
  titles.listener('change', null);
  assert.deepEqual(
    world.timers.map((timer) => [timer.ms, timer.cleared]),
    [
      [300, true],
      [300, false],
    ],
  );
  world.fire();
  assert.deepEqual(world.calls.splice(0), [
    ['titles', 'codex'],
    ['notify', 'sessions'],
  ]);
  for (const watcher of world.watchers) watcher.errorHandlers[0](new Error('gone'));
  assert.deepEqual(world.calls, [
    ['error', '[harness-watch] codex:', 'gone'],
    ['error', '[harness-title-watch] codex:', 'gone'],
  ]);
});

test('a database CLI is watched through its file and its log, at most once a second, and the folders whose stamp moved are refreshed', () => {
  const world = fakeWorld({ existing: ['/home/oc'] });
  const app = harnessWatching(world, { harnesses: [databaseHarness], pending: true, changed: ['opencode:/a', 'opencode:/b'], refreshFails: ['opencode:/a'] });
  app.startHarnessWatchers();
  assert.deepEqual(
    world.watchers.map((w) => [w.target, w.options]),
    [['/home/oc', null]],
  );
  assert.deepEqual(world.calls.splice(0), [['info', '[harness-watch] watching opencode at /home/oc/opencode.db']]);
  const [watcher] = world.watchers;
  watcher.listener('change', 'other.db');
  assert.deepEqual(world.timers, []);
  watcher.listener('change', 'opencode.db-wal');
  watcher.listener('change', null);
  watcher.listener('change', 'opencode.db');
  assert.deepEqual(
    world.timers.map((timer) => timer.ms),
    [1000],
    'throttled, not debounced',
  );
  world.fire();
  assert.deepEqual(world.calls.splice(0), [['resolve', ['tag-of-opencode'], 'opencode'], ['changedFolders', 'opencode'], ['refresh', 'opencode:/a'], ['error', '[harness-watch]', 'opencode:/a', 'cannot read opencode:/a'], ['refresh', 'opencode:/b'], ['notify', 'sessions'], ['checkMoves']]);
  watcher.listener('change', 'opencode.db');
  assert.equal(world.timers.length, 1, 'a new pass once the last one ran');
});

test('a database that cannot be read is logged, and nothing is refreshed', () => {
  const world = fakeWorld({ existing: ['/home/oc'] });
  const app = harnessWatching(world, { harnesses: [{ ...databaseHarness, id: 'other-db' }], changed: new Error('database is locked') });
  app.startHarnessWatchers();
  world.calls.length = 0;
  world.watchers[0].listener('change', 'opencode.db');
  world.fire();
  assert.deepEqual(world.calls, [
    ['changedFolders', 'other-db'],
    ['error', '[harness-watch] other-db:', 'database is locked'],
  ]);
});

test('a CLI switched off, without its folder, or that cannot be watched gets no watcher; stopping closes them all and a pending pass', () => {
  const off = folderHarness('off');
  const missing = folderHarness('missing');
  const locked = folderHarness('locked');
  const codex = folderHarness('codex', { titles: true });
  const world = fakeWorld({
    existing: ['/home/off/sessions', '/home/locked/sessions', '/home/codex/sessions', '/home/oc'],
    failing: ['/home/locked/sessions', '/home/codex'],
  });
  const app = harnessWatching(world, { harnesses: [off, missing, locked, codex, databaseHarness, { ...databaseHarness, id: 'gone-db', watchPaths: () => ['/nowhere/x.db'] }], enabled: (id) => id !== 'off' });
  app.startHarnessWatchers();
  assert.deepEqual(
    world.watchers.map((w) => w.target),
    ['/home/codex/sessions', '/home/oc'],
  );
  assert.deepEqual(world.calls.splice(0), [
    ['error', '[harness-watch] failed to watch locked:', 'EACCES: /home/locked/sessions'],
    ['info', '[harness-watch] watching codex at /home/codex/sessions'],
    ['error', '[harness-title-watch] failed to watch codex:', 'EACCES: /home/codex'],
    ['info', '[harness-watch] watching opencode at /home/oc/opencode.db'],
  ]);
  world.watchers[1].listener('change', 'opencode.db');
  const [pass] = world.timers;
  app.stopHarnessWatchers();
  assert.deepEqual(
    world.watchers.map((w) => w.closed),
    [1, 1],
  );
  assert.equal(pass.cleared, true, "the database's pending pass is dropped");
  app.stopHarnessWatchers();
  assert.deepEqual(
    world.watchers.map((w) => w.closed),
    [1, 1],
    'closed once',
  );
});
