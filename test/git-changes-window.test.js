// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Uncommitted Changes of a repository in a window of their own
// (app/git-windows.ts openGitChangesWindow): what a page may ask to open, one
// window per project and repository, the events it lives on, the repository's
// watch kept while it is open.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { createGitWindows, GIT_CHANGES_WINDOW_EVENTS } = require(srcPaths.file('src/main/app/git-windows.ts'));

function setup() {
  const handlers = {};
  const sinks = [];
  const made = [];
  const forward = [];
  const watched = [];
  const ipcMain = {
    handle: (channel, fn) => {
      handlers[channel] = fn;
    },
  };
  const createPageWindow = (kind, spec, options) => {
    const listeners = {};
    const win = {
      kind,
      spec,
      options,
      loaded: null,
      sent: [],
      destroyed: false,
      loadFile(file, opts) {
        this.loaded = { file, query: opts.query };
      },
      on(name, fn) {
        listeners[name] = fn;
      },
      isDestroyed() {
        return this.destroyed;
      },
      focus() {},
      close() {
        this.destroyed = true;
        listeners.closed?.();
      },
      webContents: {
        send(...args) {
          win.sent.push(args);
        },
      },
    };
    made.push(win);
    return win;
  };
  const windows = createGitWindows(
    ipcMain,
    () => ({
      createPageWindow,
      appPaths: { page: (name) => `/app/out/${name}` },
      bringForward: (win) => forward.push(win),
      watchRepo: (dir) => {
        watched.push(dir);
        return Promise.resolve();
      },
    }),
    (sink) => sinks.push(sink),
  );
  const send = (channel, ...args) => {
    for (const sink of sinks) sink(channel, args);
  };
  return { handlers, made, forward, watched, windows, send };
}

test('a project and one of its repositories open a Changes window on index.html, once', () => {
  const { handlers, made, forward, watched, windows } = setup();
  assert.equal(handlers['open-git-changes-window']({}, 'p1', '/work/shop'), true);
  assert.equal(made.length, 1);
  assert.equal(made[0].kind, 'git-changes');
  assert.deepEqual(made[0].loaded, {
    file: '/app/out/index.html',
    query: { projectWindow: 'p1', tab: 'git', changes: JSON.stringify({ repo: '/work/shop' }) },
  });
  assert.deepEqual(watched, ['/work/shop'], 'its repository is watched while it is open');
  // Asked again: the same window comes forward.
  assert.equal(windows.openGitChangesWindow('p1', '/work/shop'), true);
  assert.equal(made.length, 1);
  assert.deepEqual(forward, [made[0]]);
  // Another repository of the project has a window of its own, a little lower.
  windows.openGitChangesWindow('p1', '/work/api');
  assert.equal(made.length, 2);
  assert.deepEqual(made[1].options, { offset: 24 });
  // Closed, it opens anew.
  made[0].close();
  assert.equal(windows.changesWindows.size, 1);
  windows.openGitChangesWindow('p1', '/work/shop');
  assert.equal(made.length, 3);
  for (const win of made) if (!win.destroyed) win.close();
});

test('what is not a project id or a repository path opens nothing', () => {
  const { handlers, made } = setup();
  for (const [projectId, repoPath] of [
    ['', '/r'],
    [null, '/r'],
    ['x'.repeat(201), '/r'],
    ['p1', ''],
    ['p1', 42],
    ['p1', 'x'.repeat(4097)],
  ]) {
    assert.equal(handlers['open-git-changes-window']({}, projectId, repoPath), false, `${projectId} ${repoPath}`);
  }
  assert.equal(made.length, 0);
});

test('a Changes window hears its repository change and the progress of a pull, nothing else', () => {
  const { windows, made, send } = setup();
  windows.openGitChangesWindow('p1', '/work/shop');
  send('git-graph-repo-changed', '/work/shop', { workingTree: true });
  send('git-graph-action-progress', { folderPath: '/work/shop', actionId: 'pullCurrentBranch', text: 'Receiving' });
  send('terminal-output', 's1', 'hello');
  assert.deepEqual(made[0].sent, [
    ['git-graph-repo-changed', '/work/shop', { workingTree: true }],
    ['git-graph-action-progress', { folderPath: '/work/shop', actionId: 'pullCurrentBranch', text: 'Receiving' }],
  ]);
  assert.equal(GIT_CHANGES_WINDOW_EVENTS.has('terminal-output'), false);
  made[0].close();
  send('git-graph-repo-changed', '/work/shop');
  assert.equal(made[0].sent.length, 2, 'a closed window hears nothing');
});
