// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A jsdom page for the project page shell (R20b): the main area for a project (which view to
// show, working mode, folder git state, the Overview page and its tab bar, the project window,
// track cards, Plan and Todos, the side cards, Settings, the Move popover) as legacy
// projects-view.js (from "Main area: which project view to show" to the end) and
// project-window.js give it, and as the TypeScript modules under views/project-page/ give it
// once those scripts are gone. Driven through the page's globals and DOM events only, so the
// same scenarios (scenarios.js) run before and after the conversion (test/project-page-golden.test.js).
//
// THREE MODES, chosen here:
//  a) legacy (default while legacy/projects-view.js exists): project-window.js and projects-view.js
//     are loaded as classic scripts, in the tag order of index.html, after R20a's island.
//  b) mixed (env R20B_CONVERTED=1 while the legacy file exists): R20b's island runs right after
//     R20a's; project-window.js is loaded only when PROJECT_WINDOW is not on window yet, and
//     projects-view.js with every top-level declaration whose name already is on window taken
//     out (functions, consts and lets, the two window.api.on... listener blocks when
//     reloadPlanAndRender exists, the ResizeObserver block when syncWorkingHeaderHeight exists).
//     The converted halves can be checked one at a time: the part not converted yet still runs
//     from the legacy file.
//  c) converted (legacy/projects-view.js gone): R20b's island only.
//
// The page is index-like: the sidebar's #projects-content, #main with #placeholder, #project-viewer,
// #jsonl-viewer, #terminal-area, #terminal-header and #terminals. R20a's island (projectsUi, PICONS,
// the project tree helpers, buildSessionRow, the status dots, the session launches, the project
// list's functions) runs for real; legacy utils.js, icons.js, plan-parser.js and snooze.js too.
// What app.js, the dialogs, flows, schedules, the task runner, the Files, Git, Knowledge and Env
// tabs, the Sessions tab and the Overview give the page are stand-ins that record what they were
// called with (`log`): a stand-in never declares a name that projects-view.js or project-window.js
// declares. The project list (renderProjectList, refreshProjectDrawer(s)...) and the menus' item
// builders are stand-ins too, so these goldens do not follow R20a's own rendering.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

process.env.TZ = 'UTC';

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');
const GOLDENS = path.join(__dirname, '__goldens__');

const PAGE = `<!doctype html><html><head><title>Axiboard</title></head><body>
<div id="app-container">
<div id="sidebar">
  <div id="sidebar-tabs"><button class="sidebar-tab" data-tab="projects"></button><button class="sidebar-tab active" data-tab="sessions"></button></div>
  <div id="sidebar-content"></div><div id="projects-content" style="display:none;"></div>
</div>
<div id="main">
  <div id="placeholder"><p>Select a session from the sidebar to begin.</p></div>
  <div id="project-viewer" style="display:none;"></div>
  <div id="jsonl-viewer" style="display:none;"></div>
  <div id="terminal-area">
    <div id="terminal-header" style="display:none;"><span id="terminal-header-id"></span></div>
    <div id="terminals"></div>
  </div>
</div>
</div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/** The scripts the page keeps real, in the tag order of index.html. */
const REAL = ['session-config.js', 'icons.js', 'utils.js', 'plan-parser.js', 'snooze.js'];

/** @param {string} name */
const legacyExists = name => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/** 'legacy' | 'mixed' | 'converted': see the header. */
function mode() {
  if (!legacyExists('projects-view.js')) return 'converted';
  return process.env.R20B_CONVERTED === '1' ? 'mixed' : 'legacy';
}

/** True while legacy projects-view.js is the code under test with no conversion mixed in: the goldens are written then. */
const legacyMode = () => mode() === 'legacy';

/** @param {string} code */
const inline = code => `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;

/**
 * projects-view.js (from "Main area" to the end) for the mixed mode: every top-level declaration
 * whose name `exists` says is already on window is blanked out (spaces, so the line numbers stay).
 * @param {string} source
 * @param {(name: string) => boolean} exists
 */
function withoutConverted(source, exists) {
  const ts = require('typescript');
  const sf = ts.createSourceFile('projects-view.js', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  /** @type {Array<[number, number]>} */
  const cuts = [];
  const planStripped = exists('reloadPlanAndRender');
  for (const st of sf.statements) {
    const text = st.getText(sf);
    let drop = false;
    if (ts.isFunctionDeclaration(st) && st.name) drop = exists(st.name.text);
    else if (ts.isVariableStatement(st)) {
      const names = st.declarationList.declarations.flatMap(d => (ts.isIdentifier(d.name) ? [d.name.text] : []));
      drop = names.length > 0 && names.every(exists);
    } else if (ts.isExpressionStatement(st)) {
      drop = planStripped && /^window\.api\.on(ProjectPlanChanged|ProjectNoteChanged)\?\.\(/.test(text);
    } else if (ts.isIfStatement(st)) {
      drop = exists('syncWorkingHeaderHeight') && /new ResizeObserver/.test(text);
    }
    if (drop) cuts.push([st.getFullStart(), st.getEnd()]);
  }
  let out = '';
  let at = 0;
  for (const [from, to] of cuts) {
    out += source.slice(at, from) + source.slice(from, to).replace(/[^\n]/g, ' ');
    at = to;
  }
  return out + source.slice(at);
}

/** The sessions' base time: the fake clock's start (2026-01-01T00:00:00Z). */
const NOW = Date.UTC(2026, 0, 1);
const iso = (/** @type {number} */ minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();

/**
 * A session record.
 * @param {string} id
 * @param {Record<string, unknown>} [more]
 */
function makeSession(id, more = {}) {
  return { sessionId: id, name: `Session ${id}`, projectPath: '/demo/alpha', runtime: 'claude', modified: iso(10), messageCount: 4, ...more };
}

/**
 * A project of the tree.
 * @param {string} id
 * @param {Record<string, any>} [more]
 */
function makeProject(id, more = {}) {
  const root = more.root || `/demo/${id}`;
  return {
    id, name: `Project ${id}`, slug: `project-${id}`, root, status: 'active', hasNote: false, sharedBranch: true, branchName: '',
    defaultCwd: null, icon: null, iconUrl: null, folders: [], tracks: [], sessions: [], addedFiles: [], addedFilesPath: `${root}/added-files`,
    ...more,
  };
}

/** Hash of the normalized svg, so a drawing that changes shows, without its path data in the golden. @param {any} golden @param {any} node */
function svgHash(golden, node) {
  const text = golden.normalizeHtml(node, { whitespace: 'collapse' });
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);
}

/** @typedef {'running' | 'busy' | 'attention' | 'ready' | 'stopped'} SessionState */

/**
 * @typedef {object} ProjectPageOptions
 * @property {any[]} [projects]  the project tree (default: one project "alpha" with no sessions)
 * @property {Record<string, SessionState>} [states]  a state per session id; a session with one has an open terminal (stopped: closed)
 * @property {string} [selected]  the selected project's id at load (projectsUi.selectedProjectId)
 * @property {string} [activeTab]  app.js's activeTab at load (default 'projects')
 * @property {{ projectId: string, tab?: string, compare?: object | string, file?: object | string }} [window]  a project window: the query of the URL
 * @property {Record<string, string>} [localStorage]  saved choices
 * @property {Record<string, Record<string, string>>} [files]  per project id: the contents of CLAUDE.md, plan.md, plan-tracker.md, todos.md
 * @property {Record<string, any>} [plan]  per project id: getProjectPlan's result
 * @property {Record<string, any>} [git]  per project id: getProjectGitStatus's result (or a function (id, options))
 * @property {Record<string, any>} [recent]  per project id: listRecentProjectFiles's result
 * @property {Record<string, unknown>} [results]  more canned window.api results (a function gets the call's arguments)
 * @property {number} [visibleCount]  app.js's visibleSessionCount (default 10)
 * @property {boolean} [keepLoad]  keep what the scripts called while loading in the first snapshot (default: dropped)
 * @property {boolean} [separateTrees]  cachedProjectTreeAll is a copy of the tree, not the same object
 * @property {boolean} [tabsOverflow]  the project page's tab bar is wider than its box (800 of 1000 px)
 * @property {Record<string, unknown>} [extra]  more globals, set before any script
 * @property {{ confirm?: boolean, prompt?: string | null }} [dialogs]
 */

/** The harnesses getHarnesses answers. */
const HARNESSES = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];

/** A plan result as get-project-plan gives it. @param {string} root @param {Record<string, any>} [more] */
function planResult(root, more = {}) {
  return {
    ok: true,
    plan: { phases: [], done: 0, total: 0, next: null },
    todos: [], links: [], trackerPath: `${root}/plan-tracker.md`, planPath: `${root}/plan.md`, todosPath: `${root}/todos.md`, hasPlan: false,
    ...more,
  };
}

/**
 * The page.
 * @param {any} golden testing/golden
 * @param {ProjectPageOptions} [opts]
 */
async function loadProjectPage(golden, opts = {}) {
  const { r20aIslandsScript } = require('../../r20a-islands-classic');
  const { r20bIslandsScript } = require('../../r20b-islands-classic');
  const m = mode();
  const projects = JSON.parse(JSON.stringify(opts.projects || [makeProject('p1', { name: 'Alpha' })]));
  const visibleCount = opts.visibleCount ?? 10;

  // ---- the page's scripts ----
  // islands-index.js is not built here: its tag makes the harness run the RF2 primitives (showContextMenu,
  // bindScrollingTabs...). projects-view.js and project-window.js run through __loadPageScript (below) so the
  // mixed mode can leave out what the island published; the other scripts are the real ones.
  const tags = ['<script src="islands-index.js"></script>', ...REAL.map(name => `<script src="${name}"></script>`),
    '<script>__loadPageScript("project-window.js")</script>', '<script>__loadPageScript("projects-view.js")</script>'];
  const query = new URLSearchParams();
  if (opts.window) {
    query.set('projectWindow', opts.window.projectId);
    if (opts.window.tab) query.set('tab', opts.window.tab);
    for (const key of /** @type {const} */ (['compare', 'file'])) {
      const value = opts.window[key];
      if (value !== undefined) query.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
  }
  const url = `http://localhost/index.html${query.toString() ? `?${query}` : ''}`;
  const html = PAGE.replace('SCRIPTS', tags.join('\n'));

  /** @type {string[]} */
  const log = [];
  /** What a stand-in logs of an argument. @param {unknown} v @returns {string} */
  const fmt = v => {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return 'fn';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v !== 'object') return String(v);
    const o = /** @type {any} */ (v);
    if (typeof o.nodeType === 'number') {
      return o.nodeType === 1 ? `<${o.localName}${o.id ? '#' + o.id : ''}${o.className && typeof o.className === 'string' ? '.' + o.className.trim().split(/\s+/).join('.') : ''}>` : `#${o.nodeName}`;
    }
    if (Array.isArray(o)) return `[${o.map(fmt).join(', ')}]`;
    if (typeof o.sessionId === 'string' && 'projectPath' in o) return `session:${o.sessionId}`;
    if ('root' in o && 'tracks' in o) return `project:${o.id}`;
    if (typeof o.id === 'string' && 'sessions' in o && !('root' in o)) return `track:${o.id}`;
    const text = JSON.stringify(golden.cloneArg(o));
    return text.length > 240 ? `${text.slice(0, 240)}...` : text;
  };
  /** A recorder. @param {string} name @param {(...args: any[]) => any} [fn] */
  const rec = (name, fn) => (/** @type {any[]} */ ...args) => {
    log.push(`${name}(${args.map(fmt).join(', ')})`);
    return fn ? fn(...args) : undefined;
  };

  const files = opts.files || {};
  const results = {
    getHarnesses: () => Promise.resolve(HARNESSES),
    readMemory: (/** @type {string} */ file) => {
      const project = projects.find((/** @type {any} */ p) => file.startsWith(`${p.root}/`));
      const content = project && files[project.id] ? files[project.id][file.slice(project.root.length + 1)] : undefined;
      return Promise.resolve(content === undefined ? '' : content);
    },
    getProjectGitStatus: (/** @type {string} */ id, /** @type {any} */ options) => {
      const git = opts.git && opts.git[id];
      return Promise.resolve(typeof git === 'function' ? git(id, options) : (git ?? { ok: false }));
    },
    // The plan's text (plan.md of the files above), as the database gives it since 1.5.
    getPlanText: (/** @type {string} */ id) => {
      const project = projects.find((/** @type {any} */ p) => p.id === id);
      const body = project && files[project.id] ? files[project.id]['plan.md'] : undefined;
      return Promise.resolve({ ok: true, body: body ?? '', revision: 1, readOnly: false, straggler: null });
    },
    getProjectPlan: (/** @type {string} */ id) => {
      const project = projects.find((/** @type {any} */ p) => p.id === id);
      const given = opts.plan && opts.plan[id];
      return Promise.resolve(typeof given === 'function' ? given(id) : (given ?? planResult(project ? project.root : '/demo/none')));
    },
    listRecentProjectFiles: (/** @type {string} */ id) => {
      const given = opts.recent && opts.recent[id];
      return Promise.resolve(typeof given === 'function' ? given(id) : (given ?? { ok: true, files: [] }));
    },
    switchProjectWindowTab: () => Promise.resolve({ switched: true }),
    setProjectIcon: (/** @type {string} */ id, /** @type {string | null} */ png) => Promise.resolve({ ok: true, project: { id, icon: png ? 'icon.png' : null, iconUrl: png ? `file:///demo/icons/${id}.png` : null } }),
    getPathForFile: (/** @type {any} */ file) => file.path || '',
    ...(opts.results || {}),
  };

  /** What the scenarios change in the page's geometry. */
  const geometry = { header: 0, tabsWidth: opts.tabsOverflow ? 800 : 0, tabWidth: 100 };
  /** @type {Array<{ callback: Function, targets: any[] }>} */
  const observers = [];
  /** @type {any[] | null} */
  let lastMenu = null;
  /** @type {Map<string, string>} */
  const tabModes = new Map();
  /** @type {Map<string, any>} */
  const filesStates = new Map();
  /** @type {Map<string, any>} */
  const filesUis = new Map();
  let launched = 0;

  const env = await golden.loadLegacy({
    html,
    url,
    primitives: true,
    localStorage: opts.localStorage || {},
    results,
    dialogs: opts.dialogs,
    beforeScripts: (/** @type {any} */ page) => {
      const w = page.window;
      const doc = w.document;
      const proto = w.HTMLElement.prototype;
      const context = page.dom.getInternalVMContext();

      /** projects-view.js and project-window.js: the legacy file as it is, or (mixed) without what the island published. */
      w.__loadPageScript = (/** @type {string} */ name) => {
        const file = legacyOrClassic(LEGACY_DIR, name);
        if (!fs.existsSync(file)) return;
        const exists = (/** @type {string} */ n) => n in w;
        let source = fs.readFileSync(file, 'utf8');
        if (name === 'project-window.js' && m !== 'legacy' && 'PROJECT_WINDOW' in w) return;
        if (name === 'projects-view.js' && m === 'mixed') source = withoutConverted(source, exists);
        new vm.Script(source, { filename: file }).runInContext(context);
      };

      // ---- geometry: jsdom has none ----
      const zero = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 };
      const rectOf = (/** @type {number} */ left, /** @type {number} */ top, /** @type {number} */ width, /** @type {number} */ height) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
      proto.getBoundingClientRect = function () {
        if (this.id === 'project-viewer') return rectOf(0, 0, 1000, geometry.header);
        if (geometry.tabsWidth && this.classList.contains('ws-tabs')) return rectOf(0, 0, geometry.tabsWidth, 40);
        if (geometry.tabsWidth && this.classList.contains('ws-tab-group') && this.parentElement && this.parentElement.classList.contains('ws-tabs')) {
          const index = [...this.parentElement.children].indexOf(this);
          return rectOf(index * geometry.tabWidth - this.parentElement.scrollLeft, 0, geometry.tabWidth, 40);
        }
        return { ...zero };
      };
      Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return geometry.tabsWidth && this.classList.contains('ws-tabs') ? geometry.tabsWidth : 0; } });
      Object.defineProperty(proto, 'scrollWidth', { configurable: true, get() { return geometry.tabsWidth && this.classList.contains('ws-tabs') ? this.children.length * geometry.tabWidth : 0; } });
      w.Element.prototype.scrollBy = function (/** @type {any} */ options) { log.push(`scrollBy ${fmt(this)} ${JSON.stringify(options)}`); this.scrollLeft += options.left || 0; };
      w.Element.prototype.scrollIntoView = function (/** @type {any} */ options) { log.push(`scrollIntoView ${fmt(this)} ${JSON.stringify(options || null)}`); };
      w.addEventListener('resize', () => log.push('window resize'));
      w.CSS = { escape: (/** @type {string} */ s) => String(s).replace(/(["\\\]\[.#:])/g, '\\$1') };
      w.ResizeObserver = class {
        /** @param {Function} callback */
        constructor(callback) { this.entry = { callback, targets: /** @type {any[]} */ ([]) }; observers.push(this.entry); }
        /** @param {any} target */
        observe(target) { this.entry.targets.push(target); }
        unobserve() {} disconnect() { this.entry.targets.length = 0; } takeRecords() { return []; }
      };

      // ---- state of app.js and its neighbours ----
      w.sessionMap = new w.Map();
      w.openSessions = new w.Map();
      w.activePtyIds = new w.Set();
      w.attentionSessions = new w.Set();
      w.responseReadySessions = new w.Set();
      w.sessionBusyState = new w.Map();
      w.sessionSubagentState = new w.Map();
      w.pendingSessions = new w.Map();
      w.tasksByPath = new w.Map();
      w.showArchived = false;
      w.searchMatchIds = null;
      w.searchInput = { value: '' };
      w.searchExcluded = { sessions: new w.Set(), projects: new w.Set() };
      w.cachedProjectTree = { projects };
      w.cachedProjectTreeAll = opts.separateTrees ? { projects: JSON.parse(JSON.stringify(projects)) } : w.cachedProjectTree;
      w.cachedProjects = [];
      w.cachedAllProjects = [];
      w.sessionMaxAgeDays = 365;
      w.visibleSessionCount = visibleCount;
      w.activeSessionId = null;
      w.activeTab = opts.activeTab || 'projects';
      w.activeTaskView = null;
      w.gridViewActive = false;
      w.isMac = true;
      w.projectsContent = doc.getElementById('projects-content');
      w.placeholder = doc.getElementById('placeholder');
      w.terminalArea = doc.getElementById('terminal-area');
      w.terminalHeader = doc.getElementById('terminal-header');
      w.terminalsEl = doc.getElementById('terminals');
      w.jsonlViewer = doc.getElementById('jsonl-viewer');
      w.FILES_LIST_TTL_MS = 10000;
      w.sessionEventTime = (/** @type {any} */ s) => Date.parse(s.modified);

      /** The terminal of a session, as createTerminalEntry leaves it in #terminals. */
      const openTerminal = (/** @type {any} */ session, /** @type {boolean} */ closed) => {
        const element = doc.createElement('div');
        element.className = 'terminal-container';
        element.dataset.sessionId = session.sessionId;
        doc.getElementById('terminals').appendChild(element);
        w.openSessions.set(session.sessionId, { session, element, closed, terminal: { focus: () => log.push(`focus ${session.sessionId}`) } });
      };
      /** A session's state, set the way app.js's sets are. */
      w.__setState = (/** @type {string} */ id, /** @type {SessionState | null} */ next) => {
        const live = next !== null && next !== 'stopped';
        if (live) w.activePtyIds.add(id); else w.activePtyIds.delete(id);
        if (next === 'busy') w.sessionBusyState.set(id, true); else w.sessionBusyState.delete(id);
        if (next === 'attention') w.attentionSessions.add(id); else w.attentionSessions.delete(id);
        if (next === 'ready') w.responseReadySessions.add(id); else w.responseReadySessions.delete(id);
        const entry = w.openSessions.get(id);
        if (entry) entry.closed = next === 'stopped';
      };
      for (const project of projects) {
        for (const session of [...project.sessions, ...project.tracks.flatMap((/** @type {any} */ t) => t.sessions)]) {
          w.sessionMap.set(session.sessionId, session);
          const state = (opts.states || {})[session.sessionId];
          if (state) { openTerminal(session, state === 'stopped'); w.__setState(session.sessionId, state); }
        }
      }
      /** A session that arrives later: its record in the project (or a track) and, with a state, its terminal. */
      w.__addSession = (/** @type {string} */ projectId, /** @type {any} */ session, /** @type {SessionState | undefined} */ state, /** @type {string | null} */ trackId = null) => {
        const project = projects.find((/** @type {any} */ p) => p.id === projectId);
        const track = trackId ? project.tracks.find((/** @type {any} */ t) => t.id === trackId) : null;
        (track || project).sessions.unshift(session);
        w.sessionMap.set(session.sessionId, session);
        if (state) { openTerminal(session, state === 'stopped'); w.__setState(session.sessionId, state); }
      };

      // ---- what the Overview, the Sessions tab, app.js and the flows give the page: stand-ins that record ----
      w.__overviewOpen = false;
      w.__overviewScope = null;
      w.closeSessionOverview = rec('closeSessionOverview');
      w.isSessionOverviewOpen = () => w.__overviewOpen;
      w.overviewProjectScope = () => w.__overviewScope;
      w.sessionsTabMode = (/** @type {any} */ project) => tabModes.get(project.id) || 'terminal';
      w.setSessionsTabMode = rec('setSessionsTabMode', (/** @type {any} */ project, /** @type {string} */ tabMode) => { tabModes.set(project.id, tabMode); });
      w.showProjectCards = rec('showProjectCards');
      w.showProjectChat = rec('showProjectChat');
      w.showProjectTerminal = rec('showProjectTerminal');
      w.syncSessionsBar = rec('syncSessionsBar');
      w.projectHasOpenSessions = (/** @type {any} */ project) => [...project.sessions, ...project.tracks.flatMap((/** @type {any} */ t) => t.sessions)].some((/** @type {any} */ s) => w.openSessions.has(s.sessionId));
      w.stoppedSessionShown = (/** @type {string} */ id) => !!(w.__stoppedShown && w.__stoppedShown.has(id));
      w.showStoppedSession = rec('showStoppedSession');
      w.hideAllViewers = rec('hideAllViewers');
      w.fitAndScroll = rec('fitAndScroll', (/** @type {any} */ entry) => { log.push(`  fitted ${entry.session.sessionId}`); });
      w.showSession = rec('showSession', (/** @type {string} */ id) => { if (id) w.activeSessionId = id; });
      w.selectSession = rec('selectSession');
      w.openSession = rec('openSession');
      w.openRawTerminalSession = rec('openRawTerminalSession');
      w.loadProjects = rec('loadProjects', () => Promise.resolve());
      w.launchNewSession = rec('launchNewSession', async () => { launched++; return `N${launched}`; });
      w.resolveDefaultSessionOptions = async (/** @type {any} */ target) => { log.push(`resolveDefaultSessionOptions(${fmt(target)})`); return { model: 'sonnet' }; };
      w.isProjectSnoozed = (/** @type {any} */ p) => !!p.snoozedUntil && w.Date.parse(p.snoozedUntil) > w.Date.now();
      w.noteScreen = rec('noteScreen');
      w.isSessionRunning = (/** @type {string} */ id) => w.activePtyIds.has(id);
      w.sessionStarColor = () => '#cc9900';
      w.starIconSvg = (/** @type {boolean} */ filled) => `<i data-star="${filled}"></i>`;
      w.toggleSessionStar = rec('toggleSessionStar');
      w.sessionMemoryElement = (/** @type {string} */ id) => { const el = doc.createElement('span'); el.dataset.memory = id; return el; };
      w.paintSessionMemory = () => {};
      w.forgetTerminalHistory = rec('forgetTerminalHistory');
      w.dismissSession = rec('dismissSession');
      w.pollActiveSessions = rec('pollActiveSessions');
      w.openFileInWindow = rec('openFileInWindow');
      w.projectWokeAt = () => null;
      w.projectSnoozedKey = () => '';
      w.showTaskPopover = rec('showTaskPopover');
      w.showProjectScheduleMenu = rec('showProjectScheduleMenu');
      w.openProjectNote = rec('openProjectNote');
      w.promptNewTrack = rec('promptNewTrack');
      w.removeProjectFlow = rec('removeProjectFlow');
      w.toggleProjectDone = rec('toggleProjectDone');
      w.wakeProject = rec('wakeProject');
      w.toggleTrackDone = rec('toggleTrackDone', (/** @type {any} */ project, /** @type {any} */ track, /** @type {Function} */ patch) => patch({ status: track.status === 'done' ? 'active' : 'done' }));
      w.deleteTrackFlow = rec('deleteTrackFlow');
      w.detachFolderFlow = rec('detachFolderFlow');
      w.drawWithFilesViewFromMain = rec('drawWithFilesViewFromMain', (/** @type {any} */ project, /** @type {Function} */ draw) => draw());
      w.leaveFilesViewForWindow = rec('leaveFilesViewForWindow');
      w.setupWindowPin = rec('setupWindowPin');
      w.pickProjectIconFile = async () => { log.push('pickProjectIconFile()'); return w.__pickedIcon === undefined ? null : w.__pickedIcon; };
      w.makeProjectIcon = async (/** @type {any} */ file) => { log.push(`makeProjectIcon(${fmt(file)})`); if (w.__iconError) throw new Error(w.__iconError); return `PNG:${file}`; };
      w.projectStatusChip = (/** @type {any} */ p) => (p.status && p.status !== 'active' ? `<span class="proj-status-chip" data-status="${p.status}"></span>` : '');
      w.repoWebLinkHtml = (/** @type {string} */ p) => `<span class="repo-web" data-repo="${p}"></span>`;
      w.bindRepoWebLinks = rec('bindRepoWebLinks');
      w.projectGitView = () => w.__gitView || 'changes';
      w.applyWorktreeSessionCounts = rec('applyWorktreeSessionCounts');
      // The hosted tabs: each draws a marker into the body and logs the call.
      const hosted = (/** @type {string} */ name, /** @type {string} */ tab) => rec(name, (/** @type {any} */ project, /** @type {any} */ body) => {
        body.innerHTML = `<div class="hosted-tab" data-hosted="${tab}" data-project="${project.id}"></div>`;
      });
      w.renderFilesTab = rec('renderFilesTab', (/** @type {any} */ project, /** @type {any} */ body) => {
        const root = (filesUis.get(project.id) || {}).root;
        const state = filesStates.get(`${project.id}:${root}`);
        body.innerHTML = `<div class="hosted-tab" data-hosted="files" data-project="${project.id}" data-selected="${state ? state.selected : ''}" data-expanded="${state ? [...state.expanded].sort().join(',') : ''}"></div>`;
      });
      w.renderProjectGitWorkspace = hosted('renderProjectGitWorkspace', 'git');
      w.renderKnowledgeTab = hosted('renderKnowledgeTab', 'knowledge');
      w.renderEnvTab = hosted('renderEnvTab', 'env');
      w.renderNoteWindow = hosted('renderNoteWindow', 'note');
      w.gitGraphRenderCompareView = rec('gitGraphRenderCompareView', (/** @type {any} */ body) => { body.innerHTML = '<div class="hosted-tab" data-hosted="compare"></div>'; });
      w.gitGraphRenderFileWindow = rec('gitGraphRenderFileWindow', (/** @type {any} */ body) => { body.innerHTML = '<div class="hosted-tab" data-hosted="file"></div>'; });
      w.knRenderSideCard = rec('knRenderSideCard', () => Promise.resolve());
      w.renderProjectLanguageServers = rec('renderProjectLanguageServers');
      w.filesUi = (/** @type {any} */ project) => { if (!filesUis.has(project.id)) filesUis.set(project.id, { root: null }); return filesUis.get(project.id); };
      w.filesState = (/** @type {any} */ project, /** @type {string} */ root) => {
        const key = `${project.id}:${root}`;
        if (!filesStates.has(key)) filesStates.set(key, { selected: null, expanded: new w.Set(), cache: { clear: () => log.push('filesState.cache.clear()') } });
        return filesStates.get(key);
      };
      Object.assign(w, opts.extra || {});

      // R20a's island: projectsUi, PICONS, the project tree helpers, buildSessionRow, the status dots, the session
      // launches and the project list's functions. Then what replaces some of those (the list is drawn elsewhere
      // and its menus have goldens of their own): stand-ins that record.
      w.eval(r20aIslandsScript());
      w.showContextMenu = (/** @type {any[]} */ menu, /** @type {any} */ at) => {
        const where = at && at.anchor ? `anchor ${fmt(at.anchor)}` : `at ${at && at.x},${at && at.y}`;
        const text = (/** @type {any} */ item) => (item.sep ? '-' : item.head ? `# ${item.head}`
          : `${item.label}${item.hint ? ` (${item.hint})` : ''}${item.icon ? ' *' : ''}${item.disabled ? ' [disabled]' : ''}${item.submenu ? ` > [${item.submenu.map(text).join(' | ')}]` : ''}`);
        log.push(`menu ${where} [${menu.map(text).join(' | ')}]`);
        lastMenu = menu;
      };
      w.renderProjectList = rec('renderProjectList');
      w.refreshProjectCounts = rec('refreshProjectCounts');
      w.refreshProjectDrawers = rec('refreshProjectDrawers');
      w.setSessionGroupMode = rec('setSessionGroupMode', (/** @type {string} */ groupMode) => { w.projectsUi.groupMode = groupMode; });
      w.refreshProjectDrawer = rec('refreshProjectDrawer', (/** @type {string} */ id) => {
        // A drawer with a group per Track and a row per session, as the real one lays them out.
        const project = projects.find((/** @type {any} */ p) => p.id === id);
        let drawer = doc.getElementById(`proj-drawer-${id}`);
        if (!drawer) { drawer = doc.createElement('div'); drawer.id = `proj-drawer-${id}`; w.projectsContent.appendChild(drawer); }
        if (!project) return;
        drawer.replaceChildren();
        for (const group of w.groupSessions(project, w.paneGroupMode(project))) {
          const sec = doc.createElement('div');
          sec.className = 'pane-sec';
          sec.dataset.group = group.key;
          drawer.appendChild(sec);
          for (const s of group.sessions.slice(0, group.unlimited ? undefined : 8)) {
            const row = doc.createElement('div');
            row.className = 'pane-session';
            row.dataset.sessionId = s.sessionId;
            drawer.appendChild(row);
          }
        }
      });
      const items = (/** @type {string} */ name, /** @type {(...a: any[]) => string[]} */ labels) => rec(name, (/** @type {any[]} */ ...a) => labels(...a).map(label => ({ label, onClick: () => log.push(`${name} -> ${label}`) })));
      w.projectMenuItems = items('projectMenuItems', (/** @type {any} */ p, /** @type {any} */ o) => [`Project menu${o && o.fromPage ? ' (page)' : ''}`, `Rename ${p.name}`]);
      w.trackMenuItems = items('trackMenuItems', (/** @type {any} */ p, /** @type {any} */ t) => [t ? `Track menu ${t.name}` : 'General menu', 'Rename track']);
      w.sessionMoveItems = items('sessionMoveItems', (/** @type {any} */ s) => (w.__moveTargets === undefined ? [`Move ${s.sessionId} to Alpha`, `Move ${s.sessionId} to Beta`] : w.__moveTargets));
      w.sessionMenuItems = items('sessionMenuItems', (/** @type {any} */ s) => [`Rename ${s.sessionId}`, 'Star session']);
      w.sessionWindowMenuItems = items('sessionWindowMenuItems', (/** @type {any} */ s) => [`Open ${s.sessionId} in a window`]);
      w.showNewSessionMenu = rec('showNewSessionMenu');
      w.attachFolderAsk = rec('attachFolderAsk');
      w.launchFromTrack = rec('launchFromTrack');
      // R20b's island, in the modes that have it.
      if (m !== 'legacy') w.eval(r20bIslandsScript());
    },
  });

  const w = env.window;
  const doc = env.document;
  if (!opts.keepLoad) {
    env.fake.take();
    log.splice(0);
    env.dialogs.splice(0);
  }

  /** The html of `selector`, each svg reduced to a hash of itself (the icons are many and long, and a change of one still shows). @param {string} selector */
  const htmlOf = selector => {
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
  /** The saved choices that changed since the step before. */
  let lastStorage = env.localStorage.dump();
  const storageChanges = () => {
    const now = env.localStorage.dump();
    /** @type {Record<string, unknown>} */
    const changed = {};
    for (const key of new Set([...Object.keys(now), ...Object.keys(lastStorage)])) {
      if (now[key] === lastStorage[key]) continue;
      let value = now[key] ?? null;
      try { if (value !== null) value = JSON.parse(value); } catch { /* text */ }
      changed[key] = value;
    }
    lastStorage = now;
    return changed;
  };
  /** The html of the step before, per key: a step that draws the same says so. */
  const lastHtml = new Map();
  /** What the shared state says, beside the HTML: the selection, the working layout, the selected project's tab and session. */
  const uiState = () => {
    const ui = w.projectsUi;
    const sel = ui.selectedProjectId;
    const nav = sel && ui.navigationByProject.get(sel);
    return JSON.parse(JSON.stringify({
      selected: sel, working: ui.working, tab: nav ? nav.tab : null, tabSession: nav ? nav.sessionId : null,
      track: sel ? ui.trackByProject[sel] ?? null : null, activeTab: w.activeTab, activeSessionId: w.activeSessionId,
      doneCardsOpen: Object.keys(ui.doneCardsOpen).sort(), archivedOpen: Object.keys(ui.archivedOpen).sort(),
      expandedProjects: Object.keys(ui.expandedProjects).sort(), otherOpen: ui.otherOpen, otherFolders: Object.keys(ui.otherFolders).sort(), expandedLists: Object.keys(ui.expandedLists).sort(),
      groupMode: ui.groupMode, title: doc.title,
    }));
  };
  /**
   * A step: the html of #main (and more selectors by key), the window.api calls, the stand-ins' log, the dialogs,
   * the saved choices that changed and the shared UI state.
   * @param {string} label
   * `selectors` (key → selector) replaces the default { html: '#main' }.
   * @param {{ selectors?: Record<string, string>, extra?: Record<string, unknown> }} [more]
   */
  const snap = (label, more = {}) => {
    /** @type {Record<string, string>} */
    const htmls = {};
    for (const [key, selector] of Object.entries(more.selectors || { html: '#main' })) {
      const html = htmlOf(selector);
      htmls[key] = lastHtml.get(key + selector) === html ? '= the html of the step before' : html;
      lastHtml.set(key + selector, html);
    }
    return {
      step: label,
      ...htmls,
      calls: env.fake.take(),
      log: log.splice(0),
      dialogs: env.dialogs.splice(0),
      storage: storageChanges(),
      ui: uiState(),
      focus: doc.activeElement === doc.body ? 'body' : fmt(doc.activeElement),
      ...(more.extra || {}),
    };
  };

  /** The items of the last menu showContextMenu was given. */
  const menu = () => lastMenu;
  /**
   * Chooses an item of the last menu (a path of labels goes through submenus) as a click does, then lets promises settle.
   * @param {...string} labels
   */
  const menuClick = async (...labels) => {
    let items = lastMenu;
    /** @type {any} */
    let item = null;
    for (const label of labels) {
      item = (items || []).find((/** @type {any} */ i) => i.label === label);
      if (!item) throw new Error(`project page: no menu item "${label}" in ${JSON.stringify((items || []).map((/** @type {any} */ i) => i.label || i.head || '-'))}`);
      items = item.submenu || null;
    }
    if (!item.onClick) throw new Error(`project page: menu item "${labels.join(' > ')}" has no onClick`);
    const out = item.onClick();
    await env.settle();
    return out;
  };
  /** Runs the callbacks of the ResizeObservers that watch an element (all of them, or those watching `selector`). @param {string} [selector] */
  const resize = async selector => {
    for (const observer of observers.slice()) {
      if (selector && !observer.targets.some(t => t.matches && t.matches(selector))) continue;
      observer.callback([], observer);
    }
    await env.settle();
  };
  /**
   * Dispatches a drag event with files on its dataTransfer.
   * @param {string} selector @param {string} type @param {Array<{ path: string }>} [fileList]
   */
  const drag = async (selector, type, fileList = []) => {
    const event = new w.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files: fileList, dropEffect: '' } });
    doc.querySelector(selector).dispatchEvent(event);
    await env.settle();
  };
  /** The html of a detached node (a card a function returned), as a step shows it. @param {any} node */
  const nodeHtml = node => {
    const holder = doc.createElement('div');
    holder.appendChild(node.cloneNode(true));
    for (const svg of [...holder.querySelectorAll('svg')]) {
      const stand = doc.createElement('svg');
      stand.setAttribute('data-icon', svgHash(golden, svg));
      svg.replaceWith(stand);
    }
    return golden.normalizeHtml(holder, { skip: '', inner: true });
  };
  /**
   * Selects a project and shows its page (showProjectOverview) on a tab, as the sidebar's click does.
   * @param {string} [id] @param {string} [tab]
   */
  const open = async (id = 'p1', tab) => {
    await env.run((/** @type {any} */ win) => {
      win.projectsUi.selectedProjectId = id;
      if (tab) win.setProjectTab(id, tab);
      win.showProjectOverview();
    });
  };
  /** The step's project, by id. @param {string} id */
  const project = (/** @type {string} */ id) => projects.find((/** @type {any} */ p) => p.id === id);

  return { env, w, doc, log, snap, nodeHtml, open, menu, menuClick, resize, drag, geometry, observers, tabModes, filesStates, project, projects, legacy: legacyMode(), mode: m };
}

module.exports = { loadProjectPage, legacyMode, mode, makeProject, makeSession, planResult, iso, NOW, GOLDENS, svgHash, withoutConverted, inline, legacyExists, LEGACY_DIR };
