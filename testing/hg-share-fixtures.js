// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// A project over real Mercurial repositories for the tests of hg-share*.ts: an attached workspace folder that
// holds `app`, the project tables in memory (db.js needs Electron's ABI) and the worktree modules wired as
// main.ts wires them.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const srcPaths = require('./paths');
const fx = require('./hg-fixtures');

/** @type {typeof import('../src/main/projects')} */
const projects = require(srcPaths.file('projects'));
/** @type {typeof import('../src/main/hg-share-wiring')} */
const wiring = require(srcPaths.file('hg-share-wiring'));
/** @type {typeof import('../src/main/hg-shares')} */
const shares = require(srcPaths.file('hg-shares'));
const { worktreesByVcs } = wiring;
const quiet = { info() {}, error() {} };

/** @typedef {{ id: string, slug: string, root: string }} ProjectRow */
/** @typedef {{ projectId: string, path: string, mode?: string, sourcePath?: string | null, branch?: string | null, sortOrder?: number }} FolderRow */
/** @typedef {Parameters<typeof projects.init>[0]} ProjectsContext */
/** @typedef {Parameters<typeof worktreesByVcs.init>[0]} WorktreesContext */
/** A share asked for beside the mode, the repository and the bookmark.
 * @typedef {{ startPoint?: string, path?: string, attach?: boolean, copyEnv?: string[] }} ShareSpec */

/** @param {string} projectsRoot */
function makeFakeDb(projectsRoot) {
  /** @type {{ projects: ProjectRow[], folders: FolderRow[], tracks: object[], settings: Map<string, object> }} */
  const rows = { projects: [], folders: [], tracks: [], settings: new Map() };
  const byId = (/** @type {string} */ id) => rows.projects.find((row) => row.id === id) || null;
  return {
    rows,
    getSetting: (/** @type {string} */ key) => (key === 'global' ? { projectsRoot } : (rows.settings.get(key) ?? null)),
    setSetting: (/** @type {string} */ key, /** @type {object} */ value) => {
      rows.settings.set(key, value);
    },
    listProjects: () => rows.projects.map((row) => ({ ...row })),
    getProject: byId,
    getProjectBySlug: (/** @type {string} */ slug) => rows.projects.find((row) => row.slug === slug) || null,
    insertProject: (/** @type {ProjectRow} */ row) => {
      rows.projects.push({ ...row });
    },
    updateProject: (/** @type {string} */ id, /** @type {Partial<ProjectRow>} */ patch) => Object.assign(byId(id) ?? {}, patch),
    listProjectFolders: (/** @type {string} */ id) => rows.folders.filter((folder) => folder.projectId === id),
    listAllProjectFolders: () => rows.folders.slice(),
    upsertProjectFolder: (/** @type {FolderRow} */ row) => {
      const at = rows.folders.findIndex((folder) => folder.projectId === row.projectId && folder.path === row.path);
      const clean = { mode: 'in-place', sourcePath: null, branch: null, sortOrder: 0, ...row };
      if (at === -1) rows.folders.push(clean);
      else rows.folders[at] = clean;
    },
    deleteProjectFolder: (/** @type {string} */ id, /** @type {string} */ folderPath) => {
      rows.folders = rows.folders.filter((folder) => !(folder.projectId === id && folder.path === folderPath));
    },
    listTracks: () => rows.tracks,
    listAllTracks: () => rows.tracks,
    getTrack: () => null,
    insertTrack() {},
    updateTrack() {},
    setSessionAssignment() {},
    listPlanLinks: () => [],
    listSchedules: () => [],
    listSchedulesByProject: () => [],
  };
}

/**
 * A repository at `dir` with one commit.
 * @param {string} dir
 */
function repoAt(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fx.hg(dir, ['init']);
  fx.commit(dir, 'init', { 'README.md': '# hello\n' });
  return dir;
}

/**
 * A project whose attached folder holds the repository `app`.
 * @param {import('node:test').TestContext} t
 */
async function setup(t) {
  const base = fs.realpathSync(fx.tempDir(t));
  const workspace = path.join(base, 'workspace');
  const app = repoAt(path.join(workspace, 'app'));
  const db = makeFakeDb(path.join(base, 'projects'));
  projects.init(/** @type {ProjectsContext} */ (/** @type {unknown} */ ({ db, log: quiet, buildProjectsFromCache: () => [] })));
  const init = (/** @type {object} */ over = {}) => {
    const context = { db, log: quiet, projects, codexHome: () => path.join(base, 'codex'), ...over };
    worktreesByVcs.init(/** @type {WorktreesContext} */ (/** @type {unknown} */ (context)));
  };
  init();
  const made = await projects.createProject({ name: 'Demo', folders: [{ path: workspace, mode: 'in-place' }] });
  assert.ok(made.ok && made.project);
  const projectId = String(made.project.id);
  /** A new share of `app` on a bookmark of its own, not attached unless asked. */
  const share = async (/** @type {string} */ branch, /** @type {ShareSpec} */ spec = {}) => {
    const result = await shares.createWorktree(projectId, { repoPath: app, mode: 'new', branch, ...spec });
    if (!('worktree' in result)) throw new Error(result.error);
    return result.worktree.path;
  };
  /** The repository `name` as the list shows it, its worktrees by path. */
  const listed = async (name = 'app') => {
    const result = await shares.listProjectWorktrees(projectId);
    const repo = result.repositories.find((item) => item.name === name);
    assert.ok(repo, `no repository ${name}`);
    return { ...repo, at: new Map(repo.worktrees.map((item) => [item.path, item])) };
  };
  return {
    base,
    workspace,
    app,
    db,
    projectId,
    projects,
    shares,
    init,
    share,
    listed,
    folders: () => db.listProjectFolders(projectId).map((folder) => folder.path),
    settings: (/** @type {object} */ patch) => shares.setSettings(projectId, patch),
  };
}

module.exports = { setup, repoAt, makeFakeDb, quiet };
