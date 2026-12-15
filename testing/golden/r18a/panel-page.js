// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A jsdom page for the Session Overview's panel (session-overview-panel.js, and
// the TypeScript module that replaces it): the Overview's own state
// (session-overview.js, still a classic script) and the models it reads, a
// sidebar with #overview-panel, and stand-ins for what app.js, dialogs.js and
// projects-view.js give the panel. The panel is the legacy script while it
// exists (phase A), then views/overview/panel.ts (phase B): the scenarios in
// panel-scenarios.js drive the page through its globals only.
const fs = require('node:fs');
const path = require('node:path');

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');
const OVERVIEW_DIR = path.join(DESKTOP, 'src/renderer/views/overview');
const GOLDENS = path.join(__dirname, '__goldens__');

/**
 * Whether the legacy session-overview-panel.js is the panel under test: it is
 * there (phase A), or gone (phase B). R18A_PANEL_TS=1 puts the TypeScript panel
 * in its place while the script is still there, to compare it with the goldens.
 */
const legacyPanel = () => fs.existsSync(legacyOrClassic(LEGACY_DIR, 'session-overview-panel.js')) && !process.env.R18A_PANEL_TS;

const PAGE = `<!doctype html><html><head></head><body>
<div id="sidebar"><div id="session-filters"></div><div id="search-bar"></div><div id="sidebar-content"></div><div id="overview-panel" hidden></div></div>
<div id="main"></div>
<div id="bar-popover"></div>
SCRIPTS
</body></html>`;

/** @param {string} code */
const inline = code => `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;

/**
 * A script of the Overview that may be a classic script, a converted module
 * (testing/renderer-classic.js) or a TypeScript file not converted yet (moved
 * to views/overview/ with its top-level declarations as they were): its tag.
 * @param {string} name
 */
function classicTag(name) {
  if (fs.existsSync(legacyOrClassic(LEGACY_DIR, name))) return `<script src="${name}"></script>`;
  const { rendererScript, LEGACY } = require('../../renderer-classic');
  if (LEGACY[name]) return inline(rendererScript(LEGACY[name]));
  const ts = path.join(OVERVIEW_DIR, name.replace(/\.js$/, '.ts'));
  if (fs.existsSync(ts)) {
    const { transformSync } = require('esbuild');
    return inline(transformSync(fs.readFileSync(ts, 'utf8'), { loader: 'ts', target: 'es2022' }).code);
  }
  throw new Error(`r18a panel page: no ${name}`);
}

/** A fixed set of sessions, projects and folders: what the Overview offers the panel. */
const SESSIONS = [
  { sessionId: 's1', name: 'Fix the login bug', projectPath: '/demo/alpha', runtime: 'claude', modified: '2026-06-01T10:00:00.000Z' },
  { sessionId: 's2', name: 'Refactor billing', projectPath: '/demo/alpha', runtime: 'codex', modified: '2026-06-01T09:00:00.000Z' },
  { sessionId: 's3', name: 'Write the docs', projectPath: '/demo/beta', runtime: 'claude', modified: '2026-05-30T09:00:00.000Z' },
  { sessionId: 's4', name: 'Alpha release notes', projectPath: '/demo/beta/web', runtime: 'opencode', modified: '2026-05-20T09:00:00.000Z' },
  { sessionId: 's5', name: 'Tidy the scripts', projectPath: '/demo/gamma', runtime: 'claude', modified: '2026-05-10T09:00:00.000Z' },
  { sessionId: 's6', name: 'Terminal', projectPath: '/demo/alpha/.claude/worktrees/spike', runtime: 'terminal', modified: '2026-06-01T11:00:00.000Z' },
];
const PROJECTS = [
  { id: 'p1', name: 'Alpha app', path: '/demo/alpha', starred: true },
  { id: 'p2', name: 'Beta site', path: '/demo/beta' },
  { id: 'p3', name: 'Gamma tools', path: '/demo/gamma', snoozed: true },
];

/**
 * @typedef {object} PanelPageOptions
 * @property {number} [sessions]  how many of SESSIONS the page knows (default all)
 * @property {string} [tab]  app.js's activeTab at load
 * @property {boolean} [api]  a window.api (default true)
 * @property {Record<string, unknown>} [results]  canned window.api results
 * @property {Record<string, string>} [localStorage]  saved choices
 * @property {boolean} [projects]  the project tree (default true)
 */

/**
 * The jsdom env of the page (testing/golden/env.js), as far as the scenarios use it.
 * @typedef {object} PanelEnv
 * @property {(fn: (win: any) => any) => Promise<any>} run  runs `fn(window)` as an interaction
 * @property {(ms: number) => Promise<void>} tick  moves the fake clock
 * @property {(method: string, ...args: any[]) => Promise<number>} emit  calls the listeners of an on* subscription of window.api
 * @property {(selector: string) => Promise<any>} click
 * @property {() => Promise<void>} settle
 * @property {() => void} close
 * @property {(code: string) => any} eval
 * @property {{ take: () => any[] }} fake
 * @property {any} document
 * @property {any} window
 * @property {any} localStorage
 * @property {(selector: string) => string} html
 */

/**
 * The page and what the scenarios do with it.
 * @typedef {object} PanelPage
 * @property {PanelEnv} env
 * @property {any} w  the page's window
 * @property {string[]} log  what the page's stand-ins were called with
 * @property {(selector?: string) => any} snap  the panel's HTML and the state around it
 * @property {() => any} state
 * @property {(selector: string, on: boolean) => Promise<any>} check
 * @property {(selector: string, value: string) => Promise<any>} pick
 * @property {(selector: string, value: string) => Promise<any>} type
 * @property {(selector: string, value: string) => Promise<any>} commit
 * @property {(selector: string, key: string) => Promise<any>} press
 * @property {(selector: string) => Promise<any>} click
 * @property {(results: { total: number, runningIds: string[] } | null) => Promise<any>} setResults
 * @property {() => Promise<any>} showTab
 * @property {boolean} legacy
 */

/**
 * @param {any} golden testing/golden
 * @param {PanelPageOptions} [opts]
 * @returns {Promise<PanelPage>}
 */
async function loadPanelPage(golden, opts = {}) {
  const legacy = legacyPanel();
  const { sessions = SESSIONS.length, tab = 'projects', api = true, projects = true } = opts;
  const tags = [
    'search-results.js', 'session-view-model.js', 'session-list.js', 'session-overview-model.js', 'session-overview.js',
  ].map(classicTag);
  if (legacy) tags.push('<script src="session-overview-panel.js"></script>');
  // A function, not a string: the scripts' code may hold $` or $' (a replacement string would expand them).
  const html = PAGE.replace('SCRIPTS', () => tags.join('\n'));
  /** @type {string[]} */
  const log = [];
  const harnesses = [{ id: 'claude', enabled: true }, { id: 'codex', enabled: true }, { id: 'opencode', enabled: false }];
  const env = await golden.loadLegacy({
    html,
    primitives: false,
    localStorage: opts.localStorage,
    results: { getHarnesses: () => Promise.resolve(harnesses), ...(opts.results || {}) },
    beforeScripts: (/** @type {any} */ page) => {
      const w = page.window;
      const doc = w.document;
      if (!api) w.api = undefined;
      // The panel TypeScript module installs before every classic script, as the islands bundle does.
      if (!legacy) {
        const { rendererScript, LEGACY } = require('../../renderer-classic');
        w.eval(rendererScript(LEGACY['session-overview-panel.js']));
      }
      const known = SESSIONS.slice(0, sessions);
      w.activeTab = tab;
      w.sessionFilters = doc.getElementById('session-filters');
      w.searchBar = doc.getElementById('search-bar');
      w.sidebarContent = doc.getElementById('sidebar-content');
      w.restoreTerminalArea = () => log.push('restoreTerminalArea');
      w.refreshSidebar = () => log.push('refreshSidebar');
      w.sessionMap = new w.Map(known.map(s => [s.sessionId, s]));
      w.openSessions = new w.Map();
      w.sessionBusyState = new w.Map();
      const folders = [...new Set(known.map(s => s.projectPath))].map(projectPath => ({
        projectPath, folder: projectPath.replace(/\//g, '-'), sessions: known.filter(s => s.projectPath === projectPath),
      }));
      w.cachedProjects = folders;
      w.cachedAllProjects = folders;
      const tree = projects ? { projects: PROJECTS.map(p => ({ ...p })) } : { projects: [] };
      w.cachedProjectTree = tree;
      w.cachedProjectTreeAll = tree;
      w.sessionEventTime = (/** @type {any} */ s) => Date.parse(s.modified);
      w.projectForSession = (/** @type {any} */ s) => {
        const project = tree.projects.find((/** @type {any} */ p) => s.projectPath === p.path || s.projectPath.startsWith(`${p.path}/`));
        return project ? { project } : null;
      };
      w.projectListGroups = (/** @type {any[]} */ list, /** @type {any} */ o) => ({
        starred: list.filter(p => p.starred),
        active: list.filter(p => !p.starred && !o.isSnoozed(p)),
        snoozed: list.filter(p => !p.starred && o.isSnoozed(p)),
      });
      w.isProjectSnoozed = (/** @type {any} */ p) => !!p.snoozed;
      w.projectSortTime = () => 0;
      w.encodeProjectPath = (/** @type {string} */ p) => p.replace(/\//g, '-');
      w.PICONS = new Proxy({}, { get: (_, name) => (/** @type {number} */ size) => `<svg data-picon="${String(name)}" width="${size}"></svg>` });
      w.newSessionItems = (/** @type {any} */ project) => [{ label: `Claude in ${project.name}` }, { label: `Codex in ${project.name}` }];
      w.showContextMenu = (/** @type {any[]} */ items, /** @type {any} */ at) => {
        const where = at && at.anchor ? `anchor ${at.anchor.className || at.anchor.id}` : `at ${at && at.x},${at && at.y}`;
        const text = (/** @type {any} */ item) => (item.sep ? '-' : item.head ? `# ${item.head}` : item.label + (item.icon ? ` [${item.icon.match(/data-picon="(\w+)"/)?.[1] || 'icon'}]` : '') + (item.submenu ? ` > ${item.submenu.map(text).join(', ')}` : ''));
        log.push(`menu ${where}: ${items.map(text).join(' | ')}`);
        w.lastMenu = items;
      };
      w.showAddProjectDialog = (/** @type {any} */ options) => { log.push(`showAddProjectDialog onAdded=${typeof options?.onAdded}`); w.lastAddOptions = options; };
      w.showNewSessionPopover = (/** @type {any} */ folder, /** @type {any} */ anchor) => {
        log.push(`showNewSessionPopover ${folder.projectPath} anchor=${anchor && (anchor.className || anchor.id)}`);
        const popover = doc.createElement('div');
        popover.className = 'new-session-popover';
        popover.style.left = '900px';
        Object.defineProperty(popover, 'offsetWidth', { value: 200 });
        doc.body.appendChild(popover);
      };
      w.confirmAnswer = true;
      w.confirmStopWork = async (/** @type {any} */ _project, /** @type {any} */ running, /** @type {any} */ options) => {
        log.push(`confirmStopWork ${running.sessions.map((/** @type {any} */ s) => s.sessionId).join(',')} busy=${running.busy.map((/** @type {any} */ s) => s.sessionId).join(',')} ${options.where}`);
        return w.confirmAnswer;
      };
      w.stopRunningWork = async (/** @type {any} */ running) => { log.push(`stopRunningWork ${running.sessions.length}`); };
      w.innerWidth = 1000;
    },
  });
  const w = env.window;
  // Stand-ins for the Overview's page: its prefs and results are real, its drawing is not.
  w.refreshSessionOverview = (/** @type {any} */ options = {}) => { log.push(`refreshSessionOverview ${JSON.stringify({ resort: !!options.resort })}`); };
  w.openSessionOverview = () => { log.push('openSessionOverview'); };
  const state = () => {
    const stored = (/** @type {string} */ key) => { const text = env.localStorage.getItem(key); return text ? JSON.parse(text) : null; };
    const search = JSON.parse(JSON.stringify(env.eval(`(() => ({
      search: overviewSearch && { query: overviewSearch.query, ids: [...overviewSearch.ids].sort() },
      leftOut: [...overviewLeftOut].sort(),
      kept: [...overviewSearchKept].sort(),
    }))()`)));
    return {
      log: log.splice(0),
      calls: env.fake.take(),
      prefs: stored('overview.prefs.v1'),
      projectPrefs: stored('overview.prefs.project.v1'),
      ...search,
      sidebar: ['session-filters', 'search-bar', 'sidebar-content'].map(id => `${id}:${env.document.getElementById(id).style.display}`).join(' '),
    };
  };
  /** The panel's HTML, with the state around it. @param {string} [selector] */
  const snap = (selector = '#overview-panel') => ({ html: env.html(selector), ...state() });
  /**
   * @param {string} selector
   * @param {boolean} on
   */
  const check = (selector, on) => env.run((/** @type {any} */ win) => {
    const box = win.document.querySelector(selector);
    box.checked = on;
    box.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
  /** A select's choice: change only. @param {string} selector @param {string} value */
  const pick = (selector, value) => env.run((/** @type {any} */ win) => {
    const select = win.document.querySelector(selector);
    select.value = value;
    select.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
  /** Types into a field: input only. @param {string} selector @param {string} value */
  const type = (selector, value) => env.run((/** @type {any} */ win) => {
    const input = win.document.querySelector(selector);
    input.value = value;
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
  });
  /** A committed value: change only. @param {string} selector @param {string} value */
  const commit = (selector, value) => env.run((/** @type {any} */ win) => {
    const input = win.document.querySelector(selector);
    input.value = value;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
  /**
   * @param {string} selector
   * @param {string} key
   */
  const press = (selector, key) => env.run((/** @type {any} */ win) => {
    win.document.querySelector(selector).dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  /** @param {string} selector */
  const click = selector => env.click(selector);
  /** What the page's last render counted, for the results bar (session-overview.js keeps it). @param {{ total: number, runningIds: string[] } | null} results */
  const setResults = results => env.run((/** @type {any} */ win) => { win.eval('ovState').results = results ? { total: results.total, runningIds: [...results.runningIds] } : null; });
  /** The tab, as app.js shows it. */
  const showTab = () => env.run((/** @type {any} */ win) => { win.activeTab = 'sessions'; win.showOverviewTab(); });
  return { env, w, log, snap, state, check, pick, type, commit, press, click, setResults, showTab, legacy };
}

/** @typedef {PanelPage} PanelPageType */
module.exports = { loadPanelPage, SESSIONS, PROJECTS, GOLDENS, legacyPanel };
