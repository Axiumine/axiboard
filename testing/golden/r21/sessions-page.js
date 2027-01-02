// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A jsdom page for the Sessions tab's list (R21): #sidebar-content drawn by legacy sidebar.js
// (renderProjects, renderFlatSessions, the row and header handlers, the stars, "Archive all
// sessions", "Hide worktree") with session-list.js and search-results.js, and, once those are
// gone, by the TypeScript/React twin under views/sidebar/ (installSidebarSessions). Driven
// through the page's globals and DOM events only, so the same scenarios (sessions-scenarios.js)
// run before and after the conversion (test/sidebar-sessions-golden.test.js).
//
// TWO MODES, chosen here:
//  a) legacy (default while legacy/sidebar.js exists): session-list.js, search-results.js and
//     sidebar.js are classic scripts, in the tag order of index.html. A pure script that was
//     moved under views/sidebar/ (step 2 of R21) is built as a classic script by
//     testing/renderer-classic.js, the same code the legacy file held.
//  b) converted (legacy/sidebar.js gone, or R21_SESSIONS_CONVERTED=1): installSidebarSessions()
//     runs first, as islands-index.js does on the real page, and none of the three scripts is loaded.
//
// The real scripts are session-config.js, icons.js, utils.js, session-view-model.js and star-tints.js.
// What app.js, the dialogs, the schedules, the task runner, the Overview and the other tabs give the
// sidebar are stand-ins that record what they were called with (`log`); a stand-in never declares a
// name that sidebar.js, session-list.js or search-results.js declares.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

process.env.TZ = 'UTC';

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages'),
  { loadPage } = require('../r18a/page-helpers');
const GOLDENS = path.join(__dirname, '__goldens__');
const { nodeText, rowName } = require('../r20b/project-page-log');
const { standForRowFacts } = require('./row-facts');

const PAGE = `<!doctype html><html><head><title>Axiboard</title></head><body>
<div id="sidebar">
  <div id="search-bar"><input id="search-input"></div>
  <div id="sidebar-content"></div>
</div>
<div id="main"><div id="terminals"></div></div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/** The scripts the page keeps real, in the tag order of index.html. */
const REAL = ['session-config.js', 'icons.js', 'utils.js', 'session-view-model.js', 'star-tints.js'];
/** The scripts R21 converts, in the tag order of index.html (search-results.js and session-list.js come before sidebar.js). */
const CONVERTED = ['search-results.js', 'session-list.js', 'sidebar.js'];

/** @param {string} name */
const legacyExists = (name) => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/** The title of a project's task button: its error, what runs, or what a press does. @param {import('./types').TaskBadge} task @param {number} count */
function taskTitle(task, count) {
  if (task.error) return task.error;
  if (count) return `${count} tasks running`;
  return task.hasFile ? 'Run project task' : 'Set up project tasks';
}

/** 'legacy' | 'converted': see the header. */
function mode() {
  if (!legacyExists('sidebar.js')) return 'converted';
  return process.env.R21_SESSIONS_CONVERTED === '1' ? 'converted' : 'legacy';
}

/** True while legacy sidebar.js is the code under test: the goldens are written then. */
const legacyMode = () => mode() === 'legacy';

/** The sessions' base time: the fake clock's start (2026-01-01T00:00:00Z). */
const NOW = Date.UTC(2026, 0, 1);
const iso = (/** @type {number} */ minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();
const DAY = 24 * 60;

/**
 * A session record.
 * @param {string} id
 * @param {Partial<import('./types').SidebarSession>} [more]
 * @returns {import('./types').SidebarSession}
 */
function makeSession(id, more = {}) {
  return { sessionId: id, name: `Session ${id}`, projectPath: '/demo/alpha', runtime: 'claude', modified: iso(10), messageCount: 4, ...more };
}

/**
 * A folder of the sidebar (what cachedProjects holds).
 * @param {string} projectPath
 * @param {(Omit<import('./types').SidebarSession, 'projectPath'> & { projectPath?: string })[]} [sessions]
 * @param {Record<string, unknown>} [more]
 * @returns {import('./types').SidebarFolder}
 */
function makeFolder(projectPath, sessions = [], more = {}) {
  return { projectPath, sessions: sessions.map((s) => ({ projectPath, ...s })), ...more };
}

/** Hash of the normalized svg, so a drawing that changes shows, without its path data in the golden. @param {typeof import('../index')} golden @param {Node} node */
function svgHash(golden, node) {
  const text = golden.normalizeHtml(node, { whitespace: 'collapse' });
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- SHA-1 only shortens a drawing for the golden file, so a change shows, and secures nothing
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);
}

/**
 * @typedef {object} SessionsPageOptions
 * @property {import('./types').SidebarFolder[]} [folders]  cachedProjects (what the tab lists; default none)
 * @property {import('./types').SidebarFolder[]} [allFolders]  cachedAllProjects (default: the same folders)
 * @property {Record<string, 'running' | 'busy' | 'attention' | 'ready' | 'stopped' | 'pending' | 'pending-exited'>} [states]  a state per session id
 * @property {string[]} [subagents]  sessions whose subagent works
 * @property {string | null} [active]  activeSessionId at load
 * @property {string[] | null} [search]  searchMatchIds at load (null: no search)
 * @property {string[] | null} [searchProjects]  searchMatchProjectPaths at load
 * @property {Partial<import('./types').ListPrefs>} [prefs]  sessionListPrefs (default: group by folders on)
 * @property {number} [visibleCount]  visibleSessionCount (default 10)
 * @property {number} [maxAgeDays]  sessionMaxAgeDays (default 3)
 * @property {Record<string, string>} [localStorage]
 * @property {Record<string, string>} [sessionStorage]
 * @property {Record<string, unknown>} [results]  canned window.api results
 * @property {Record<string, string>} [rootLabels]  projectRootLabel by folder path
 * @property {Record<string, string>} [folderModes]  projectFolderMode by folder path
 * @property {Record<string, import('./types').Schedule[]>} [schedules]  the folder schedules by path
 * @property {Record<string, { name: string }>} [owners]  the project a session belongs to (projectForSession)
 * @property {Record<string, number>} [memory]  bytes a session's processes use
 * @property {string[]} [dismissible]  sessions isDismissibleSession answers true for
 * @property {Record<string, string>} [launches]  launchChipHtml's text by session id
 * @property {Record<string, string[]>} [launchItems]  launchMenuItems' labels by session id
 * @property {Record<string, import('./types').TaskBadge>} [tasks]  runningTaskCount badge data by folder path ({ running, error, hasFile })
 * @property {boolean} [noGuards]  leave out the functions sidebar.js guards with typeof (projectRootLabel, projectFolderMode, ...)
 * @property {{ confirm?: boolean }} [dialogs]
 */

/**
 * The page.
 * @param {typeof import('../index')} golden testing/golden
 * @param {SessionsPageOptions} [opts]
 */
async function loadSessionsPage(golden, opts = {}) {
  const m = mode();
  /** @type {import('./types').SidebarFolder[]} */
  const folders = JSON.parse(JSON.stringify(opts.folders || []));
  /** @type {import('./types').SidebarFolder[]} */
  const allFolders = opts.allFolders ? JSON.parse(JSON.stringify(opts.allFolders)) : folders;

  // ---- the page's scripts ----
  const real = REAL.map((name) => `<script src="${name}"></script>`);
  // morphdom: only sidebar.js uses it, so the converted page does not load it.
  const tags = m === 'legacy' ? ['<script src="../node_modules/morphdom/dist/morphdom-umd.js"></script>', ...real] : [...real];
  /** @type {string[]} */
  const classic = [];
  if (m === 'legacy') {
    for (const name of CONVERTED) {
      if (legacyExists(name)) tags.push(`<script src="${name}"></script>`);
      else classic.push(name);
    }
  }
  const html = PAGE.replace('SCRIPTS', tags.join('\n'));

  /** @type {string[]} */
  const log = [];
  /** @type {(value: unknown) => value is unknown[]} */
  const isList = Array.isArray;
  /** What a stand-in logs of an argument. @param {unknown} v @returns {string} */
  const fmt = (v) => {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return 'fn';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v !== 'object') return String(v);
    /** @type {import('./types').Logged} */
    const o = v;
    if (typeof o.nodeType === 'number') return nodeText(o);
    if (isList(o)) return `[${o.map(fmt).join(', ')}]`;
    if (typeof o.sessionId === 'string' && 'modified' in o) return `session:${o.sessionId}`;
    if (typeof o.projectPath === 'string' && Array.isArray(o.sessions)) return `folder:${o.projectPath}`;
    const text = JSON.stringify(golden.cloneArg(o));
    return text.length > 240 ? `${text.slice(0, 240)}...` : text;
  };
  /** A recorder. @type {import('./types').Recorder} */
  const rec =
    (name, fn) =>
    (...args) => {
      log.push(`${name}(${args.map(fmt).join(', ')})`);
      return fn ? fn(...args) : undefined;
    };
  /** @type {import('../r18a/types').MenuItem[] | null} */
  let lastMenu = null;

  /** @type {import('./types').SidebarEnv<import('./types').SessionsWindow>} */
  const env = await loadPage({
    html,
    primitives: false,
    localStorage: opts.localStorage || {},
    sessionStorage: opts.sessionStorage || {},
    // The rows warn about a file two sessions changed (views/checks): none here.
    results: { getFileConflicts: () => Promise.resolve({}), ...opts.results },
    dialogs: opts.dialogs || {},
    beforeScripts: (/** @type {import('./types').SidebarEnv<import('./types').SessionsWindow>} */ page) => {
      const w = page.window;
      const doc = w.document;
      w.CSS = { escape: (/** @type {string} */ s) => String(s).replace(/(["\\\][.#:])/g, '\\$1') };
      w.Element.prototype.scrollIntoView = function () {
        log.push(`scrollIntoView ${fmt(this)}`);
      };

      // ---- state of app.js ----
      w.sidebarContent = doc.getElementById('sidebar-content');
      w.openSessions = new w.Map();
      w.activeSessionId = opts.active ?? null;
      w.activePtyIds = new w.Set();
      w.pendingSessions = new w.Map();
      w.sessionMap = new w.Map();
      w.sortedOrder = [];
      w.searchMatchIds = opts.search ? new w.Set(opts.search) : null;
      w.searchMatchProjectPaths = opts.searchProjects ? new w.Set(opts.searchProjects) : null;
      w.searchExcluded = { query: null, sessions: new w.Set(), projects: new w.Set() };
      w.sessionListPrefs = { status: 'all', pinned: 'all', order: 'recent', groupByFolders: true, ...(opts.prefs || {}) };
      w.visibleSessionCount = opts.visibleCount ?? 10;
      w.sessionMaxAgeDays = opts.maxAgeDays ?? 3;
      w.attentionSessions = new w.Set();
      w.responseReadySessions = new w.Set();
      w.sessionBusyState = new w.Map();
      w.sessionSubagentState = new w.Map();
      w.cachedProjects = JSON.parse(JSON.stringify(folders));
      for (const folder of w.cachedProjects) for (const s of folder.sessions) w.sessionMap.set(s.sessionId, s);
      // The two caches of app.js hold the same session objects.
      w.cachedAllProjects = opts.allFolders ? JSON.parse(JSON.stringify(allFolders)) : w.cachedProjects;
      for (const folder of w.cachedAllProjects) {
        folder.sessions = folder.sessions.map((s) => {
          const known = w.sessionMap.get(s.sessionId);
          if (known) return known;
          w.sessionMap.set(s.sessionId, s);
          return s;
        });
      }
      w.showArchived = false;
      w.activeTab = 'sessions';

      /** A session's state, set the way app.js's sets are. */
      w.__setState = (/** @type {string} */ id, /** @type {string | null} */ next) => {
        const live = next === 'running' || next === 'busy' || next === 'attention' || next === 'ready';
        if (live) w.activePtyIds.add(id);
        else w.activePtyIds.delete(id);
        if (next === 'busy') w.sessionBusyState.set(id, true);
        else w.sessionBusyState.delete(id);
        if (next === 'attention') w.attentionSessions.add(id);
        else w.attentionSessions.delete(id);
        if (next === 'ready') w.responseReadySessions.add(id);
        else w.responseReadySessions.delete(id);
        if (next === 'pending' || next === 'pending-exited') {
          w.pendingSessions.set(id, { exited: next === 'pending-exited' });
        } else w.pendingSessions.delete(id);
      };
      for (const [id, state] of Object.entries(opts.states || {})) w.__setState(id, state);
      for (const id of opts.subagents || []) w.sessionSubagentState.set(id, true);
      /** An open terminal for a session (the focus restore asks for it). */
      w.__openTerminal = (/** @type {string} */ id) => {
        const el = doc.createElement('div');
        w.openSessions.set(id, { terminal: { focus: () => log.push(`terminal.focus ${id}`) }, element: el });
      };

      // ---- app.js: slug state, refreshSidebar, the search exclusions, the unread marks ----
      w.getExpandedSlugs = () => {
        try {
          return new w.Set(JSON.parse(w.sessionStorage.getItem('expandedSlugs') || '[]'));
        } catch {
          return new w.Set();
        }
      };
      w.saveExpandedSlugs = () => {
        /** @type {string[]} */
        const expanded = [];
        doc.querySelectorAll('.slug-group:not(.collapsed)').forEach((g) => {
          if (g.id) expanded.push(g.id);
        });
        w.sessionStorage.setItem('expandedSlugs', JSON.stringify(expanded));
        log.push(`saveExpandedSlugs [${expanded.join(',')}]`);
      };
      w.refreshSidebar = (options = {}) => {
        const { resort = false, reason = 'project' } = options;
        log.push(`refreshSidebar({"resort":${resort},"reason":"${reason}"})`);
        const everyProject = w.searchMatchIds !== null || w.showArchived;
        let projects = everyProject ? w.cachedAllProjects : w.cachedProjects;
        if (w.searchMatchIds !== null) {
          projects = w.filterFoldersForSearch(projects, { matchIds: w.searchMatchIds, projectPaths: w.searchMatchProjectPaths, excluded: w.searchExcluded.sessions });
        }
        w.renderProjects(projects, resort);
      };
      w.leaveOutOfSearch = rec('leaveOutOfSearch', (/** @type {{ sessionId?: string }} */ ids) => {
        if (ids.sessionId) w.searchExcluded.sessions.add(ids.sessionId);
        w.refreshSidebar();
      });
      w.markUnread = rec('markUnread', (/** @type {string} */ id) => {
        w.responseReadySessions.add(id);
      });
      w.clearUnread = rec('clearUnread', (/** @type {string} */ id) => {
        w.responseReadySessions.delete(id);
      });
      w.loadProjects = rec('loadProjects', () => Promise.resolve());
      w.pollActiveSessions = rec('pollActiveSessions');
      w.forgetTerminalHistory = rec('forgetTerminalHistory');
      // The memory a live session uses (app.js paints it; the figure is a stand-in's text).
      w.sessionMemoryElement = (/** @type {string} */ id) => {
        const el = doc.createElement('span');
        el.className = 'session-ram';
        el.dataset.sessionId = id;
        el.hidden = true;
        return el;
      };
      w.paintSessionMemory = (el) => {
        const bytes = (opts.memory || {})[el.dataset.sessionId];
        const shown = bytes !== undefined && Number.isFinite(bytes) && bytes > 0;
        el.hidden = !shown;
        if (el.parentElement) el.parentElement.classList.toggle('has-ram', shown);
        if (!shown) {
          el.textContent = '';
          el.removeAttribute('title');
          return;
        }
        const text = `${Math.round(bytes / 1048576)} MB`;
        let level = bytes >= 1073741824 ? 'mid' : 'low';
        if (bytes >= 2147483648) level = 'high';
        el.className = `session-ram session-ram--${level}`;
        el.textContent = text;
        el.title = `Memory used by this session's processes: ${text}`;
      };

      // ---- the dialogs, the viewers and the menus the rows open ----
      w.selectSession = rec('selectSession');
      w.confirmAndStopSession = rec('confirmAndStopSession');
      w.showNewSessionPopover = rec('showNewSessionPopover');
      w.openSettingsViewer = rec('openSettingsViewer');
      w.showResumeSessionDialog = rec('showResumeSessionDialog');
      w.showJsonlViewer = rec('showJsonlViewer');
      w.showMovePopover = rec('showMovePopover');
      w.forkSession = rec('forkSession');
      w.showTaskPopover = rec('showTaskPopover');
      w.showFolderScheduleMenu = rec('showFolderScheduleMenu');
      w.dismissSession = rec('dismissSession');
      w.showContextMenu = (menu, at) => {
        const where = at && at.anchor ? `anchor ${fmt(at.anchor)}` : `at ${at && at.x},${at && at.y}`;
        log.push(`menu ${where} [${menu.map(rowName).join(' | ')}]`);
        lastMenu = menu;
      };
      w.isDismissibleSession = (/** @type {string} */ id) => (opts.dismissible || []).includes(id);
      standForRowFacts(w);
      w.currentLaunchIndex = () => ({ index: true });
      w.launchChipHtml = (session) => ((opts.launches || {})[session.sessionId] ? `<span class="launch-chip" data-launch="${(opts.launches || {})[session.sessionId]}">${(opts.launches || {})[session.sessionId]}</span>` : '');
      w.launchMenuItems = (session) => ((opts.launchItems || {})[session.sessionId] || []).map((/** @type {string} */ label) => ({ label, onClick: () => log.push(`launch item ${label}`) }));
      w.scheduleChipHtml = (session, options) => `<span class="sched-chip" data-compact="${!!(options && options.compact)}">${session.scheduleId}</span>`;
      if (!opts.noGuards) {
        w.projectRootLabel = (/** @type {string} */ p) => (opts.rootLabels || {})[p] || null;
        w.projectFolderMode = (/** @type {string} */ p) => (opts.folderModes || {})[p] || null;
        w.projectForSession = (s) => {
          const owner = (opts.owners || {})[s.sessionId];
          return owner ? { project: owner } : null;
        };
      }
      // The folder's schedules and tasks: the same elements the real ones give.
      w.schedulesForFolder = (/** @type {string} */ p) => (opts.schedules || {})[p] || [];
      w.decorateScheduleButton = (btn, schedules) => {
        const live = schedules.filter((s) => s.enabled).length;
        btn.classList.toggle('has-schedules', schedules.length > 0);
        btn.classList.toggle('all-off', schedules.length > 0 && live === 0);
        let badge = btn.querySelector('.schedule-count');
        if (schedules.length) {
          if (!badge) {
            badge = doc.createElement('span');
            badge.className = 'schedule-count';
            btn.appendChild(badge);
          }
          badge.textContent = String(schedules.length);
          btn.title = schedules.length === 1 ? '1 scheduled task' : `${schedules.length} scheduled tasks`;
        } else {
          if (badge) badge.remove();
          btn.title = 'New scheduled task';
        }
      };
      w.createProjectTaskButton = (project, worktree = false) => {
        const button = doc.createElement('button');
        button.className = `project-task-btn${worktree ? ' worktree-task-btn' : ''}`;
        button.dataset.projectPath = project.projectPath;
        const task = (opts.tasks || {})[project.projectPath] || {};
        button.innerHTML = '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.8a1 1 0 0 1 1.52-.85l8 5.2a1 1 0 0 1 0 1.7l-8 5.2A1 1 0 0 1 4 13.2V2.8Z"/></svg>\n    <span class="project-task-count"></span>';
        const count = task.running || 0;
        button.classList.toggle('running', count > 0);
        button.classList.toggle('error', !!task.error);
        const badge = button.querySelector('.project-task-count');
        badge.textContent = count ? String(count) : '';
        badge.style.display = count ? '' : 'none';
        button.title = taskTitle(task, count);
        return button;
      };

      // The converted code first, as islands-index.js runs before the page's scripts.
      if (m === 'converted') {
        const { r21IslandsScript } = require('../../r21-sessions-classic');
        w.eval(r21IslandsScript());
      } else {
        for (const name of classic) {
          const { legacyScript } = require('../../renderer-classic');
          w.eval(legacyScript(name));
        }
      }
    },
  });

  const w = env.window;
  const doc = env.window.document;
  env.fake.take();
  log.splice(0);
  env.dialogs.splice(0);

  /** The html of `selector`, each svg reduced to a hash of itself. @param {string} selector */
  const htmlOf = (selector) => {
    const node = doc.querySelector(selector);
    if (!node) return '';
    const copy = node.cloneNode(true);
    for (const svg of [...copy.querySelectorAll('svg')]) {
      const stand = doc.createElement('svg');
      stand.setAttribute('data-icon', svgHash(golden, svg));
      svg.replaceWith(stand);
    }
    return golden.normalizeHtml(copy, { skip: '' });
  };
  /** The html of the step before, per key: a step that draws the same says so. */
  /** @type {Map<string, string>} */ const lastHtml = new Map();
  /** @type {Record<string, string>} */
  let lastStorage = env.sessionStorage.dump();
  const storageChanges = () => {
    const now = env.sessionStorage.dump();
    /** @type {Record<string, unknown>} */
    const changed = {};
    for (const key of new Set([...Object.keys(now), ...Object.keys(lastStorage)])) {
      if (now[key] !== lastStorage[key]) changed[key] = now[key] ?? null;
    }
    lastStorage = now;
    return changed;
  };
  /** What the code under test keeps beside the html: the order it saved, the sessions a search showed. */
  /** @type {() => { sortedOrder: unknown, searchShown: string[], activeSessionId: string | null }} */
  const state = () =>
    JSON.parse(
      JSON.stringify({
        sortedOrder: w.eval('sortedOrder'),
        searchShown: w.eval('typeof sidebarSearchShown === "undefined" ? null : sidebarSearchShown').map((s) => s.sessionId),
        activeSessionId: w.activeSessionId,
      }),
    );
  /**
   * A step: the html of #sidebar-content, the window.api calls, the stand-ins' log, the dialogs,
   * the saved choices, the code's own state and the focus.
   * @param {string} label
   * @param {{ extra?: Record<string, unknown> }} [more]
   */
  const snap = (label, more = {}) => {
    const html = htmlOf('#sidebar-content');
    const same = lastHtml.get('html') === html;
    lastHtml.set('html', html);
    return {
      step: label,
      html: same ? '= the html of the step before' : html,
      calls: env.fake.take(),
      log: log.splice(0),
      dialogs: env.dialogs.splice(0),
      storage: storageChanges(),
      ...state(),
      focus: doc.activeElement === doc.body ? 'body' : fmt(doc.activeElement),
      ...(more.extra || {}),
    };
  };

  /** The items of the last menu showContextMenu was given. */
  const menu = () => lastMenu;
  /**
   * Chooses an item of the last menu as a click does, then lets promises settle.
   * @param {string} label
   */
  const menuClick = async (label) => {
    const item = (lastMenu || []).find((i) => i.label === label);
    if (!item) throw new Error(`sessions page: no menu item "${label}" in ${JSON.stringify((lastMenu || []).map((i) => i.label || i.head || '-'))}`);
    const out = item.onClick();
    await env.settle();
    return out;
  };
  /** Renders as app.js does: refreshSidebar. @param {{ resort?: boolean }} [options] */
  const refresh = async (options) => {
    await env.run((win) => win.refreshSidebar(options));
  };
  /** A page function, called by its bare name. @param {string} code */
  const run = async (code) => env.run((win) => win.eval(code));
  /** The session by id, as the page holds it. @param {string} id */
  const session = (id) => w.sessionMap.get(id);

  return { env, w, doc, log, snap, menu, menuClick, refresh, run, session, htmlOf, fmt, legacy: legacyMode(), mode: m, folders: w.cachedProjects };
}

module.exports = { loadSessionsPage, legacyMode, mode, makeSession, makeFolder, iso, NOW, DAY, GOLDENS, legacyExists, LEGACY_DIR, svgHash };
