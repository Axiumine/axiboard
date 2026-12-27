// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A worktree removed or moved: every project that had it attached, or pointed into it, follows.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { leaveEveryProject, moveInEveryProject, worktreeUses } = require(srcPaths.file('worktree-folders'));

const root = path.resolve('nowhere');
const wt = path.join(root, 'app.worktrees', 'feat');

function world() {
  const calls = [];
  const rows = {
    attached: { folders: [{ path: wt }] },
    byDefault: { defaultCwd: path.join(wt, 'src') },
    byTrack: { tracks: [{ cwd: null }, { cwd: wt }] },
    elsewhere: { defaultCwd: `${wt}-other`, folders: [{ path: path.join(root, 'app') }], tracks: [{}] },
    none: {},
  };
  const db = {
    listProjects: () => Object.entries(rows).map(([id, row]) => ({ id, defaultCwd: row.defaultCwd ?? null })),
    listProjectFolders: (id) => rows[id].folders ?? [],
    listTracks: (id) => rows[id].tracks ?? [],
  };
  const projects = {
    detachFolder: async (...args) => {
      calls.push(args);
    },
    moveFolderPath: async (...args) => {
      calls.push(args);
    },
  };
  return { db, projects, calls };
}

test('a removed worktree leaves every project that used it, and no other', async () => {
  const { db, projects, calls } = world();
  await leaveEveryProject(projects, worktreeUses(db, wt));
  assert.deepEqual(calls, [
    ['attached', wt],
    ['byDefault', wt],
    ['byTrack', wt],
  ]);
});

test('a moved worktree moves in every project that used it', async () => {
  const { db, projects, calls } = world();
  const to = path.join(root, 'moved');
  await moveInEveryProject(projects, worktreeUses(db, wt), to);
  assert.deepEqual(calls, [
    ['attached', wt, to],
    ['byDefault', wt, to],
    ['byTrack', wt, to],
  ]);
});

// The links are read before the worktree goes: afterwards they lead nowhere.
function linked(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-wt-link-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const real = path.join(base, 'wt');
  const alias = path.join(base, 'alias');
  const deep = path.join(base, 'deep');
  fs.mkdirSync(path.join(real, 'src'), { recursive: true });
  fs.symlinkSync(real, alias, 'junction');
  fs.symlinkSync(path.join(real, 'src'), deep, 'junction');
  const { projects, calls } = world();
  const db = {
    listProjects: () => [{ id: 'attached' }, { id: 'cwds', defaultCwd: path.join(alias, 'src') }],
    listProjectFolders: (id) => (id === 'attached' ? [{ path: alias }] : []),
    listTracks: (id) => (id === 'cwds' ? [{ cwd: deep }] : []),
  };
  return { base, real, alias, deep, projects, calls, uses: worktreeUses(db, real) };
}

test('a folder saved through a symlink leaves with the worktree', async (t) => {
  const { real, alias, deep, projects, calls, uses } = linked(t);
  fs.rmSync(real, { recursive: true });
  await leaveEveryProject(projects, uses);
  assert.deepEqual(calls, [
    ['attached', alias],
    ['cwds', alias],
    ['cwds', deep],
  ]);
});

test('a folder saved through a symlink moves with the worktree', async (t) => {
  const { base, real, alias, deep, projects, calls, uses } = linked(t);
  const to = path.join(base, 'moved');
  fs.renameSync(real, to);
  await moveInEveryProject(projects, uses, to);
  assert.deepEqual(calls, [
    ['attached', alias, to],
    ['cwds', alias, to],
    ['cwds', deep, path.join(to, 'src')],
  ]);
});
