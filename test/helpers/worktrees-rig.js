// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories and the project that test/worktrees*.test.js run worktrees.ts on.
const srcPaths = require('../../testing/paths');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const projects = require(srcPaths.file('projects'));
const worktrees = require(srcPaths.file('worktrees'));

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file)) || 'git';
const haveGit = spawnSync(GIT, ['--version'], { encoding: 'utf8' }).status === 0;
const skip = !haveGit && 'git not installed';
const quiet = { info() {}, error() {} };

// The project tables and settings, in memory (db.js needs Electron's ABI).
function makeFakeDb(projectsRoot) {
  const rows = { projects: [], folders: [], tracks: [], settings: new Map() };
  return {
    rows,
    getSetting: (key) => (key === 'global' ? { projectsRoot } : (rows.settings.get(key) ?? null)),
    setSetting: (key, value) => {
      rows.settings.set(key, value);
    },
    listProjects: () => rows.projects.map((r) => ({ ...r })),
    getProject: (id) => rows.projects.find((r) => r.id === id) || null,
    getProjectBySlug: (slug) => rows.projects.find((r) => r.slug === slug) || null,
    insertProject: (row) => {
      rows.projects.push({ ...row, sharedBranch: row.sharedBranch ? 1 : 0 });
    },
    updateProject: (id, patch) => {
      const row = rows.projects.find((r) => r.id === id);
      if (!row) return 0;
      for (const key of ['name', 'status', 'sharedBranch', 'branchName', 'defaultCwd', 'snoozedUntil', 'snoozedAt', 'modified']) {
        if (key in patch) row[key] = patch[key];
      }
      return 1;
    },
    listProjectFolders: (projectId) => rows.folders.filter((f) => f.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder),
    listAllProjectFolders: () => rows.folders.slice(),
    upsertProjectFolder: (row) => {
      const i = rows.folders.findIndex((f) => f.projectId === row.projectId && f.path === row.path);
      const clean = { mode: 'in-place', sourcePath: null, branch: null, sortOrder: 0, ...row };
      if (i === -1) rows.folders.push(clean);
      else rows.folders[i] = clean;
    },
    deleteProjectFolder: (projectId, p) => {
      rows.folders = rows.folders.filter((f) => !(f.projectId === projectId && f.path === p));
    },
    listTracks: (projectId) => rows.tracks.filter((t) => t.projectId === projectId),
    listAllTracks: () => rows.tracks.slice(),
    getTrack: (id) => rows.tracks.find((t) => t.id === id) || null,
    insertTrack: (row) => {
      rows.tracks.push({ ...row });
    },
    updateTrack: (id, patch) => {
      const t = rows.tracks.find((r) => r.id === id);
      if (!t) return 0;
      for (const key of ['name', 'cwd', 'cli', 'status', 'sortOrder']) if (key in patch) t[key] = patch[key];
      return 1;
    },
    setSessionAssignment() {},
    listPlanLinks: () => [],
    listSchedules: () => [],
    listSchedulesByProject: () => [],
  };
}

function gitIn(dir, ...args) {
  const r = spawnSync(GIT, args, { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

function makeRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  gitIn(dir, 'init', '-q', '-b', 'main');
  gitIn(dir, 'config', 'user.email', 'test@example.com');
  gitIn(dir, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(dir, 'README.md'), '# hello\n');
  gitIn(dir, 'add', 'README.md');
  gitIn(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

function commitIn(dir, file, text) {
  fs.writeFileSync(path.join(dir, file), text);
  gitIn(dir, 'add', file);
  gitIn(dir, 'commit', '-q', '-m', `add ${file}`);
}

// A workspace folder that is not a repository and holds two (the layout of a
// folder with several clones side by side), attached to one project.
async function setup() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-wts-')));
  const root = path.join(base, 'projects');
  const workspace = path.join(base, 'workspace');
  const app = makeRepo(path.join(workspace, 'app'));
  const lib = makeRepo(path.join(workspace, 'lib'));
  const db = makeFakeDb(root);
  projects.init({ db, log: quiet, buildProjectsFromCache: () => [] });
  worktrees.init({ db, log: quiet, projects, codexHome: () => path.join(base, 'codex-home') });
  const created = await projects.createProject({ name: 'Demo', folders: [{ path: workspace, mode: 'in-place' }] });
  assert.equal(created.ok, true);
  return {
    base,
    root,
    workspace,
    app,
    lib,
    db,
    projectId: created.project.id,
    project: created.project,
    cleanup: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}

const byName = (result) => new Map(result.repositories.map((repo) => [repo.name, repo]));

module.exports = { skip, gitIn, makeRepo, commitIn, setup, byName };
