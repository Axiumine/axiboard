// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The made-up page and scenarios of test/grid-view*-golden.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const golden = require('../../testing/golden');
const srcPaths = require('../../testing/paths');

process.env.TZ = 'UTC';

const skip = golden.missingDeps();
const GOLDENS = path.join(__dirname, '..', '..', 'testing', 'golden', 'r17', '__goldens__');
const LEGACY_FILE = path.join(srcPaths.ROOT, 'src/renderer/legacy/grid-view.js');
const MODULE_FILE = path.join(srcPaths.ROOT, 'src/renderer/views/grid/grid-view.ts');
const MODES = [fs.existsSync(LEGACY_FILE) && 'legacy', fs.existsSync(MODULE_FILE) && 'ts'].filter(Boolean);

const PAGE = (withLegacy) => `<!doctype html><html><head></head><body>
<div id="sidebar-content"></div>
<div id="plan-viewer" style="display:block"></div><div id="stats-viewer" style="display:block"></div>
<div id="memory-viewer" style="display:block"></div><div id="settings-viewer" style="display:block"></div>
<div id="process-viewer" style="display:block"></div><div id="jsonl-viewer" style="display:block"></div>
<div id="terminal-area" style="display:none">
  <div id="placeholder"></div><div id="terminal-header"></div>
  <div id="grid-viewer" style="display:none;"><div id="grid-viewer-header"><span id="grid-viewer-title">Session Overview</span><span id="grid-viewer-count"></span></div></div>
  <div id="terminals"></div>
</div>
<script src="session-config.js"></script>
<script src="utils.js"></script>
<script src="icons.js"></script>
<script>
// app.js's lexical globals, and the logging stand-ins for the other scripts' functions.
const __log = [];
const openSessions = new Map();
const sessionMap = new Map();
let activeSessionId = null;
let gridViewActive = false;
let activePtyIds = new Set();
let sortedOrder = [];
let cachedProjects = [];
let activeTab = 'sessions';
let isMac = true;
let commandPalette = null;
const sidebarContent = document.getElementById('sidebar-content');
const terminalsEl = document.getElementById('terminals');
const terminalArea = document.getElementById('terminal-area');
const gridViewer = document.getElementById('grid-viewer');
const gridViewerCount = document.getElementById('grid-viewer-count');
const placeholder = document.getElementById('placeholder');
const terminalHeader = document.getElementById('terminal-header');
const planViewer = document.getElementById('plan-viewer');
const statsViewer = document.getElementById('stats-viewer');
const memoryViewer = document.getElementById('memory-viewer');
const settingsViewer = document.getElementById('settings-viewer');
const processViewer = document.getElementById('process-viewer');
const jsonlViewer = document.getElementById('jsonl-viewer');
function __describe(v) {
  if (v && v.nodeType === 1) return '<' + v.tagName.toLowerCase() + (v.className ? '.' + String(v.className).trim().split(/\\s+/).join('.') : '') + '>';
  return v === undefined ? null : v;
}
function __stub(name, result) {
  return (...args) => { __log.push([name, ...args.map(__describe)]); return typeof result === 'function' ? result(...args) : result; };
}
function setActiveSession(id) { __log.push(['setActiveSession', id]); activeSessionId = id; }
function clearNotifications(id) { __log.push(['clearNotifications', id]); }
function updateRunningIndicators() { __log.push(['updateRunningIndicators']); }
function confirmAndStopSession(id) { __log.push(['confirmAndStopSession', id]); }
function fitAndScroll(entry) { __log.push(['fitAndScroll', entry.session.sessionId]); }
function showSession(id) { __log.push(['showSession', id]); }
function closeCommandPalette() { __log.push(['closeCommandPalette']); }
function openCommandPalette(opts) { __log.push(['openCommandPalette', __describe(opts.anchor)]); }
function openPromptImprover(opts) { __log.push(['openPromptImprover', __describe(opts.anchor)]); }
function sessionHasCommandCatalog(session) { return !!session.commands; }
function sessionCanImprove(session) { return session.canImprove !== false; }
function projectsTabNavRows() { return document.querySelectorAll('#projects-rows .session-item[data-session-id]'); }
// Terminals as createTerminalEntry makes them, without xterm.
function __open(session, closed) {
  sessionMap.set(session.sessionId, session);
  const element = document.createElement('div');
  element.className = 'terminal-container';
  element.dataset.terminal = session.sessionId;
  terminalsEl.appendChild(element);
  openSessions.set(session.sessionId, { element, terminal: { focus() { __log.push(['terminal.focus', session.sessionId]); } }, session, closed: !!closed });
}
function __sidebar(ids) {
  sidebarContent.innerHTML = ids.map(id => '<div class="session-item" data-session-id="' + id + '"></div>').join('');
}
</script>
${withLegacy ? '<script src="grid-view.js"></script>' : ''}
</body></html>`;

function installTs(env) {
  const { legacyScript } = require('../../testing/renderer-classic');
  env.window.eval(legacyScript('grid-view.js'));
}

const SESSIONS = [
  { sessionId: 'a1', name: 'Fix the login bug', projectPath: '/work/alpha', modified: '2025-12-31T23:30:00Z', commands: true },
  { sessionId: 'a2', aiTitle: 'Refactor <b>billing</b> module', projectPath: '/work/alpha', modified: '2025-12-31T10:00:00Z', canImprove: false },
  { sessionId: 'b1', summary: 'Implement the following plan: add search', projectPath: '/work/beta', modified: '2025-12-20T10:00:00Z', commands: true },
  { sessionId: 'b2', name: 'zsh', type: 'terminal', projectPath: '/work/beta', modified: '2025-12-31T23:59:30Z' },
  { sessionId: 'c1', name: 'Docs pass', projectPath: '/work/gamma', modified: '2025-11-02T10:00:00Z' },
  { sessionId: 'c2', name: 'Shell', type: 'terminal', projectPath: '/work/gamma', modified: '2025-12-31T22:00:00Z' },
  { sessionId: 'd1', name: 'Release notes', projectPath: '/work/delta', modified: '2025-12-30T10:00:00Z', commands: true },
  { sessionId: 'd2', name: 'Perf', projectPath: '/work/delta', modified: '2025-12-29T10:00:00Z' },
  { sessionId: 'n1', name: 'No folder', projectPath: '', modified: '2025-12-31T20:00:00Z' },
  { sessionId: 'n2', name: 'Missing folder', projectPath: null, modified: '2025-12-31T21:00:00Z' },
  { sessionId: 'e1', name: 'Extra one', projectPath: '/work/epsilon', modified: '2025-12-28T10:00:00Z' },
  { sessionId: 'e2', name: 'Extra two', projectPath: '/work/epsilon', modified: '2025-12-27T10:00:00Z' },
];
const byId = Object.fromEntries(SESSIONS.map((s) => [s.sessionId, s]));

/**
 * One page. `open`: session ids with a terminal ('!' prefix: a closed one);
 * `sidebar`: the sidebar's order (default: `open`); `running`: ids with a
 * running pty; `order`: sortedOrder's project paths; `projects`: cachedProjects.
 */
async function makePage(mode, { open = [], sidebar, running = [], order = [], projects, active = null, extraGlobals = {}, tab = 'sessions', mac = true, localStorage } = {}) {
  const env = await golden.loadLegacy({
    html: PAGE(mode === 'legacy'),
    page: 'index',
    localStorage,
    beforeScripts: mode === 'ts' ? installTs : undefined,
    globals: { ...extraGlobals },
  });
  const ids = open.map((id) => id.replace(/^!/, ''));
  env.eval(`
    for (const [session, closed] of ${JSON.stringify(open.map((id) => [byId[id.replace(/^!/, '')], id.startsWith('!')]))}) __open(session, closed);
    __sidebar(${JSON.stringify(sidebar || ids)});
    activePtyIds = new Set(${JSON.stringify(running)});
    sortedOrder = ${JSON.stringify(order.map((projectPath) => ({ projectPath, itemIds: [] })))};
    cachedProjects = ${JSON.stringify(projects || order.map((projectPath) => ({ projectPath })))};
    activeSessionId = ${JSON.stringify(active)};
    activeTab = ${JSON.stringify(tab)};
    isMac = ${JSON.stringify(mac)};
  `);
  env.eval('__log.length = 0');
  return env;
}

/** Everything a grid scenario can change, as plain data. */
function state(env, extra = {}) {
  const take = () => {
    const log = env.eval('JSON.stringify(__log)');
    env.eval('__log.length = 0');
    return JSON.parse(log);
  };
  const snap = env.snapshot('body', { normalize: { skip: 'script' } });
  return {
    html: snap.html,
    calls: snap.calls,
    log: take(),
    storage: env.localStorage.dump(),
    globals: JSON.parse(
      env.eval(`JSON.stringify({
      gridViewActive,
      activeSessionId,
      gridFocusedSessionId,
      gridCards: [...gridCards].map(([id, card]) => [id, card.isConnected, card.dataset.sessionId]),
    })`),
    ),
    ...extra,
  };
}

/** Runs `body(mode)` for each mode the tree can run, the legacy one writing/checking the golden, the TypeScript one matching it. */
function scenario(title, name, body) {
  test(title, { skip: skip || false }, async () => {
    assert.ok(MODES.length > 0, 'neither grid-view.js nor views/grid/grid-view.ts exists');
    for (const mode of MODES) {
      const value = await body(mode);
      if (mode === 'legacy') golden.expectGolden(`grid-view-${name}`, value, { dir: GOLDENS });
      else golden.matchGolden(`grid-view-${name}`, value, { dir: GOLDENS });
    }
  });
}

const ORDER = ['/work/delta', '/work/beta', '/work/alpha', '/work/gamma'];

const show = async (env) => {
  await env.run((win) => win.showGridView());
  await env.tick(40);
};
const done = (env) => {
  const errors = env.errors.map(String);
  env.close();
  return errors;
};

module.exports = { byId, makePage, state, scenario, ORDER, show, done };
