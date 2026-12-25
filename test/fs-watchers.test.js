// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.js follows with fs.watch besides Claude's projects folder: the
// files the viewer panels have open, and the sessions of every other CLI (a
// folder of transcripts, its index of titles, or its database). main.js's
// code, moved to app/file-watch.ts and app/harness-watchers.ts, run as written
// over a fake fs.watch and fake timers.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fileWatch = require(srcPaths.file('src/main/app/file-watch.ts'));
const { createHarnessWatchers } = require(srcPaths.file('src/main/app/harness-watchers.ts'));

/** fs.watch, and the timers, as the code sees them: every watcher and timer is kept for the test to fire. */
function fakeWorld({ existing = [], failing = [] } = {}) {
  const watchers = [];
  const timers = [];
  const calls = [];
  const fs = {
    existsSync: target => existing.includes(target),
    watch(target, ...rest) {
      if (failing.includes(target)) throw new Error(`EACCES: ${target}`);
      const listener = rest.at(-1);
      const watcher = {
        target, options: rest.length > 1 ? { ...rest[0] } : null, listener, closed: 0, errorHandlers: [],
        on(name, fn) { if (name === 'error') watcher.errorHandlers.push(fn); return watcher; },
        close() { watcher.closed++; },
      };
      watchers.push(watcher);
      return watcher;
    },
  };
  const setTimeout = (fn, ms) => { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer; };
  const clearTimeout = (timer) => { if (timer) timer.cleared = true; };
  /** Run the timers that are due and not cleared, once each. */
  const fire = () => {
    const due = timers.splice(0).filter(timer => !timer.cleared);
    for (const timer of due) timer.fn();
    return due.map(timer => timer.ms);
  };
  return { fs, setTimeout, clearTimeout, watchers, timers, calls, fire };
}

// --- The files the viewer panels follow ---

function fileWatching(world) {
  const handlers = {};
  const context = {
    path, fs: world.fs, setTimeout: world.setTimeout, clearTimeout: world.clearTimeout,
    emit: (...args) => world.calls.push(['emit', ...args]),
    log: { error: (...args) => world.calls.push(['log', ...args]) },
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
  };
  fileWatch.register(context.ipcMain, () => context);
  return handlers;
}

test('a file is watched once for every editor that has it open, and let go when the last one closes it', () => {
  const world = fakeWorld();
  const handlers = fileWatching(world);
  const file = path.resolve('notes', 'a.md');
  assert.deepEqual({ ...handlers['watch-file'](null, 'notes/a.md') }, { ok: true });
  assert.deepEqual({ ...handlers['watch-file'](null, file) }, { ok: true });
  assert.equal(world.watchers.length, 1, 'one watcher, by the resolved path');
  assert.equal(world.watchers[0].target, file);
  assert.equal(world.watchers[0].options, null);
  assert.deepEqual({ ...handlers['unwatch-file'](null, file) }, { ok: true });
  assert.equal(world.watchers[0].closed, 0, 'still open in another editor');
  assert.deepEqual({ ...handlers['unwatch-file'](null, 'notes/a.md') }, { ok: true });
  assert.equal(world.watchers[0].closed, 1);
  assert.deepEqual({ ...handlers['unwatch-file'](null, file) }, { ok: true }, 'a file nobody watches');
  assert.equal(world.watchers[0].closed, 1);
  handlers['watch-file'](null, file);
  assert.equal(world.watchers.length, 2, 'watched again from the start');
});

test('a file watched by one editor alone is let go when that editor closes it', () => {
  const world = fakeWorld();
  const handlers = fileWatching(world);
  const file = path.resolve('only.md');
  handlers['watch-file'](null, file);
  assert.deepEqual({ ...handlers['unwatch-file'](null, file) }, { ok: true });
  assert.equal(world.watchers[0].closed, 1);
});

test('changes to a watched file reach the windows once they settle', () => {
  const world = fakeWorld();
  const handlers = fileWatching(world);
  const file = path.resolve('b.txt');
  handlers['watch-file'](null, file);
  const [watcher] = world.watchers;
  watcher.listener('change');
  watcher.listener('change');
  assert.deepEqual(world.timers.map(timer => [timer.ms, timer.cleared]), [[300, true], [300, false]]);
  assert.deepEqual(world.fire(), [300]);
  assert.deepEqual(world.calls, [['emit', 'file-changed', file]]);
  watcher.listener('something else');
  assert.deepEqual(world.timers, [], 'an event that is neither a change nor a rename says nothing');
});

test('a file replaced by a rename is watched again once the new one is there, and the windows are told', () => {
  const file = path.resolve('c.txt');
  const world = fakeWorld({ existing: [file] });
  const handlers = fileWatching(world);
  handlers['watch-file'](null, file);
  const [old] = world.watchers;
  old.listener('rename');
  old.listener('change');
  assert.deepEqual(world.fire(), [300]);
  assert.equal(old.closed, 1, 'the watch on the file that went');
  assert.equal(world.watchers.length, 2);
  assert.equal(world.watchers[1].target, file);
  assert.deepEqual(world.calls, [['emit', 'file-changed', file]]);
  old.listener('change');
  assert.deepEqual(world.timers, [], 'the old watch is not heard any more');
  world.watchers[1].listener('change');
  assert.deepEqual(world.fire(), [300]);
  assert.equal(world.calls.length, 2, 'the new watch is followed as the first was');
  assert.deepEqual({ ...handlers['watch-file'](null, file) }, { ok: true });
  handlers['unwatch-file'](null, file);
  assert.equal(world.watchers[1].closed, 0, 'two editors have it open: one closing leaves it watched');
  handlers['unwatch-file'](null, file);
  assert.equal(world.watchers[1].closed, 1);
});

test('a file that is gone after a rename is not reported, and is looked for again a few times, then now and then, until it is back', () => {
  const file = path.resolve('gone.txt');
  const existing = [];
  const world = fakeWorld({ existing });
  const handlers = fileWatching(world);
  handlers['watch-file'](null, file);
  world.watchers[0].listener('rename');
  assert.deepEqual(world.fire(), [300]);
  assert.equal(world.watchers[0].closed, 1);
  assert.deepEqual(world.calls, []);
  // git stash and pop, a branch switched and back: the file is gone for longer than the writes take to settle.
  for (const ms of [500, 1000, 2000, 4000, 5000, 5000, 5000]) assert.deepEqual(world.fire(), [ms]);
  assert.deepEqual(world.calls, []);
  assert.equal(world.watchers.length, 1, 'nothing is watched while the file is gone');
  existing.push(file);
  assert.deepEqual(world.fire(), [5000]);
  assert.equal(world.watchers.length, 2);
  assert.equal(world.watchers[1].target, file);
  assert.deepEqual(world.calls, [['emit', 'file-changed', file]]);
  assert.deepEqual(world.fire(), [], 'it is back: nobody looks for it any more');
  world.watchers[1].listener('change');
  assert.deepEqual(world.fire(), [300]);
  assert.equal(world.calls.length, 2, 'the new watch is followed as the first was');
});

test('the editors of a file that is gone are counted, and the lookout ends when the last one lets it go', () => {
  const file = path.resolve('away.txt');
  const existing = [];
  const world = fakeWorld({ existing });
  const handlers = fileWatching(world);
  handlers['watch-file'](null, file);
  world.watchers[0].listener('rename');
  world.fire();
  assert.deepEqual({ ...handlers['watch-file'](null, file) }, { ok: true }, 'another editor opens it while it is gone');
  assert.equal(world.watchers.length, 1);
  handlers['unwatch-file'](null, file);
  assert.deepEqual(world.fire(), [500], 'one editor is left: the lookout goes on');
  existing.push(file);
  handlers['watch-file'](null, file);
  assert.deepEqual(world.fire(), [1000]);
  assert.equal(world.watchers.length, 2, 'it is back and watched');
  handlers['unwatch-file'](null, file);
  assert.equal(world.watchers[1].closed, 0, 'two editors have it open: one closing leaves it watched');
  handlers['unwatch-file'](null, file);
  assert.equal(world.watchers[1].closed, 1);
  assert.deepEqual(world.calls, [['emit', 'file-changed', file]]);
});

test('the last editor of a file that is gone lets it go: nothing looks for it any more, and a new editor starts from the beginning', () => {
  const file = path.resolve('never-back.txt');
  const existing = [];
  const world = fakeWorld({ existing });
  const handlers = fileWatching(world);
  handlers['watch-file'](null, file);
  world.watchers[0].listener('rename');
  world.fire();
  world.fire();
  handlers['unwatch-file'](null, file);
  assert.deepEqual(world.fire(), [], 'the look that was waiting is gone');
  existing.push(file);
  assert.deepEqual({ ...handlers['watch-file'](null, file) }, { ok: true });
  assert.equal(world.watchers.length, 2, 'a file that nobody had open is watched from the start');
  world.watchers[1].listener('rename');
  assert.deepEqual(world.fire(), [300]);
  assert.equal(world.watchers.length, 3, 'followed as any other file');
});

test('a file that is back but cannot be watched is logged, and the windows are still told, and nobody looks for it again', () => {
  const file = path.resolve('locked-back.txt');
  const existing = [];
  const failing = [];
  const world = fakeWorld({ existing, failing });
  const handlers = fileWatching(world);
  handlers['watch-file'](null, file);
  world.watchers[0].listener('rename');
  world.fire();
  existing.push(file);
  failing.push(file);
  world.fire();
  assert.deepEqual(world.calls, [['log', 'Watching a replaced file failed', file, `EACCES: ${file}`], ['emit', 'file-changed', file]]);
  assert.deepEqual(world.fire(), []);
});

test('a file that cannot be watched again after a rename is logged, and the windows are still told', () => {
  const file = path.resolve('d.txt');
  const failing = [];
  const world = fakeWorld({ existing: [file], failing });
  const handlers = fileWatching(world);
  handlers['watch-file'](null, file);
  failing.push(file);
  world.watchers[0].listener('rename');
  world.fire();
  assert.deepEqual(world.calls, [['log', 'Watching a replaced file failed', file, `EACCES: ${file}`], ['emit', 'file-changed', file]]);
  assert.deepEqual({ ...handlers['watch-file'](null, file) }, { ok: false, error: `EACCES: ${file}` });
  handlers['unwatch-file'](null, file);
  assert.deepEqual({ ...handlers['watch-file'](null, file) }, { ok: false, error: `EACCES: ${file}` }, 'the failed open was not counted: nothing stays watched');
});

test('a watch that fails is logged and let go, and an old watch that fails after a rename only logged', () => {
  const file = path.resolve('e.txt');
  const world = fakeWorld({ existing: [file] });
  const handlers = fileWatching(world);
  handlers['watch-file'](null, file);
  const [first] = world.watchers;
  first.errorHandlers[0](new Error('ENOSPC'));
  assert.equal(first.closed, 1);
  assert.deepEqual(world.calls, [['log', 'Watching a file failed', file, 'ENOSPC']]);
  first.listener('change');
  assert.deepEqual(world.timers, [], 'a watch that failed is not heard');
  handlers['watch-file'](null, file);
  const [, second] = world.watchers;
  second.listener('rename');
  world.fire();
  const [, , third] = world.watchers;
  second.errorHandlers[0](new Error('late'));
  assert.equal(third.closed, 0, 'the new watch stays');
  assert.deepEqual(world.calls.at(-1), ['log', 'Watching a file failed', file, 'late']);
});

test('a change still waiting is dropped when the last editor lets the file go', () => {
  const file = path.resolve('f.txt');
  const world = fakeWorld();
  const handlers = fileWatching(world);
  handlers['watch-file'](null, file);
  world.watchers[0].listener('change');
  handlers['unwatch-file'](null, file);
  assert.deepEqual(world.fire(), []);
  assert.deepEqual(world.calls, []);
});

test('a file that cannot be watched says why, and is not counted', () => {
  const file = path.resolve('locked.txt');
  const world = fakeWorld({ failing: [file] });
  const handlers = fileWatching(world);
  assert.deepEqual({ ...handlers['watch-file'](null, file) }, { ok: false, error: `EACCES: ${file}` });
  assert.deepEqual({ ...handlers['unwatch-file'](null, file) }, { ok: true });
  assert.deepEqual(world.watchers, []);
});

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
    path, fs, setTimeout: quick, clearTimeout, emit: (...args) => emitted.push(args), log: { error: () => {} },
  };
  fileWatch.register({ handle: (name, fn) => { handlers[name] = fn; } }, () => context);
  const until = async (done) => {
    for (let waited = 0; !done() && waited < 5000; waited += 10) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(done(), 'it happened in time');
  };
  try {
    const watched = { ...handlers['watch-file'](null, file) };
    // The watches of the system are shared by all the programs of the computer: with none left there is nothing to try.
    if (/EMFILE|ENOSPC/.test(watched.error ?? '')) { t.skip(watched.error); return; }
    assert.deepEqual(watched, { ok: true });
    fs.renameSync(file, away);
    await new Promise(resolve => setTimeout(resolve, 400));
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
    id, folderPrefix: `${id}:`, sessionsRoot: () => `/home/${id}/sessions`,
    folderPath: folder => `/home/${id}/sessions/${folder}`,
    listTranscripts: dir => [`${dir}/one.jsonl`],
    ...(titles && { titleIndexPath: () => `/home/${id}/session_index.jsonl`, readSessionTitles: () => new Map() }),
  };
}

/** A CLI that keeps its sessions in one database (OpenCode). */
const databaseHarness = { id: 'opencode', folderPrefix: 'opencode:', watchPaths: () => ['/home/oc/opencode.db', '/home/oc/opencode.db-wal'] };

function harnessWatching(world, { harnesses, enabled = () => true, pending = false, titlesChanged = false, changed = [], refreshFails = [] }) {
  const { calls } = world;
  const context = {
    path, fs: world.fs, setTimeout: world.setTimeout, clearTimeout: world.clearTimeout,
    availableHarnesses: () => harnesses,
    harnessEnabled: enabled,
    getHarnessForFolder: folder => harnesses.find(h => h.folderPrefix && folder.startsWith(h.folderPrefix)),
    hasPendingLaunches: () => pending,
    resolvePendingLaunches: (...args) => calls.push(['resolve', ...args.map(arg => (Array.isArray(arg) ? [...arg] : arg))]),
    pendingLaunchTags: h => [`tag-of-${h.id}`],
    sessionCache: { changedFolders: h => { calls.push(['changedFolders', h.id]); if (changed instanceof Error) throw changed; return changed; } },
    refreshFolder: folder => { calls.push(['refresh', folder]); if (refreshFails.includes(folder)) throw new Error(`cannot read ${folder}`); },
    refreshHarnessTitles: h => { calls.push(['titles', h.id]); return titlesChanged; },
    notifyRendererProjectsChanged: (...args) => calls.push(['notify', ...args]),
    opencodeTools: { checkMoves: () => calls.push(['checkMoves']) },
    log: { info: (...args) => calls.push(['info', ...args]), error: (...args) => calls.push(['error', ...args]) },
  };
  return Object.assign(context, createHarnessWatchers(() => context));
}

test("a CLI's transcript folders are watched recursively, and a new transcript refreshes its day's folder", () => {
  const codex = folderHarness('codex');
  const world = fakeWorld({ existing: ['/home/codex/sessions'] });
  const app = harnessWatching(world, { harnesses: [{ id: 'claude', folderPrefix: null }, codex], pending: true, titlesChanged: false });
  app.startHarnessWatchers();
  assert.deepEqual(world.watchers.map(w => [w.target, w.options]), [['/home/codex/sessions', { recursive: true }]]);
  assert.deepEqual(world.calls.splice(0), [['info', '[harness-watch] watching codex at /home/codex/sessions']]);
  const [watcher] = world.watchers;
  for (const name of [null, 'notes.txt', '2025/01', '2025/01/02/x.json', path.join('2025', '01', '02', 'a.jsonl'), path.join('2025', '01', '03', 'b.jsonl')]) watcher.listener('change', name);
  assert.deepEqual(world.timers.map(timer => [timer.ms, timer.cleared]), [[500, true], [500, false]]);
  world.fire();
  assert.deepEqual(world.calls, [
    ['resolve', ['/home/codex/sessions/2025/01/02/one.jsonl', '/home/codex/sessions/2025/01/03/one.jsonl']],
    ['refresh', 'codex:2025/01/02'], ['refresh', 'codex:2025/01/03'],
    ['titles', 'codex'], ['notify', 'sessions'],
  ]);
});

test("a folder that cannot be refreshed is logged and the others still are; only a change of titles tells the windows when nothing else did", () => {
  const codex = folderHarness('codex', { titles: true });
  const world = fakeWorld({ existing: ['/home/codex/sessions'] });
  const app = harnessWatching(world, { harnesses: [codex], titlesChanged: true, refreshFails: ['codex:2025/01/02'] });
  app.startHarnessWatchers();
  assert.deepEqual(world.watchers.map(w => [w.target, w.options]), [['/home/codex/sessions', { recursive: true }], ['/home/codex', null]]);
  assert.deepEqual(world.calls.splice(0), [
    ['info', '[harness-watch] watching codex at /home/codex/sessions'],
    ['info', '[harness-title-watch] watching codex at /home/codex/session_index.jsonl'],
  ]);
  const [transcripts, titles] = world.watchers;
  transcripts.listener('change', path.join('2025', '01', '02', 'a.jsonl'));
  world.fire();
  assert.deepEqual(world.calls.splice(0), [
    ['refresh', 'codex:2025/01/02'], ['error', '[harness-watch]', 'codex:2025/01/02', 'cannot read codex:2025/01/02'],
    ['titles', 'codex'], ['notify', 'sessions'],
  ]);
  titles.listener('change', 'other.jsonl');
  assert.deepEqual(world.timers, []);
  titles.listener('rename', 'session_index.jsonl');
  titles.listener('change', null);
  assert.deepEqual(world.timers.map(timer => [timer.ms, timer.cleared]), [[300, true], [300, false]]);
  world.fire();
  assert.deepEqual(world.calls.splice(0), [['titles', 'codex'], ['notify', 'sessions']]);
  for (const watcher of world.watchers) watcher.errorHandlers[0](new Error('gone'));
  assert.deepEqual(world.calls, [['error', '[harness-watch] codex:', 'gone'], ['error', '[harness-title-watch] codex:', 'gone']]);
});

test("a database CLI is watched through its file and its log, at most once a second, and the folders whose stamp moved are refreshed", () => {
  const world = fakeWorld({ existing: ['/home/oc'] });
  const app = harnessWatching(world, { harnesses: [databaseHarness], pending: true, changed: ['opencode:/a', 'opencode:/b'], refreshFails: ['opencode:/a'] });
  app.startHarnessWatchers();
  assert.deepEqual(world.watchers.map(w => [w.target, w.options]), [['/home/oc', null]]);
  assert.deepEqual(world.calls.splice(0), [['info', '[harness-watch] watching opencode at /home/oc/opencode.db']]);
  const [watcher] = world.watchers;
  watcher.listener('change', 'other.db');
  assert.deepEqual(world.timers, []);
  watcher.listener('change', 'opencode.db-wal');
  watcher.listener('change', null);
  watcher.listener('change', 'opencode.db');
  assert.deepEqual(world.timers.map(timer => timer.ms), [1000], 'throttled, not debounced');
  world.fire();
  assert.deepEqual(world.calls.splice(0), [
    ['resolve', ['tag-of-opencode'], 'opencode'], ['changedFolders', 'opencode'],
    ['refresh', 'opencode:/a'], ['error', '[harness-watch]', 'opencode:/a', 'cannot read opencode:/a'], ['refresh', 'opencode:/b'],
    ['notify', 'sessions'], ['checkMoves'],
  ]);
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
  assert.deepEqual(world.calls, [['changedFolders', 'other-db'], ['error', '[harness-watch] other-db:', 'database is locked']]);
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
  const app = harnessWatching(world, { harnesses: [off, missing, locked, codex, databaseHarness, { ...databaseHarness, id: 'gone-db', watchPaths: () => ['/nowhere/x.db'] }], enabled: id => id !== 'off' });
  app.startHarnessWatchers();
  assert.deepEqual(world.watchers.map(w => w.target), ['/home/codex/sessions', '/home/oc']);
  assert.deepEqual(world.calls.splice(0), [
    ['error', '[harness-watch] failed to watch locked:', 'EACCES: /home/locked/sessions'],
    ['info', '[harness-watch] watching codex at /home/codex/sessions'],
    ['error', '[harness-title-watch] failed to watch codex:', 'EACCES: /home/codex'],
    ['info', '[harness-watch] watching opencode at /home/oc/opencode.db'],
  ]);
  world.watchers[1].listener('change', 'opencode.db');
  const [pass] = world.timers;
  app.stopHarnessWatchers();
  assert.deepEqual(world.watchers.map(w => w.closed), [1, 1]);
  assert.equal(pass.cleared, true, "the database's pending pass is dropped");
  app.stopHarnessWatchers();
  assert.deepEqual(world.watchers.map(w => w.closed), [1, 1], 'closed once');
});
