// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/harness-watchers.ts over a fake file system: every kind of CLI, every event, every failure.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createHarnessWatchers } = require(srcPaths.file('src/main/app/harness-watchers.ts'));

function setup(harnesses, over = {}) {
  const log = { info: [], error: [] };
  const watched = [];
  const timers = [];
  const calls = { resolve: [], refresh: [], notify: [], checkMoves: 0, titles: [] };
  const fs = {
    existsSync: (target) => (over.exists ? over.exists(target) : true),
    watch(target, ...rest) {
      if (over.watchThrows) throw new Error('watch failed');
      const listener = rest.at(-1);
      const watcher = {
        target,
        options: rest.length > 1 ? rest[0] : null,
        listener,
        closed: 0,
        errorHandlers: [],
        on(event, fn) {
          this.errorHandlers.push(fn);
        },
        close() {
          this.closed++;
          if (over.closeThrows) throw new Error('close failed');
        },
      };
      watched.push(watcher);
      return watcher;
    },
  };
  const watchers = createHarnessWatchers(() => ({
    fs,
    path,
    availableHarnesses: () => harnesses,
    harnessEnabled: (id) => !(over.disabled || []).includes(id),
    getHarnessForFolder: (folder) => over.harnessForFolder || harnesses.find((h) => h.folderPrefix && folder.startsWith(h.folderPrefix)),
    hasPendingLaunches: () => {
      if (over.pendingThrows) {
        throw new Error('pending broke');
      }
      return !!over.pending;
    },
    resolvePendingLaunches: (...args) => calls.resolve.push(args),
    pendingLaunchTags: () => ['tag'],
    sessionCache: {
      changedFolders: () => {
        if (over.changedThrows) throw new Error('stamp failed');
        return over.changed || [];
      },
    },
    refreshFolder: (folder) => {
      calls.refresh.push(folder);
      if (over.refreshThrows) throw new Error('refresh failed');
    },
    refreshHarnessTitles: () => {
      calls.titles.push(1);
      if (over.titlesThrow) {
        throw new Error('titles broke');
      }
      return !!over.titlesChanged;
    },
    notifyRendererProjectsChanged: (scope) => calls.notify.push(scope),
    opencodeTools: {
      checkMoves: () => {
        calls.checkMoves++;
      },
    },
    log: { info: (...a) => log.info.push(a.join(' ')), error: (...a) => log.error.push(a.join(' ')) },
    setTimeout: (fn, ms) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => {
      timer.cleared = true;
    },
  }));
  return { watchers, watched, timers, calls, log };
}

const codex = (extra = {}) => ({
  id: 'codex',
  folderPrefix: 'codex:',
  sessionsRoot: () => '/codex/sessions',
  folderPath: (rest) => `/codex/sessions/${rest}`,
  listTranscripts: (dir) => [`${dir}/a.jsonl`],
  ...extra,
});
const opencode = (extra = {}) => ({
  id: 'opencode',
  folderPrefix: 'oc:',
  sessionsRoot: () => '/oc',
  folderPath: (rest) => rest,
  listTranscripts: () => [],
  watchPaths: () => ['/oc/data/db.sqlite', '/oc/data/db.sqlite-wal'],
  ...extra,
});

test('a CLI with no folder prefix, or a disabled one, or one with no sessions folder, is not watched', () => {
  const claude = { id: 'claude', folderPrefix: null };
  const s = setup([claude, codex(), codex({ id: 'other' })], { disabled: ['codex'], exists: (target) => target !== '/codex/sessions' });
  s.watchers.startHarnessWatchers();
  assert.deepEqual(s.watched, []);
});

test('a codex tree is watched recursively, and a burst of transcript events makes one pass', () => {
  const s = setup([codex()], { pending: true });
  s.watchers.startHarnessWatchers();
  const [tree] = s.watched;
  assert.deepEqual([tree.target, tree.options], ['/codex/sessions', { recursive: true }]);
  assert.match(s.log.info[0], /watching codex at \/codex\/sessions/);
  tree.listener('rename', null);
  tree.listener('rename', '2026/09');
  tree.listener('change', '2026/09/09/notes.txt');
  assert.deepEqual(s.timers, [], 'nothing that is a transcript yet');
  tree.listener('change', '2026/09/09/a.jsonl');
  tree.listener('change', '2026/09/10/b.jsonl');
  assert.equal(s.timers.length, 2);
  assert.equal(s.timers[0].cleared, true, 'the first pass was cancelled by the second event');
  assert.equal(s.timers[1].ms, 500);
  s.timers[1].fn();
  assert.deepEqual(s.calls.refresh.sort(), ['codex:2026/09/09', 'codex:2026/09/10']);
  assert.deepEqual(s.calls.notify, ['sessions']);
  assert.deepEqual(s.calls.resolve, [[['/codex/sessions/2026/09/09/a.jsonl', '/codex/sessions/2026/09/10/a.jsonl']]], 'the transcripts are claimed before they are indexed');
});

test('a pass with nothing pending and no change tells nobody', () => {
  const s = setup([codex()]);
  s.watchers.startHarnessWatchers();
  const [tree] = s.watched;
  tree.listener('change', '2026/09/09/a.jsonl');
  s.timers[0].fn();
  assert.deepEqual(s.calls.resolve, []);
  assert.deepEqual(s.calls.refresh, ['codex:2026/09/09']);
  assert.deepEqual(s.calls.notify, ['sessions'], 'a folder was refreshed');
  s.timers[0].fn();
  assert.deepEqual(s.calls.notify, ['sessions'], 'an empty pass: no folder and no new title');
});

test('a title change alone makes the renderer reload, and failures of a pass are logged', () => {
  const s = setup([codex()], { titlesChanged: true, refreshThrows: true, pending: true });
  s.watchers.startHarnessWatchers();
  s.watched[0].listener('change', '2026/09/09/a.jsonl');
  s.timers[0].fn();
  assert.deepEqual(s.log.error, ['[harness-watch] codex:2026/09/09 refresh failed']);
  assert.deepEqual(s.calls.notify, ['sessions']);

  const title = setup([codex()], { titlesChanged: true });
  title.watchers.startHarnessWatchers();
  title.watched[0].listener('change', '2026/09/09/a.jsonl');
  title.timers[0].fn();
  assert.deepEqual(title.calls.notify, ['sessions']);
});

test('a folder of a CLI that has no prefix is looked up whole', () => {
  const plain = { id: 'plain', folderPrefix: null, folderPath: (folder) => `/plain/${folder}` };
  const s = setup([codex({ listTranscripts: (dir) => [dir] })], { pending: true, harnessForFolder: plain });
  s.watchers.startHarnessWatchers();
  s.watched[0].listener('change', '2026/09/09/a.jsonl');
  s.timers[0].fn();
  assert.deepEqual(s.calls.resolve, [[['/plain/codex:2026/09/09']]]);
});

test('a transcript folder that cannot be listed is left out of the claim', () => {
  const s = setup(
    [
      codex({
        listTranscripts: () => {
          throw new Error('gone');
        },
      }),
    ],
    { pending: true },
  );
  s.watchers.startHarnessWatchers();
  s.watched[0].listener('change', '2026/09/09/a.jsonl');
  s.timers[0].fn();
  assert.deepEqual(s.calls.resolve, [[[]]]);
});

test('the title index is watched in its folder, and only its own file counts', () => {
  const s = setup([codex({ titleIndexPath: () => '/codex/titles.jsonl', readSessionTitles: () => ({}) })], { titlesChanged: true });
  s.watchers.startHarnessWatchers();
  const title = s.watched[1];
  assert.equal(title.target, '/codex');
  assert.match(s.log.info[1], /\[harness-title-watch] watching codex at \/codex\/titles\.jsonl/);
  title.listener('change', 'other.json');
  assert.deepEqual(s.timers, []);
  title.listener('change', 'titles.jsonl');
  title.listener('rename', null);
  assert.equal(s.timers.length, 2);
  assert.equal(s.timers[0].cleared, true);
  assert.equal(s.timers[1].ms, 300);
  s.timers[1].fn();
  assert.deepEqual(s.calls.notify, ['sessions']);
  const quiet = setup([codex({ titleIndexPath: () => '/codex/titles.jsonl', readSessionTitles: () => ({}) })]);
  quiet.watchers.startHarnessWatchers();
  quiet.watched[1].listener('change', 'titles.jsonl');
  quiet.timers[0].fn();
  assert.deepEqual(quiet.calls.notify, []);
});

test('watch errors are logged, and a watcher that cannot start does not stop the others', () => {
  const s = setup([codex({ titleIndexPath: () => '/codex/titles.jsonl', readSessionTitles: () => ({}) })]);
  s.watchers.startHarnessWatchers();
  s.watched[0].errorHandlers[0](new Error('EMFILE'));
  s.watched[1].errorHandlers[0](new Error('ENOSPC'));
  assert.deepEqual(s.log.error, ['[harness-watch] codex: EMFILE', '[harness-title-watch] codex: ENOSPC']);

  const broken = setup([codex({ titleIndexPath: () => '/codex/titles.jsonl', readSessionTitles: () => ({}) }), opencode()], { watchThrows: true });
  broken.watchers.startHarnessWatchers();
  assert.deepEqual(broken.log.error, ['[harness-watch] failed to watch codex: watch failed', '[harness-title-watch] failed to watch codex: watch failed', '[harness-watch] failed to watch opencode: watch failed']);
});

test('an OpenCode database is watched through its folder, and a pass checks the folders that moved', () => {
  const s = setup([opencode()], { changed: ['oc:/a', 'oc:/b'], pending: true });
  s.watchers.startHarnessWatchers();
  const [db] = s.watched;
  assert.deepEqual([db.target, db.options], ['/oc/data', null]);
  assert.match(s.log.info[0], /watching opencode at \/oc\/data\/db\.sqlite/);
  db.listener('change', 'unrelated.txt');
  assert.deepEqual(s.timers, []);
  db.listener('change', 'db.sqlite-wal');
  db.listener('change', null);
  assert.equal(s.timers.length, 1, 'a pass is already waiting: throttled, not debounced');
  assert.equal(s.timers[0].ms, 1000);
  s.timers[0].fn();
  assert.deepEqual(s.calls.resolve, [[['tag'], 'opencode']]);
  assert.deepEqual(s.calls.refresh, ['oc:/a', 'oc:/b']);
  assert.deepEqual(s.calls.notify, ['sessions']);
  assert.equal(s.calls.checkMoves, 1);
  db.listener('change', 'db.sqlite');
  assert.equal(s.timers.length, 2, 'after a pass the next event starts another');
});

test('a database pass logs a stamp that cannot be read and a folder that cannot be refreshed', () => {
  const stamp = setup([opencode()], { changedThrows: true });
  stamp.watchers.startHarnessWatchers();
  stamp.watched[0].listener('change', 'db.sqlite');
  stamp.timers[0].fn();
  assert.deepEqual(stamp.log.error, ['[harness-watch] opencode: stamp failed']);
  assert.deepEqual(stamp.calls.notify, []);

  const folder = setup([opencode()], { changed: ['oc:/a'], refreshThrows: true });
  folder.watchers.startHarnessWatchers();
  folder.watched[0].listener('change', 'db.sqlite');
  folder.timers[0].fn();
  assert.deepEqual(folder.log.error, ['[harness-watch] oc:/a refresh failed']);

  const other = setup([opencode({ id: 'other-db', folderPrefix: 'x:' })], { changed: [] });
  other.watchers.startHarnessWatchers();
  other.watched[0].listener('change', 'db.sqlite');
  other.timers[0].fn();
  assert.equal(other.calls.checkMoves, 0, 'only OpenCode has tools to move');
  assert.deepEqual(other.calls.notify, []);
});

test('a database in a folder that is not there is not watched', () => {
  const s = setup([opencode()], { exists: () => false });
  s.watchers.startHarnessWatchers();
  assert.deepEqual(s.watched, []);
});

test('stopping closes every watcher, a pending database pass first, and ignores a close that fails', () => {
  const s = setup([opencode(), codex()]);
  s.watchers.startHarnessWatchers();
  s.watched[0].listener('change', 'db.sqlite');
  s.watchers.stopHarnessWatchers();
  assert.equal(s.timers[0].cleared, true);
  assert.deepEqual(
    s.watched.map((w) => w.closed),
    [1, 1],
  );
  s.watchers.stopHarnessWatchers();
  assert.deepEqual(
    s.watched.map((w) => w.closed),
    [1, 1],
    'the list is empty after a stop',
  );

  const idle = setup([opencode()]);
  idle.watchers.startHarnessWatchers();
  idle.watchers.stopHarnessWatchers();
  assert.deepEqual(idle.timers, [], 'no pass was waiting, nothing to cancel');

  const failing = setup([codex()], { closeThrows: true });
  failing.watchers.startHarnessWatchers();
  failing.watchers.stopHarnessWatchers();
  assert.equal(failing.watched[0].closed, 1);
});

test('a pass that throws, in a timer, is logged and does not escape', () => {
  const tree = setup([codex()], { pendingThrows: true });
  tree.watchers.startHarnessWatchers();
  tree.watched[0].listener('change', '2026/09/09/a.jsonl');
  tree.timers[0].fn();
  assert.deepEqual(tree.log.error, ['[harness-watch] the pass over codex failed Error: pending broke']);
  const database = setup([opencode()], { pendingThrows: true });
  database.watchers.startHarnessWatchers();
  database.watched[0].listener('change', 'db.sqlite');
  database.timers[0].fn();
  assert.deepEqual(database.log.error, ['[harness-watch] the pass over opencode failed Error: pending broke']);
  const titles = setup([codex({ titleIndexPath: () => '/codex/titles.jsonl', readSessionTitles: () => ({}) })], { titlesThrow: true });
  titles.watchers.startHarnessWatchers();
  titles.watched[1].listener('change', 'titles.jsonl');
  titles.timers[0].fn();
  assert.deepEqual(titles.log.error, ['[harness-watch] the titles of codex failed Error: titles broke']);
});
