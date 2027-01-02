// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What app-page.js boots the page with: the sessions, folders and projects, what the main process answers, and the window modes.

const { overviewResults } = require('../overview-answers');

/** @typedef {import('./app-page-types').AppPageOptions} AppPageOptions */

/** The time the page starts at (harness default): sessions are dated from it. */
const NOW = Date.UTC(2026, 0, 1);
const iso = (/** @type {number} */ minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();

// ---- Fixtures: what the main process answers ----

/** @import { AppConfig, SessionRow, Project } from './app-page-types' */
/** @import { PageWindow } from '../types' */

/**
 * A session row as getProjects gives it.
 * @param {string} id
 * @param {Partial<SessionRow>} [o]
 * @param {number} [agoMin]  minutes before the page's start
 */
function session(id, o = {}, agoMin = 5) {
  return {
    sessionId: id,
    summary: `Summary of ${id}`,
    firstPrompt: `First prompt of ${id}`,
    name: null,
    aiTitle: null,
    slug: null,
    projectPath: '/work/alpha',
    runtime: 'claude',
    starred: 0,
    archived: 0,
    messageCount: 4,
    modified: iso(agoMin),
    created: iso(agoMin + 30),
    ...o,
  };
}

/** A folder of sessions as getProjects gives it. */
const folder = (/** @type {string} */ projectPath, /** @type {(Omit<SessionRow, 'projectPath'> & { projectPath?: string })[]} */ sessions) => ({
  folder: projectPath.replace(/\//g, '-'),
  projectPath,
  sessions: sessions.map((s) => ({ projectPath, ...s })),
});

/** A project of the project tree (getProjectTree). */
function project(/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ root, /** @type {Partial<Project>} */ o = {}) {
  return { id, name, slug: id, root, status: 'active', folders: [], sessions: [], tracks: [], ...o };
}

/** The projects of the "many" fixture: archived, starred, running, scheduled-looking rows in three folders. */
function manyFolders() {
  return [
    folder('/work/alpha', [
      session('a1', { name: 'Fix the login bug', starred: 1 }, 2),
      session('a2', { summary: 'Add search to the list' }, 15),
      session('a3', { aiTitle: 'Refactor the parser', slug: 'refactor-parser' }, 60),
      session('a4', { aiTitle: 'Refactor the parser, round two', slug: 'refactor-parser' }, 90),
      session('a5', { summary: 'Old idea', archived: 1 }, 60 * 24 * 10),
      session('a6', { summary: 'Written a month ago' }, 60 * 24 * 30),
    ]),
    folder('/work/beta', [session('b1', { summary: 'Codex session', runtime: 'codex' }, 7), session('b2', { summary: 'Starred and old', starred: 1 }, 60 * 24 * 5), session('b3', { summary: 'Archived in beta', archived: 1 }, 600)]),
    folder('/work/gamma', [session('g1', { summary: 'Only session of gamma' }, 120)]),
  ];
}

/** window.api answers made from the scenario's `cfg`; every answer is a fresh copy, as through IPC. */
function makeResults(/** @type {AppConfig} */ cfg, /** @type {() => PageWindow} */ winOf) {
  /** @type {(v: unknown) => unknown} */ const copy = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const withoutArchived = (/** @type {AppConfig['folders']} */ folders) => folders.map((f) => ({ ...f, sessions: f.sessions.filter((s) => !s.archived) })).filter((f) => f.sessions.length);
  const treeWithoutArchived = (/** @type {AppConfig['tree']} */ tree) => ({
    ...tree,
    projects: (tree.projects || []).map((p) => ({
      ...p,
      sessions: (p.sessions || []).filter((s) => !s.archived),
      tracks: (p.tracks || []).map((t) => ({ ...t, sessions: (t.sessions || []).filter((s) => !s.archived) })),
    })),
  });
  return {
    getProjects: (/** @type {boolean} */ withArchived) => Promise.resolve(copy(withArchived ? cfg.folders : withoutArchived(cfg.folders))),
    getProjectTree: (/** @type {boolean} */ withArchived) => Promise.resolve(copy(withArchived ? cfg.tree : treeWithoutArchived(cfg.tree))),
    getActiveSessions: () => Promise.resolve([...cfg.active]),
    getActiveTerminals: () => Promise.resolve(copy(cfg.terminals)),
    getSetting: (/** @type {string} */ key) => Promise.resolve(copy(key in cfg.settings ? cfg.settings[key] : null)),
    setSetting: () => Promise.resolve(true),
    saveSidebarWidth: () => Promise.resolve({ ok: true }),
    getEffectiveSettings: () => Promise.resolve(copy(cfg.effective)),
    getAppVersion: () => Promise.resolve('1.11.0'),
    getShellProfiles: () => Promise.resolve([]),
    getSessionStates: () => Promise.resolve(copy(cfg.states)),
    getNotifications: () => Promise.resolve({ items: [], counts: { unread: 0, read: 0, archived: 0 }, more: false }),
    getProcessUsage: () => (cfg.processUsage instanceof Error ? Promise.reject(cfg.processUsage) : Promise.resolve(copy(cfg.processUsage))),
    getUsage: () => (cfg.usage instanceof Error ? Promise.reject(cfg.usage) : Promise.resolve(copy(cfg.usage))),
    getCodexUsage: () => (cfg.codexUsage instanceof Error ? Promise.reject(cfg.codexUsage) : Promise.resolve(copy(cfg.codexUsage))),
    ...overviewResults(NOW, (id) => cfg.tree.projects?.find((row) => row.id === id)),
    listSchedules: () => Promise.resolve([]),
    getOtherClis: () => Promise.resolve([]),
    // No agent: what the shell and the header of a session read of them.
    getAgentProfiles: () => Promise.resolve([]),
    getAgentActions: () => Promise.resolve([]),
    getAgentAskOrigin: () => Promise.resolve(null),
    getAgentReviews: () => Promise.resolve([]),
    getAgentDuel: () => Promise.resolve(null),
    getAgentResumeNote: () => Promise.resolve(null),
    getFileConflicts: () => Promise.resolve({}),
    getBranchReport: () => Promise.resolve({ error: 'No repository' }),
    getHarnesses: () => Promise.resolve([]),
    getConfirmations: () => Promise.resolve([]),
    getPromptImproverSettings: () => Promise.resolve({}),
    getCommandCatalogClis: () => Promise.resolve(copy(cfg.catalogClis || [])),
    remoteAccessStatus: () => Promise.resolve({ enabled: false, running: false, port: 8787, error: null, clients: [], paired: 0, tunnels: {} }),
    search: (/** @type {string} */ kind, /** @type {string} */ query, /** @type {boolean} */ titlesOnly) => {
      if (cfg.searchError) return Promise.reject(new (winOf().Error)(cfg.searchError));
      return Promise.resolve(copy(cfg.search(kind, query, titlesOnly)));
    },
    openTerminal: (/** @type {string} */ id) => Promise.resolve(copy(cfg.openTerminal(id))),
    stopSession: (/** @type {string} */ id) => Promise.resolve(copy(cfg.stopSession(id))),
    archiveSession: () => Promise.resolve({}),
    listTasksForProjects: () => Promise.resolve({}),
    readSessionTail: () => Promise.resolve(copy(cfg.tail)),
    readSessionEnd: () => Promise.resolve(copy(cfg.tail)),
    getGitGraphCompareDetail: () => Promise.resolve({ ok: true, files: [] }),
    getSessionMessages: () => Promise.resolve([]),
    getPathForFile: (/** @type {{ name: string }} */ file) => `/drop/${file.name}`,
  };
}

/** What a scenario changes between steps (the fixture the fake api answers from). */
function defaultConfig(/** @type {AppPageOptions} */ opts) {
  /** @type {AppConfig} */
  const cfg = {
    folders: opts.folders ?? [],
    tree: opts.tree ?? { projects: [] },
    active: opts.active ?? [],
    terminals: opts.terminals ?? [],
    settings: { global: {}, ...(opts.settings || {}) },
    effective: {},
    tail: opts.tail ?? { entries: [], before: 0, earlier: 0 },
    states: opts.states ?? [],
    processUsage: opts.processUsage ?? null,
    usage: opts.usage ?? {},
    codexUsage: opts.codexUsage ?? {},
    /** @type {string | null} */ searchError: null,
    /** What api.search answers: ids of the sessions whose summary or name has the query. */
    search: (/** @type {string} */ kind, /** @type {string} */ query) => {
      const q = query.toLowerCase();
      if (kind !== 'session') {
        return [];
      }
      /** @type {{ id: string }[]} */ const all = [];
      for (const f of cfg.folders)
        for (const s of f.sessions) {
          if (`${s.summary} ${s.name || ''} ${s.firstPrompt}`.toLowerCase().includes(q)) all.push({ id: s.sessionId });
        }
      return all;
    },
    openTerminal: () => ({ ok: true, mcpActive: false }),
    stopSession: () => ({ ok: true }),
    ...(opts.cfg || {}),
  };
  return cfg;
}

// ---- The window modes ----

function urlFor(/** @type {string} */ mode, /** @type {AppPageOptions} */ opts) {
  const base = 'http://localhost/index.html';
  const q = (/** @type {Record<string, string>} */ o) =>
    '?' +
    Object.entries(o)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&');
  const projectId = opts.projectId || 'p1';
  switch (mode) {
    case 'main':
      return base;
    case 'project':
      return base + q({ projectWindow: projectId, tab: opts.tab || 'overview' });
    case 'note':
      return base + q({ projectWindow: projectId, tab: 'note' });
    case 'compare':
      return base + q({ projectWindow: projectId, tab: 'git', compare: JSON.stringify({ repo: '/work/alpha', hashes: ['abc1234', 'def5678'], labels: ['main', 'feature'], subjects: ['First commit', 'Second commit'] }) });
    case 'gitfile':
      return base + q({ projectWindow: projectId, tab: 'git', file: JSON.stringify({ repo: '/work/alpha', kind: 'diff', path: 'src/index.js', oldPath: null, status: 'modified', fromRev: 'abc1234', toRev: 'def5678', label: 'feature', subject: 'Second commit' }) });
    case 'session':
      return base + q({ sessionWindow: opts.sessionId || 'S1', projectPath: opts.sessionPath || '/work/alpha', kind: 'cli', runtime: 'claude' });
    default:
      throw new Error(`app-page: unknown window mode ${mode}`);
  }
}

module.exports = { NOW, iso, session, folder, project, manyFolders, makeResults, defaultConfig, urlFor };
