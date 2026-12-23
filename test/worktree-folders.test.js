// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A worktree removed or moved: every project that had it attached, or pointed into it, follows.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { leaveEveryProject, moveInEveryProject } = require(srcPaths.file('worktree-folders'));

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
    detachFolder: async (...args) => { calls.push(args); },
    moveFolderPath: async (...args) => { calls.push(args); },
  };
  return { db, projects, calls };
}

test('a removed worktree leaves every project that used it, and no other', async () => {
  const { db, projects, calls } = world();
  await leaveEveryProject(db, projects, wt);
  assert.deepEqual(calls, [['attached', wt], ['byDefault', wt], ['byTrack', wt]]);
});

test('a moved worktree moves in every project that used it', async () => {
  const { db, projects, calls } = world();
  const to = path.join(root, 'moved');
  await moveInEveryProject(db, projects, wt, to);
  assert.deepEqual(calls, [['attached', wt, to], ['byDefault', wt, to], ['byTrack', wt, to]]);
});
