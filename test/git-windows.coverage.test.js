// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/git-changes-window.test.js leaves out of src/main/app/git-windows.ts: the Compare window and the window of one file.
const srcPaths = require('../testing/paths');
const { test, mock, after } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createGitWindows } = require(srcPaths.file('src/main/app/git-windows.ts'));

// A window that stays open keeps a repository watched with an interval: none of them may keep the test process alive.
mock.timers.enable({ apis: ['setInterval'] });
after(() => mock.timers.reset());

function setup(over = {}) {
  const created = [];
  const handlers = new Map();
  const sinks = [];
  const forward = [];
  const watched = [];
  const deps = {
    createPageWindow: (kind, spec, options) => {
      const win = new EventEmitter();
      Object.assign(win, {
        kind,
        spec,
        options,
        sent: [],
        destroyed: false,
        focused: 0,
        loaded: null,
        isDestroyed() {
          return win.destroyed;
        },
        focus() {
          win.focused += 1;
        },
        loadFile(file, opts) {
          win.loaded = [file, opts.query];
        },
        webContents: { send: (...args) => win.sent.push(args) },
      });
      created.push(win);
      return win;
    },
    appPaths: { page: (name) => `/out/${name}` },
    watchRepo: (dir) => {
      watched.push(dir);
      if (over.watchThrows) throw new Error('no watch');
      return over.watchRejects ? Promise.reject(new Error('no watch')) : undefined;
    },
  };
  if (!over.noForward) deps.bringForward = (win) => forward.push(win);
  if (over.noWatch) delete deps.watchRepo;
  const made = createGitWindows({ handle: (channel, fn) => handlers.set(channel, fn) }, () => deps, over.noSink ? undefined : (sink) => sinks.push(sink));
  return { ...made, created, handlers, sink: sinks[0], forward, watched };
}

const HASHES = ['abcd1234', '#uncommitted'];

test('a Compare window opens for two to four commits, with their labels and subjects trimmed', () => {
  const s = setup();
  assert.equal(s.openGitCompareWindow('p1', '/repo', HASHES, ['A'.repeat(80), null], ['subject']), true);
  assert.equal(s.openGitCompareWindow('p1', '/repo', ['abcd', 'ef01', '0123', 'fedc'], undefined, 'not a list'), true);
  const query = JSON.parse(s.created[0].loaded[1].compare);
  assert.deepEqual(query, { repo: '/repo', hashes: HASHES, labels: ['A'.repeat(60), ''], subjects: ['subject', ''] });
  assert.deepEqual(JSON.parse(s.created[1].loaded[1].compare).labels, ['', '', '', '']);
  assert.deepEqual(
    s.created.map((w) => w.options.offset),
    [0, 24],
  );
  assert.equal(s.created[0].loaded[1].tab, 'git');
  assert.equal(s.handlers.get('open-git-compare-window')(null, 'p1', '/repo', HASHES), true);
  s.created[0].emit('closed');
  assert.equal(s.compareWindows.has(s.created[0]), false);
});

test('a Compare window needs a project, a repository and two to four valid hashes', () => {
  const s = setup();
  const cases = [
    [null, '/r', HASHES],
    ['', '/r', HASHES],
    ['x'.repeat(201), '/r', HASHES],
    ['p', null, HASHES],
    ['p', '', HASHES],
    ['p', 'x'.repeat(4097), HASHES],
    ['p', '/r', 'abcd'],
    ['p', '/r', ['abcd']],
    ['p', '/r', ['abcd', 'abcd', 'abcd', 'abcd', 'abcd']],
    ['p', '/r', ['abcd', 'not-hex']],
    ['p', '/r', ['abcd', 7]],
  ];
  for (const args of cases) assert.equal(s.openGitCompareWindow(...args), false, JSON.stringify(args));
  assert.equal(s.created.length, 0);
});

test('gitFileWindowSpec trims a diff, a working file and a revision, and refuses the rest', () => {
  const s = setup();
  assert.deepEqual(s.gitFileWindowSpec({ kind: 'diff', path: 'a.txt', fromRev: 'abcd^', toRev: 'ef01', status: 'modified', label: 'L'.repeat(70), subject: 'S' }), {
    kind: 'diff',
    path: 'a.txt',
    oldPath: null,
    status: 'modified',
    fromRev: 'abcd^',
    toRev: 'ef01',
    label: 'L'.repeat(60),
    subject: 'S',
  });
  assert.deepEqual(s.gitFileWindowSpec({ kind: 'working', path: 'b.txt', oldPath: 'old.txt', fromRev: 'HEAD', status: 'BAD STATUS' }), {
    kind: 'working',
    path: 'b.txt',
    oldPath: 'old.txt',
    status: null,
    fromRev: 'HEAD',
    toRev: null,
    label: '',
    subject: '',
  });
  assert.equal(s.gitFileWindowSpec({ kind: 'revision', path: 'c.txt', toRev: 'abcd', status: 5 }).fromRev, null);
  const refused = [
    null,
    undefined,
    'file',
    { kind: 'other', path: 'a' },
    { kind: 'diff' },
    { kind: 'diff', path: '' },
    { kind: 'diff', path: 'x'.repeat(4097), fromRev: 'abcd' },
    { kind: 'diff', path: 'a', oldPath: 5, fromRev: 'abcd' },
    { kind: 'diff', path: 'a', oldPath: 'x'.repeat(4097), fromRev: 'abcd' },
    { kind: 'diff', path: 'a', fromRev: 7 },
    { kind: 'diff', path: 'a', fromRev: 'not hex' },
    { kind: 'diff', path: 'a', fromRev: 'abcd', toRev: 'abcd^' },
    { kind: 'diff', path: 'a' },
    { kind: 'working', path: 'a' },
    { kind: 'revision', path: 'a', fromRev: 'abcd' },
    { kind: 'revision', path: 'a', toRev: 5 },
  ];
  for (const file of refused) assert.equal(s.gitFileWindowSpec(file), null, JSON.stringify(file));
});

test('a file window opens lower for each one, and only for a valid project, repository and file', () => {
  const s = setup();
  const file = { kind: 'revision', path: 'a.txt', toRev: 'abcd' };
  assert.equal(s.openGitFileWindow('p1', '/repo', file), true);
  assert.equal(s.handlers.get('open-git-file-window')(null, 'p1', '/repo', file), true);
  assert.deepEqual(
    s.created.map((w) => w.options.offset),
    [0, 24],
  );
  assert.deepEqual(JSON.parse(s.created[0].loaded[1].file), { repo: '/repo', kind: 'revision', path: 'a.txt', oldPath: null, status: null, fromRev: null, toRev: 'abcd', label: '', subject: '' });
  assert.equal(s.openGitFileWindow(null, '/repo', file), false);
  assert.equal(s.openGitFileWindow('', '/repo', file), false);
  assert.equal(s.openGitFileWindow('x'.repeat(201), '/repo', file), false);
  assert.equal(s.openGitFileWindow('p1', null, file), false);
  assert.equal(s.openGitFileWindow('p1', '', file), false);
  assert.equal(s.openGitFileWindow('p1', 'x'.repeat(4097), file), false);
  assert.equal(s.openGitFileWindow('p1', '/repo', { kind: 'nope' }), false);
  s.created[0].emit('closed');
  assert.equal(s.fileWindows.has(s.created[0]), false);
});

test('a Changes window comes forward, or takes the focus when there is no way to bring it forward', () => {
  const s = setup();
  assert.equal(s.openGitChangesWindow('p1', '/repo'), true);
  assert.equal(s.openGitChangesWindow('p1', '/repo'), true);
  assert.deepEqual(s.forward, [s.created[0]]);
  const bare = setup({ noForward: true });
  bare.openGitChangesWindow('p1', '/repo');
  bare.openGitChangesWindow('p1', '/repo');
  assert.equal(bare.created[0].focused, 1);
  assert.equal(s.handlers.get('open-git-changes-window')(null, 'p2', '/repo'), true);
  for (const [id, repo] of [
    [null, '/r'],
    ['', '/r'],
    ['x'.repeat(201), '/r'],
    ['p', null],
    ['p', ''],
    ['p', 'x'.repeat(4097)],
  ])
    assert.equal(s.openGitChangesWindow(id, repo), false);
});

test('a Changes window keeps its repository watched every four minutes until it closes, and a failed watch is let be', () => {
  const s = setup();
  s.openGitChangesWindow('p1', '/repo');
  assert.deepEqual(s.watched, ['/repo']);
  mock.timers.tick(4 * 60 * 1000);
  assert.deepEqual(s.watched, ['/repo', '/repo']);
  s.created[0].emit('closed');
  mock.timers.tick(8 * 60 * 1000);
  assert.equal(s.watched.length, 2, 'the interval stopped');
  assert.equal(s.changesWindows.size, 0);

  const throwing = setup({ watchThrows: true });
  assert.equal(throwing.openGitChangesWindow('p1', '/repo'), true);
  const rejecting = setup({ watchRejects: true });
  assert.equal(rejecting.openGitChangesWindow('p1', '/repo'), true);
  const none = setup({ noWatch: true });
  assert.equal(none.openGitChangesWindow('p1', '/repo'), true);
  for (const x of [throwing, rejecting, none]) x.created[0].emit('closed');
});

test('a Changes window that closed after another one took its place leaves the new one', () => {
  const s = setup();
  s.openGitChangesWindow('p1', '/repo');
  s.created[0].destroyed = true;
  s.openGitChangesWindow('p1', '/repo');
  s.created[0].emit('closed');
  assert.equal(s.changesWindows.get('p1\n/repo'), s.created[1]);
  s.created[1].emit('closed');
});

test('the events a Changes window lives on reach the ones that are still there', () => {
  const s = setup();
  s.openGitChangesWindow('p1', '/a');
  s.openGitChangesWindow('p1', '/b');
  s.created[1].destroyed = true;
  s.sink('git-graph-repo-changed', ['/a']);
  s.sink('terminal-data', ['x']);
  assert.deepEqual(s.created[0].sent, [['git-graph-repo-changed', '/a']]);
  assert.deepEqual(s.created[1].sent, []);
  for (const win of s.created) win.emit('closed');
  assert.equal(setup({ noSink: true }).openGitChangesWindow('p', '/r'), true, 'no sink to add: the window still opens');
});
