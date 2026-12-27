// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.js follows with fs.watch besides Claude's projects folder: the
// files the viewer panels have open, and the sessions of every other CLI (a
// folder of transcripts, its index of titles, or its database). main.js's
// code, moved to app/file-watch.ts and app/harness-watchers.ts, run as written
// over a fake fs.watch and fake timers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fileWatch, fakeWorld } = require('./helpers/fs-watchers-world');

// --- The files the viewer panels follow ---

function fileWatching(world) {
  const handlers = {};
  const context = {
    path,
    fs: world.fs,
    setTimeout: world.setTimeout,
    clearTimeout: world.clearTimeout,
    emit: (...args) => world.calls.push(['emit', ...args]),
    log: { error: (...args) => world.calls.push(['log', ...args]) },
    ipcMain: {
      handle: (name, fn) => {
        handlers[name] = fn;
      },
    },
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
  assert.deepEqual(
    world.timers.map((timer) => [timer.ms, timer.cleared]),
    [
      [300, true],
      [300, false],
    ],
  );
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
  assert.deepEqual(world.calls, [
    ['log', 'Watching a replaced file failed', file, `EACCES: ${file}`],
    ['emit', 'file-changed', file],
  ]);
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
  assert.deepEqual(world.calls, [
    ['log', 'Watching a replaced file failed', file, `EACCES: ${file}`],
    ['emit', 'file-changed', file],
  ]);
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
