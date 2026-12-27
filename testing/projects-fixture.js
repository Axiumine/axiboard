// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The projects module on an in-memory db: what test/projects.test.js and
// test/projects-archive.test.js start from.
const srcPaths = require('./paths');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeMemoryPlanDb } = require('./memory-plan-db');

/** @type {{ init(ctx: object): void }} */
const projects = require(srcPaths.file('projects'));

/** @typedef {import('./db-fakes').ProjectTables} ProjectTables */

// An in-memory stand-in for the project tables in db.js. Same function names,
// same return shapes, no SQLite (db.js needs Electron's ABI to load).
function makeFakeDb(/** @type {{ global?: object }} */ { global = {} } = {}) {
  /** @type {ProjectTables} */
  const rows = { projects: [], folders: [], tracks: [], schedules: [], scheduleImports: new Set(), settings: new Map(), meta: new Map() };
  /** @type {import('./db-fakes').ProjectsFakeDb} */
  const db = {
    rows,
    getSetting: (key) => (key === 'global' ? global : (rows.settings.get(key) ?? null)),
    setSetting: (key, value) => {
      rows.settings.set(key, value);
    },
    listSchedules: () => rows.schedules.map((r) => ({ ...r })),
    listSchedulesByProject: (projectId) => rows.schedules.filter((r) => r.projectId === projectId).map((r) => ({ ...r })),
    getSchedule: (id) => {
      const r = rows.schedules.find((x) => x.id === id);
      return r ? { ...r } : null;
    },
    insertSchedule: (row) => {
      rows.schedules.push({ ...row, enabled: row.enabled === false ? 0 : 1, catchUp: row.catchUp ? 1 : 0 });
    },
    getImportedScheduleFiles: () => [...rows.scheduleImports],
    importLegacySchedule: (row) => {
      if (rows.scheduleImports.has(row.sourceFile)) return false;
      db.insertSchedule(row);
      rows.scheduleImports.add(row.sourceFile);
      return true;
    },
    updateSchedule: (id, patch) => {
      const r = rows.schedules.find((x) => x.id === id);
      if (!r) return 0;
      for (const key of ['name', 'trackId', 'cwd', 'prompt', 'every', 'atHour', 'atMinute', 'weekday', 'cron', 'runAt', 'cli', 'enabled', 'catchUp', 'lastRunAt', 'lastSessionId', 'sessionConfig']) {
        if (key in patch) r[key] = key === 'enabled' || key === 'catchUp' ? Number(Boolean(patch[key])) : patch[key];
      }
      return 1;
    },
    deleteSchedule: (id) => {
      rows.schedules = rows.schedules.filter((x) => x.id !== id);
    },
    recordScheduleRun: (scheduleId, sessionId, at) => {
      const r = rows.schedules.find((x) => x.id === scheduleId);
      if (r) {
        r.lastRunAt = at;
        r.lastSessionId = sessionId;
      }
      rows.meta.set(sessionId, { ...(rows.meta.get(sessionId) || {}), scheduleId, scheduledAt: at });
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
      for (const key of ['name', 'status', 'sharedBranch', 'branchName', 'defaultCwd', 'snoozedUntil', 'snoozedAt', 'starred', 'starRank', 'icon', 'modified']) {
        if (key in patch) row[key] = key === 'sharedBranch' || key === 'starred' ? Number(Boolean(patch[key])) : patch[key];
      }
      return 1;
    },
    deleteProject: (id, clean) => {
      rows.projects = rows.projects.filter((r) => r.id !== id);
      rows.folders = rows.folders.filter((f) => f.projectId !== id);
      rows.tracks = rows.tracks.filter((t) => t.projectId !== id);
      for (const [sid, m] of rows.meta) if (m.projectId === id) rows.meta.set(sid, { projectId: null, trackId: null });
      clean?.();
    },
    listProjectFolders: (projectId) => rows.folders.filter((f) => f.projectId === projectId).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder)),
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
    deleteTrack: (id) => {
      rows.tracks = rows.tracks.filter((t) => t.id !== id);
      for (const [sid, m] of rows.meta) if (m.trackId === id) rows.meta.set(sid, { ...m, trackId: null });
      for (const r of rows.schedules) if (r.trackId === id) r.trackId = null;
    },
    setSessionAssignment: (sessionId, projectId, trackId) => {
      rows.meta.set(sessionId, { projectId, trackId });
    },
    setSessionLaunch: (sessionId, launch) => {
      rows.launches = rows.launches || [];
      rows.launches.push([sessionId, { ...launch }]);
    },
    insertPlanLink: (row) => {
      rows.links = rows.links || [];
      rows.links.push({ ...row });
    },
    listPlanLinks: (projectId) => (rows.links || []).filter((l) => l.projectId === projectId),
  };
  // The plan's tables (plan-store.ts), sharing the projects and the links above.
  return Object.assign(db, makeMemoryPlanDb({ projects: () => rows.projects, links: () => (rows.links = rows.links || []) }));
}

// `database` is an open SQLite one, for the tables a module keeps beside the fake's rows.
function setup(/** @type {{ folders?: unknown[], global?: Record<string, unknown>, database?: object }} */ { folders = [], global = {}, database } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-'));
  const db = Object.assign(makeFakeDb({ global: { projectsRoot: root, ...global } }), database ? { database } : {});
  let notified = 0;
  projects.init({
    db,
    log: { info() {}, error() {} },
    buildProjectsFromCache: () => folders,
    notifyRendererProjectsChanged: () => {
      notified++;
    },
    iconsDir: path.join(root, '.project-icons'),
  });
  return { root, db, notifications: () => notified, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

module.exports = { makeFakeDb, setup };
