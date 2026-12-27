// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The watches of the tasks file of a project (task-watch.ts, through the task
// manager) when they go wrong: a watch that stops by itself must not be an
// uncaught exception and is made again, and a .vscode folder that is deleted
// and comes back is watched again.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createTaskManager } = require(srcPaths.file('task-manager'));

/** Replaces fs.watch with watchers the test drives: `made` lists them, each with the listener it was given. */
function fakeWatch(t) {
  const made = [];
  t.mock.method(fs, 'watch', (target, listener) => {
    const watcher = Object.assign(new EventEmitter(), { target, listener, closed: false });
    watcher.close = () => {
      watcher.closed = true;
    };
    made.push(watcher);
    return watcher;
  });
  return made;
}

function managerOf(t, extra = {}) {
  const logged = [];
  const manager = createTaskManager({
    loadProjectTasks: () => [],
    getShellProfile: () => ({ id: 'test', path: '/bin/zsh', args: [] }),
    baseEnv: {},
    send() {},
    log: { info() {}, warn() {}, debug: (line) => logged.push(line) },
    ...extra,
  });
  t.after(() => manager.shutdown());
  return { manager, logged };
}

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'task-watch-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('a watch of the project that stops by itself is logged, closes the others, and is made again by the next listing', (t) => {
  const root = project(t);
  fs.mkdirSync(path.join(root, '.vscode'));
  const made = fakeWatch(t);
  const { manager, logged } = managerOf(t);
  manager.listTasks(root);
  assert.deepEqual(
    made.map((watcher) => watcher.target),
    [root, path.join(root, '.vscode')],
  );
  assert.doesNotThrow(() => made[0].emit('error', new Error('EPERM: the folder is gone')));
  assert.ok(logged.some((line) => line.includes(`stopped watching ${root}: EPERM`)));
  assert.deepEqual(
    made.map((watcher) => watcher.closed),
    [true, true],
  );
  manager.listTasks(root);
  assert.deepEqual(
    made.slice(2).map((watcher) => watcher.target),
    [root, path.join(root, '.vscode')],
    'watched again',
  );
  made[1].emit('error', new Error('late'));
  assert.equal(made.length, 4, 'a watch that was closed says nothing more that matters');
});

test('a watch of the .vscode folder that stops by itself is made again when the project says the folder changed', (t) => {
  const root = project(t);
  fs.mkdirSync(path.join(root, '.vscode'));
  const made = fakeWatch(t);
  const { manager } = managerOf(t);
  manager.listTasks(root);
  const [projectWatch, vscodeWatch] = made;
  assert.doesNotThrow(() => vscodeWatch.emit('error', new Error('EMFILE')));
  assert.equal(vscodeWatch.closed, true);
  assert.equal(projectWatch.closed, false, 'the project stays watched');
  manager.listTasks(root);
  assert.equal(made.length, 2, 'the project is still watched: nothing is made again by a listing');
  projectWatch.listener('rename', '.vscode');
  assert.equal(made.length, 3);
  assert.equal(made[2].target, path.join(root, '.vscode'));
});

test('a .vscode folder that is deleted and comes back is watched again, and the old watch is closed when it goes', (t) => {
  const root = project(t);
  const made = fakeWatch(t);
  const { manager } = managerOf(t);
  manager.listTasks(root);
  assert.equal(made.length, 1, 'there is no .vscode folder yet');
  fs.mkdirSync(path.join(root, '.vscode'));
  made[0].listener('rename', '.vscode');
  assert.equal(made.length, 2);
  fs.rmSync(path.join(root, '.vscode'), { recursive: true });
  made[0].listener('rename', '.vscode');
  assert.equal(made[1].closed, true);
  made[0].listener('rename', '.vscode');
  assert.equal(made.length, 2, 'nothing to watch while it is not there');
  fs.mkdirSync(path.join(root, '.vscode'));
  made[0].listener('rename', '.vscode');
  assert.equal(made.length, 3);
  assert.equal(made[2].closed, false);
});

test('the watch of the folder a worktree inherits its tasks from that stops by itself closes all and is made again', (t) => {
  const root = project(t);
  const parent = path.join(root, 'parent');
  const child = path.join(root, 'child');
  fs.mkdirSync(path.join(parent, '.vscode'), { recursive: true });
  fs.writeFileSync(path.join(parent, '.vscode', 'tasks.json'), '{}');
  fs.mkdirSync(child);
  const made = fakeWatch(t);
  const { manager } = managerOf(t, { resolveWorktreeParent: () => parent });
  manager.listTasks(child);
  assert.deepEqual(
    made.map((watcher) => watcher.target),
    [child, path.join(parent, '.vscode')],
  );
  made[1].emit('error', new Error('ENOSPC'));
  assert.deepEqual(
    made.map((watcher) => watcher.closed),
    [true, true],
  );
  manager.listTasks(child);
  assert.equal(made.length, 4);
});

test('a folder that is not there yet is watched when it comes, and a watch that cannot be closed is not an error', (t) => {
  const root = project(t);
  const later = path.join(root, 'later');
  const made = fakeWatch(t);
  const { manager, logged } = managerOf(t);
  manager.listTasks(later);
  assert.equal(made.length, 0);
  fs.mkdirSync(later);
  manager.listTasks(later);
  assert.equal(made.length, 1);
  made[0].close = () => {
    throw new Error('already closed');
  };
  assert.doesNotThrow(() => made[0].emit('error', 'EPERM, said as a text'));
  assert.ok(logged.some((line) => line.endsWith(': EPERM, said as a text')));
});
