// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A jsdom page for the Session Overview itself (session-overview.js and, later,
// the TypeScript modules that replace it), driven through the page's globals
// only, so the same scenarios (overview-scenarios.js) run before and after each
// conversion.
//
// The page is index-like: the sidebar with its tabs and the Overview panel's
// containers, #main with #placeholder, #terminal-area, #terminal-header,
// #jsonl-viewer and #terminals. Each script of the Overview family is the legacy
// file while it exists (loaded as a classic script, in the tag order of
// index.html), else its converted module: a LEGACY entry of testing/renderer-
// classic.js (installed before every classic script, as the islands bundle is),
// else a TypeScript file under views/overview/ taken as a classic script.
// R17's converted modules (layout model, split, tiles, grid) always come from
// renderer-classic. icons.js, session-view-model.js, session-list.js,
// session-launches.js and search-results.js stay the legacy scripts.
//
// What app.js, projects-view.js, sessions-tab.js, terminal-manager.ts and the
// other files give the Overview are stand-ins that record what they were called
// with (`log`). Sessions are real: an openSessions entry with a
// .terminal-container element (a textarea.xterm-helper-textarea in it) and a
// fake terminal, in #terminals, as createTerminalEntry leaves it.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');
const OVERVIEW_DIR = path.join(DESKTOP, 'src/renderer/views/overview');
const GOLDENS = path.join(__dirname, '__goldens__');

const PAGE = `<!doctype html><html><head></head><body>
<div id="app-container">
<div id="sidebar">
  <div id="sidebar-tabs">
    <button class="sidebar-tab" data-tab="projects"></button>
    <button class="sidebar-tab active" data-tab="sessions"></button>
  </div>
  <div id="session-filters"></div><div id="search-bar"></div><div id="sidebar-content"></div><div id="overview-panel" hidden></div>
</div>
<div id="main">
  <div id="placeholder"></div>
  <div id="jsonl-viewer" style="display:none;"></div>
  <div id="terminal-area">
    <div id="terminal-header" style="display:none;"><span id="terminal-header-id"></span><div id="terminal-header-controls"><button id="terminal-stop-btn">Stop</button></div></div>
    <div id="terminals"></div>
  </div>
</div>
</div>
<div id="bar-popover"></div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/**
 * The scripts of the family (session-view-model.js, a copy from shared,
 * stays a legacy script): each is its legacy file while it exists, else the
 * converted module that stands for it.
 */
const FAMILY = [
  'session-overview.js', 'session-overview-closed.js', 'session-overview-groups.js', 'session-overview-pan.js',
  'session-overview-model.js', 'session-overview-dock.js', 'session-overview-panel.js',
];
/** The R17 modules the Overview stands on: always converted. */
const R17 = ['tile-layout-model.js', 'session-split.js', 'tile-view.js', 'grid-view.js'];

/** @param {string} name */
const legacyExists = name => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/**
 * What is the Overview family now: for each script, where it comes from.
 * @returns {Record<string, 'legacy' | 'converted' | 'typescript'>}
 */
function sourcesOfFamily() {
  const { LEGACY } = require('../../renderer-classic');
  /** @type {Record<string, 'legacy' | 'converted' | 'typescript'>} */
  const out = {};
  for (const name of ['session-view-model.js', ...FAMILY]) {
    out[name] = legacyExists(name) ? 'legacy' : LEGACY[name] ? 'converted' : 'typescript';
  }
  return out;
}

/** Whether the legacy session-overview.js is the script under test (phase A) or gone (phase B). */
const legacyOverview = () => legacyExists('session-overview.js');

/**
 * A TypeScript file of views/overview taken as a classic script, for a script
 * that was moved there but has no LEGACY entry (yet): its top-level
 * declarations stay globals, as they were. Looks for views/overview/<name>.ts
 * and <name without "session-overview-">.ts.
 * @param {string} name
 */
function typescriptScript(name) {
  const base = name.replace(/\.js$/, '');
  const candidates = [base, base.replace(/^session-overview-?/, '') || 'index'].map(n => path.join(OVERVIEW_DIR, `${n}.ts`));
  const file = candidates.find(f => fs.existsSync(f));
  if (!file) throw new Error(`r18a overview page: no ${name} (legacy file, LEGACY entry or ${candidates.join(' / ')})`);
  const { transformSync } = require('esbuild');
  return transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', target: 'es2022' }).code;
}

/** @param {string} code */
const inline = code => `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;

/** The sessions' folders, projects and the clock the page runs on. */
const PROJECTS = [
  { id: 'p1', name: 'Alpha app', path: '/demo/alpha' },
  { id: 'p2', name: 'Beta site', path: '/demo/beta' },
];
const FOLDERS = ['/demo/alpha', '/demo/beta', '/demo/alpha/.claude/worktrees/spike', '/demo/gamma'];
/** 2025-12-31T12:00:00Z: a day before the fake clock's start. */
const BASE_TIME = Date.UTC(2025, 11, 31, 12, 0, 0);

/** @typedef {'running' | 'busy' | 'attention' | 'ready' | 'stopped' | 'closed'} SessionState */

/**
 * The default state of session `i`: a mix, so every status shows in a list.
 * @param {number} i
 * @returns {SessionState}
 */
const defaultState = i => /** @type {SessionState[]} */ (['running', 'busy', 'running', 'attention', 'stopped', 'ready'])[i % 6];

/**
 * @typedef {object} OverviewPageOptions
 * @property {number} [sessions]  how many sessions the page knows (default 3)
 * @property {(i: number) => SessionState} [state]  each session's state (default: a mix)
 * @property {Record<string, string>} [localStorage]  saved choices
 * @property {string} [tab]  app.js's activeTab at load (default 'sessions')
 * @property {boolean} [ready]  the start is over (onAppRestored was called away from the Sessions tab): the page is not open yet (default false)
 * @property {boolean} [keepLoad]  keep what the page's scripts called while loading in the first snapshot (default: it is dropped)
 * @property {boolean} [start]  the start ends on the Sessions tab, as app.js's does: onAppRestored opens the page (default false)
 * @property {'main' | 'project' | 'session'} [window]  the kind of window (default 'main')
 * @property {number} [visibleCount]  app.js's visibleSessionCount (default 10)
 * @property {Record<string, unknown> | ((w: any, tools: { log: string[], short: (id: string) => string, doc: any }) => Record<string, unknown>)} [extra]  more globals, set before any script (a function gets the window and the page's log, and returns them)
 * @property {boolean} [sessionsTab]  load sessions-tab.js too (R18b): the legacy file while it exists, else its LEGACY entry in testing/renderer-classic.js
 * @property {(html: string) => string} [pageHtml]  changes the page's markup before it is parsed (R18b: the buttons of #terminal-header-controls)
 * @property {Record<string, unknown>} [results]  canned window.api results
 */

/** Hash of the normalized svg, so a drawing that changes shows, without its path data in the golden. @param {any} golden @param {any} node */
function svgHash(golden, node) {
  const text = golden.normalizeHtml(node, { whitespace: 'collapse' });
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);
}

/**
 * The page.
 * @param {any} golden testing/golden
 * @param {OverviewPageOptions} [opts]
 */
async function loadOverviewPage(golden, opts = {}) {
  const { rendererScript, LEGACY } = require('../../renderer-classic');
  const { sessions = 3, state = defaultState, tab = 'sessions', visibleCount = 10, extra = {} } = opts;
  const kind = opts.window || 'main';
  const sources = sourcesOfFamily();
  // sessions-tab.js (R18b) comes after the family in index.html: its legacy file while it exists, else its module.
  const tabSource = !opts.sessionsTab ? null : legacyExists('sessions-tab.js') ? 'legacy' : LEGACY['sessions-tab.js'] ? 'converted' : null;
  if (opts.sessionsTab && !tabSource) throw new Error('r18a overview page: no sessions-tab.js (legacy file or LEGACY entry)');

  // Converted: installed before every classic script, as the islands bundle is.
  const converted = [...R17, ...FAMILY.filter(n => sources[n] === 'converted'), ...(tabSource === 'converted' ? ['sessions-tab.js'] : [])];
  const convertedScript = rendererScript({
    modules: converted.flatMap(name => LEGACY[name].modules),
    install: converted.flatMap(name => LEGACY[name].install || []),
    globals: converted.flatMap(name => LEGACY[name].globals || []),
  });
  // Classic scripts, in the tag order of index.html (the model, the panel and the dock came last).
  const order = [
    'icons.js', 'search-results.js', 'session-view-model.js', 'session-list.js',
    ...(legacyExists('session-launches.js') ? ['session-launches.js'] : []), ...FAMILY,
  ];
  const tags = [];
  for (const name of order) {
    if (!sources[name] || sources[name] === 'legacy') tags.push(`<script src="${name}"></script>`);
    else if (sources[name] === 'typescript') tags.push(inline(typescriptScript(name)));
  }
  if (tabSource === 'legacy') tags.push('<script src="sessions-tab.js"></script>');
  const html = (opts.pageHtml || (h => h))(PAGE).replace('SCRIPTS', tags.join('\n'));

  /** @type {string[]} */
  const log = [];
  const short = (/** @type {string} */ id) => String(id).split('-')[0];
  const ids = Array.from({ length: sessions }, (_, i) => `S${i + 1}-0000-aaaa-bbbb`);
  /** What the scenarios change in the page's geometry. */
  const geometry = { cols: 2, width: 0, height: 0 };
  const harnesses = [{ id: 'claude', enabled: true }, { id: 'codex', enabled: true }, { id: 'opencode', enabled: false }];

  const env = await golden.loadLegacy({
    html,
    primitives: false,
    localStorage: opts.localStorage || {},
    results: { getHarnesses: () => Promise.resolve(harnesses), ...(opts.results || {}) },
    beforeScripts: (/** @type {any} */ page) => {
      const w = page.window;
      const doc = w.document;
      if (kind === 'project') w.PROJECT_WINDOW = { projectId: 'p1' };
      if (kind === 'session') w.SESSION_WINDOW = true;

      // ---- geometry: jsdom has none ----
      const proto = w.HTMLElement.prototype;
      const zero = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 };
      proto.getBoundingClientRect = function () {
        if (this.classList.contains('ov-card') && this.closest('.ov-cards')) {
          const cards = [...this.closest('.ov-cards').querySelectorAll('.ov-card')];
          const i = cards.indexOf(this);
          const left = (i % geometry.cols) * 300;
          const top = Math.floor(i / geometry.cols) * 200;
          return { left, top, width: 280, height: 180, right: left + 280, bottom: top + 180, x: left, y: top };
        }
        return { ...zero };
      };
      Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return this.classList.contains('ov-cards') ? geometry.width : 0; } });
      Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return this.classList.contains('ov-cards') ? geometry.height : 0; } });
      Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return this.classList.contains('ov-group-header') ? 28 : 0; } });
      const realComputedStyle = w.getComputedStyle.bind(w);
      w.getComputedStyle = (/** @type {any} */ el, /** @type {any[]} */ ...rest) => (el && el.classList && el.classList.contains('ov-cards')
        ? { paddingLeft: '8px', paddingRight: '8px', paddingTop: '8px', paddingBottom: '8px' }
        : realComputedStyle(el, ...rest));
      w.CSS = { escape: (/** @type {string} */ s) => String(s) };

      // ---- sessions and terminals ----
      w.sessionMap = new w.Map();
      w.openSessions = new w.Map();
      w.activePtyIds = new w.Set();
      w.attentionSessions = new w.Set();
      w.responseReadySessions = new w.Set();
      w.sessionBusyState = new w.Map();
      w.pendingSessions = new w.Map();
      w.ideLostSessions = new w.Set();
      w.cachedAllProjects = [];
      w.cachedProjects = [];
      w.cachedProjectTree = { projects: PROJECTS.map(p => ({ ...p })) };
      w.cachedProjectTreeAll = w.cachedProjectTree;
      w.sessionEventTime = (/** @type {any} */ s) => Date.parse(s.modified);
      w.visibleSessionCount = visibleCount;
      w.sessionMaxAgeDays = 365;
      w.activeSessionId = null;
      w.activeTab = tab;
      w.projectsChangedWhileAway = false;
      w.terminalsEl = doc.getElementById('terminals');
      w.terminalArea = doc.getElementById('terminal-area');
      w.terminalHeader = doc.getElementById('terminal-header');
      w.placeholder = doc.getElementById('placeholder');
      w.jsonlViewer = doc.getElementById('jsonl-viewer');
      w.sessionFilters = doc.getElementById('session-filters');
      w.searchBar = doc.getElementById('search-bar');
      w.sidebarContent = doc.getElementById('sidebar-content');
      w.gridViewActive = false;
      w.isMac = true;
      w.filePanelState = new w.Map();
      w.currentPanelSessionId = null;
      w.commandPalette = null;
      w.innerWidth = 1000;

      /** The terminal of a session, as createTerminalEntry leaves it in #terminals. */
      w.__openTerminal = (/** @type {string} */ id, /** @type {any} */ session, closed = false) => {
        const element = doc.createElement('div');
        element.className = 'terminal-container';
        element.dataset.sessionId = id;
        const xterm = doc.createElement('textarea');
        xterm.className = 'xterm-helper-textarea';
        element.appendChild(xterm);
        doc.getElementById('terminals').appendChild(element);
        w.sessionMap.set(id, session);
        w.openSessions.set(id, {
          session, element, closed,
          terminal: { focus: () => { log.push(`focus ${short(id)}`); xterm.focus(); }, scrollToBottom: () => log.push(`bottom ${short(id)}`) },
        });
        return w.openSessions.get(id);
      };
      /** A session in the state a scenario wants. */
      w.__setState = (/** @type {string} */ id, /** @type {SessionState} */ next) => {
        const live = next !== 'stopped' && next !== 'closed';
        if (live) w.activePtyIds.add(id); else w.activePtyIds.delete(id);
        if (next === 'busy') w.sessionBusyState.set(id, true); else w.sessionBusyState.delete(id);
        if (next === 'attention') w.attentionSessions.add(id); else w.attentionSessions.delete(id);
        if (next === 'ready') w.responseReadySessions.add(id); else w.responseReadySessions.delete(id);
        const entry = w.openSessions.get(id);
        if (entry) entry.closed = next === 'stopped';
      };
      /** A session record: folders, runtimes and times in a fixed pattern. */
      w.__makeSession = (/** @type {number} */ i, /** @type {Record<string, unknown>} */ more = {}) => ({
        sessionId: `S${i + 1}-0000-aaaa-bbbb`,
        name: `Session ${i + 1}`,
        projectPath: FOLDERS[i % FOLDERS.length],
        runtime: i % 3 === 2 ? 'codex' : 'claude',
        modified: new Date(BASE_TIME - i * 3600_000).toISOString(),
        starred: i === 1,
        messageCount: 3 + i,
        commands: i % 2 === 0,
        improve: i % 2 === 1,
        ...more,
      });
      const known = [];
      for (let i = 0; i < sessions; i++) {
        const session = w.__makeSession(i);
        const next = state(i);
        known.push(session);
        w.sessionMap.set(session.sessionId, session);
        if (next !== 'closed') w.__openTerminal(session.sessionId, session, next === 'stopped');
        w.__setState(session.sessionId, next);
      }
      /** The folder lists app.js keeps (cachedAllProjects), rebuilt from the known sessions. */
      w.__syncFolders = () => {
        const all = [...w.sessionMap.values()];
        const folders = [...new Set(all.map((/** @type {any} */ s) => s.projectPath))].map(projectPath => ({
          projectPath, folder: String(projectPath).replace(/\//g, '-'), sessions: all.filter((/** @type {any} */ s) => s.projectPath === projectPath),
        }));
        w.cachedAllProjects = folders;
        w.cachedProjects = folders;
      };
      w.__syncFolders();

      // ---- what app.js and its neighbours give the page (stand-ins that record) ----
      w.isSessionRunning = (/** @type {string} */ id) => w.activePtyIds.has(id);
      w.formatDate = (/** @type {Date} */ d) => `d${d.toISOString().slice(5, 16)}`;
      w.cleanDisplayName = (/** @type {string} */ s) => s;
      w.escapeHtml = (/** @type {string} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      w.escapeAttr = (/** @type {string} */ s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      w.projectForSession = (/** @type {any} */ s) => {
        const project = w.cachedProjectTreeAll.projects.find((/** @type {any} */ p) => s.projectPath === p.path || String(s.projectPath).startsWith(`${p.path}/`));
        return project ? { project } : null;
      };
      w.projectRootLabel = () => null;
      w.sessionTitle = (/** @type {any} */ s) => `${s.name}`;
      w.sessionMenuItems = (/** @type {any} */ s) => [
        { label: 'Split', splitItem: true }, { label: `Rename ${short(s.sessionId)}` }, { label: 'Star session' }, { label: 'Split right', splitItem: true },
      ];
      w.sessionWindowMenuItems = (/** @type {any} */ s) => [{ label: 'Open in new window', onClick: () => log.push(`openInWindow ${short(s.sessionId)}`) }];
      w.showContextMenu = (/** @type {any[]} */ items, /** @type {any} */ at) => {
        const where = at && at.anchor ? `anchor ${at.anchor.className || at.anchor.id}` : `at ${at && at.x},${at && at.y}`;
        const text = (/** @type {any} */ item) => (item.sep ? '-' : item.head ? `# ${item.head}` : item.label + (item.submenu ? ` > ${item.submenu.length}` : ''));
        log.push(`menu [${items.map(text).join(' | ')}] ${where}`);
        w.lastMenu = items;
      };
      w.PICONS = new Proxy({}, { get: (_, name) => (/** @type {number} */ size) => `<svg data-picon="${String(name)}" width="${size}"></svg>` });
      w.hideAllViewers = () => log.push('hideAllViewers');
      w.updateRunningIndicators = () => log.push('updateRunningIndicators');
      w.setActiveSession = (/** @type {string} */ id) => { log.push(`setActiveSession ${short(id)}`); w.activeSessionId = id; };
      w.clearNotifications = (/** @type {string} */ id) => log.push(`clearNotifications ${short(id)}`);
      w.confirmAndStopSession = (/** @type {string} */ id) => log.push(`confirmAndStopSession ${short(id)}`);
      w.popOutSession = (/** @type {string} */ id) => log.push(`popOutSession ${short(id)}`);
      w.showSessionWindow = (/** @type {string} */ id) => log.push(`showSessionWindow ${short(id)}`);
      w.fitAndScroll = (/** @type {any} */ e) => log.push(`fitAndScroll ${short(e.session.sessionId)}`);
      w.safeFit = (/** @type {any} */ e) => log.push(`safeFit ${short(e.session.sessionId)}`);
      w.isAtBottom = () => true;
      w.showTerminalHeader = (/** @type {any} */ s) => log.push(`showTerminalHeader ${short(s.sessionId)}`);
      w.sessionHasCommandCatalog = (/** @type {any} */ s) => !!s.commands;
      w.sessionCanImprove = (/** @type {any} */ s) => !!s.improve;
      w.openCommandPalette = () => log.push('openCommandPalette');
      w.closeCommandPalette = () => log.push('closeCommandPalette');
      w.openPromptImprover = () => log.push('openPromptImprover');
      w.toggleProjectBrowser = () => log.push('toggleProjectBrowser');
      w.refreshSidebar = () => log.push('refreshSidebar');
      w.restoreTerminalArea = () => log.push('restoreTerminalArea');
      w.loadProjects = () => { log.push('loadProjects'); return Promise.resolve(); };
      w.refreshSessionsBar = () => log.push('refreshSessionsBar');
      w.leaveTaskLogView = () => log.push('leaveTaskLogView');
      w.openSession = (/** @type {any} */ s) => { log.push(`openSession ${short(s.sessionId)}`); return Promise.resolve(); };
      w.LAUNCH_CLIS = ['claude', 'codex', 'opencode'];
      w.harnessLabel = (/** @type {string} */ id) => id;
      w.terminalGpu = { touch: (/** @type {string} */ id) => log.push(`gpu.touch ${short(id)}`) };
      let launched = 0;
      w.resolveDefaultSessionOptions = async () => ({ model: 'sonnet' });
      w.launchNewSession = async (/** @type {any} */ project, /** @type {any} */ options) => {
        launched++;
        const id = `N${launched}-0000-aaaa-bbbb`;
        log.push(`launchNewSession ${project.projectPath} ${options.runtime}`);
        w.__openTerminal(id, { sessionId: id, name: `New ${launched}`, projectPath: project.projectPath, runtime: options.runtime, modified: new Date(BASE_TIME + launched * 1000).toISOString() });
        w.activePtyIds.add(id);
        return id;
      };
      w.launchTerminalSession = async (/** @type {any} */ project) => {
        launched++;
        const id = `T${launched}-0000-aaaa-bbbb`;
        log.push(`launchTerminalSession ${project.projectPath}`);
        w.__openTerminal(id, { sessionId: id, name: `Terminal ${launched}`, type: 'terminal', projectPath: project.projectPath, modified: new Date(BASE_TIME + launched * 1000).toISOString() });
        w.activePtyIds.add(id);
        return id;
      };
      let uuid = 0;
      try { Object.defineProperty(w, 'crypto', { configurable: true, value: { randomUUID: () => `uuid-${++uuid}` } }); } catch {}

      // The panel's own stand-ins (projects-view.js and dialogs).
      w.projectListGroups = (/** @type {any[]} */ list, /** @type {any} */ o) => ({
        starred: list.filter(p => p.starred),
        active: list.filter(p => !p.starred && !o.isSnoozed(p)),
        snoozed: list.filter(p => !p.starred && o.isSnoozed(p)),
      });
      w.isProjectSnoozed = (/** @type {any} */ p) => !!p.snoozed;
      w.projectSortTime = () => 0;
      w.encodeProjectPath = (/** @type {string} */ p) => p.replace(/\//g, '-');
      w.newSessionItems = (/** @type {any} */ project) => [{ label: `Claude in ${project.name}` }, { label: `Codex in ${project.name}` }];
      w.showAddProjectDialog = () => log.push('showAddProjectDialog');
      w.showNewSessionPopover = (/** @type {any} */ folder) => log.push(`showNewSessionPopover ${folder.projectPath}`);
      w.confirmStopWork = async () => true;
      w.stopRunningWork = async () => {};
      w.findTreeProject = (/** @type {string} */ id) => w.cachedProjectTreeAll.projects.find((/** @type {any} */ p) => p.id === id) || null;

      // The sidebar tabs: app.js's handler sets activeTab; the Projects tab shows what it remembers (showProjectHome).
      w.projectsUi = { selectedProjectId: null, remembered: new w.Map() };
      w.rememberProjectSession = (/** @type {string} */ projectId, /** @type {string} */ id) => { log.push(`rememberProjectSession ${projectId} ${short(id)}`); w.projectsUi.remembered.set(projectId, id); };
      w.saveProjectsUi = () => log.push('saveProjectsUi');
      w.showProjectHome = () => log.push('showProjectHome');
      for (const el of doc.querySelectorAll('.sidebar-tab')) {
        el.addEventListener('click', () => {
          const name = el.dataset.tab;
          log.push(`tab ${name}${w.activeTab === name ? ' (already)' : ''}`);
          w.activeTab = name;
          doc.querySelectorAll('.sidebar-tab').forEach((/** @type {any} */ t) => t.classList.toggle('active', t === el));
          // The Projects tab shows what the selected project remembers.
          if (name === 'projects') {
            const remembered = w.projectsUi.selectedProjectId && w.projectsUi.remembered.get(w.projectsUi.selectedProjectId);
            if (remembered) w.showSession(remembered);
          }
        });
      }
      // The window's own showSession, which the Overview wraps on DOMContentLoaded.
      w.showSession = (/** @type {string} */ id) => { log.push(`showSession ${short(id)}`); if (id) w.activeSessionId = id; };

      Object.assign(w, typeof extra === 'function' ? extra(w, { log, short, doc }) : extra);
      // session-launches.js is an island since R20a (views/projects/session-launches.ts): its names
      // (launchChip, launchMenuItems...) come in here, as islands-index.js gives them on the page.
      if (!legacyExists('session-launches.js')) require('../../project-helpers-vm').installSessionLaunches(page.dom.getInternalVMContext());
      w.eval(convertedScript);
    },
  });
  const w = env.window;
  const doc = env.document;
  if (!opts.keepLoad) {
    env.fake.take();
    log.splice(0);
  }
  if (opts.ready || opts.start) {
    // app.js calls it once the terminals are back: on another tab it only marks the start as over.
    if (!opts.start) w.activeTab = 'projects';
    w.onAppRestored();
    if (!opts.start) w.activeTab = tab;
    await env.settle();
    env.fake.take();
    log.splice(0);
  }

  /** The place of each open terminal: where its container is and its classes. */
  const terminals = () => Object.fromEntries([...w.openSessions].map(([id, entry]) => {
    const el = entry.element;
    const parent = el.parentNode;
    let where = 'detached';
    if (parent) {
      if (parent.id === 'terminals') where = 'terminals';
      else if (parent.classList && parent.classList.contains('ov-card')) where = `card ${short(parent.dataset.sessionId)}`;
      else if (parent.classList && parent.classList.contains('ov-dock-pane')) where = `dock pane ${short(parent.dataset.sessionId)}`;
      else where = `${parent.localName}${parent.id ? '#' + parent.id : ''}${parent.className ? '.' + String(parent.className).split(/\s+/).join('.') : ''}`;
    }
    return [short(id), `${where} [${[...el.classList].filter(c => c !== 'terminal-container').sort().join(' ')}]`];
  }));

  /** What the page's own state says, beside the HTML. */
  const overviewState = () => {
    const ov = env.eval('ovState');
    const scope = env.eval('typeof overviewScope === "undefined" ? undefined : overviewScope');
    return JSON.parse(JSON.stringify({
      open: !!ov.root,
      isOpen: !!env.eval('typeof isSessionOverviewOpen === "function" && isSessionOverviewOpen()'),
      page: ov.page,
      pages: ov.pages,
      order: [...ov.order].map(short),
      pageOf: Object.fromEntries([...ov.pageOf].map(([id, p]) => [short(id), p])),
      maximized: ov.maximized ? short(ov.maximized.session.sessionId) : null,
      adopted: [...ov.adopted].map(short),
      newIds: [...ov.newIds].map(short),
      covered: ov.covered,
      exit: ov.exit,
      results: ov.results && { total: ov.results.total, runningIds: ov.results.runningIds.map(short) },
      cards: [...ov.cards.values()].map((/** @type {any} */ c) => short(c.dataset.sessionId)),
      groups: [...ov.groupEls.keys()],
      layout: ov.layout && { grouped: ov.layout.grouped, carousels: ov.layout.carousels, paged: ov.layout.paged, shown: ov.layout.shown.map((/** @type {any} */ s) => `${s.group.key}${s.collapsed ? ' (collapsed)' : ''}: ${s.cards.map((/** @type {any} */ c) => (c.id ? short(c.id) : `older ${c.count}`)).join(',')}`) },
      timer: !!ov.timer,
      frame: !!ov.frame,
      observers: { terminals: !!ov.terminalsObserver, cards: !!ov.cardsObserver, resize: !!ov.resizeObserver },
      scope,
      ready: env.eval('typeof sessionOverviewReady === "undefined" ? undefined : sessionOverviewReady'),
    }));
  };

  const storedPrefs = (/** @type {string} */ key) => {
    const text = env.localStorage.getItem(key);
    if (!text) return null;
    try { return JSON.stringify(JSON.parse(text)); } catch { return text; }
  };

  /**
   * The HTML of `selector`, with each svg reduced to a hash of itself (the
   * icons are many and long, and a change of one still shows).
   * @param {string} selector
   */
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

  /** The sidebar around the page: what shows, and the results bar of the panel (it follows every render). */
  const sidebar = () => {
    const shown = (/** @type {string} */ id) => doc.getElementById(id).style.display || 'shown';
    const bar = doc.querySelector('#overview-panel .ovp-results');
    const text = (/** @type {string} */ sel) => { const el = bar && bar.querySelector(sel); return el && !el.hidden ? el.textContent : null; };
    return {
      filters: shown('session-filters'), search: shown('search-bar'), content: shown('sidebar-content'),
      panel: doc.getElementById('overview-panel').hidden ? 'hidden' : 'shown',
      results: bar && !bar.hidden ? { count: text('.ovp-results-count'), restore: text('.ovp-restore'), stop: text('.ovp-stop') } : null,
    };
  };

  /** The html of the step before, per selector: a step that draws the same says so (the cards are many and long). */
  const lastHtml = new Map();
  const snap = (/** @type {string} */ selector = '#main') => {
    const active = doc.activeElement;
    const holder = active && active.closest ? active.closest('[data-session-id]') : null;
    const html = htmlOf(selector);
    const same = lastHtml.get(selector) === html;
    lastHtml.set(selector, html);
    return {
      html: same ? '= the html of the step before' : html,
      calls: env.fake.take(),
      log: log.splice(0),
      activeSessionId: w.activeSessionId,
      activeTab: w.activeTab,
      overview: overviewState(),
      keys: active === doc.body ? 'body' : `${active.tagName.toLowerCase()}${active.id ? '#' + active.id : ''}${holder ? ' in ' + short(holder.dataset.sessionId) : ''}`,
      terminals: terminals(),
      sidebar: sidebar(),
      storage: { page: storedPrefs('overview.prefs.v1'), project: storedPrefs('overview.prefs.project.v1') },
    };
  };

  /** The card of a session on the page (live or closed). @param {string} id */
  const card = id => doc.querySelector(`.ov-card[data-session-id="${id}"]`);

  return { env, w, doc, log, snap, htmlOf, ids, short, card, geometry, terminals, sources, legacy: legacyOverview() };
}

/** @param {any} el @param {string} type @param {any} w @param {object} [init] */
function mouse(el, type, w, init = {}) {
  el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
}

/** @param {any} target @param {string} keyName @param {any} w @param {object} [mods] */
function key(target, keyName, w, mods = {}) {
  const event = new w.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...mods });
  target.dispatchEvent(event);
  return event;
}

module.exports = { loadOverviewPage, mouse, key, GOLDENS, legacyOverview, sourcesOfFamily, BASE_TIME, FOLDERS, PROJECTS };
