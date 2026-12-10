// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session grid and the session navigation keys (R17: grid-view.js, now
// src/renderer/views/grid/grid-view.ts) on a made-up page: the same sessions,
// the same clicks and keys give the same DOM (#terminals, #grid-viewer, the
// sidebar), the same page-function calls (the log of the stubs below), the
// same saved state (localStorage) and the same globals as the legacy
// grid-view.js did. The goldens in testing/golden/r17/__goldens__/grid-view-*
// were captured from grid-view.js (expectGolden); while that file exists this
// test runs it first, then the TypeScript module through
// testing/renderer-classic.js (matchGolden).
process.env.TZ = 'UTC';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const golden = require('../testing/golden');
const srcPaths = require('../testing/paths');

const skip = golden.missingDeps();
const GOLDENS = path.join(__dirname, '..', 'testing', 'golden', 'r17', '__goldens__');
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
  const { legacyScript } = require('../testing/renderer-classic');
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
const byId = Object.fromEntries(SESSIONS.map(s => [s.sessionId, s]));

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
  const ids = open.map(id => id.replace(/^!/, ''));
  env.eval(`
    for (const [session, closed] of ${JSON.stringify(open.map(id => [byId[id.replace(/^!/, '')], id.startsWith('!')]))}) __open(session, closed);
    __sidebar(${JSON.stringify(sidebar || ids)});
    activePtyIds = new Set(${JSON.stringify(running)});
    sortedOrder = ${JSON.stringify(order.map(projectPath => ({ projectPath, itemIds: [] })))};
    cachedProjects = ${JSON.stringify(projects || order.map(projectPath => ({ projectPath })))};
    activeSessionId = ${JSON.stringify(active)};
    activeTab = ${JSON.stringify(tab)};
    isMac = ${JSON.stringify(mac)};
  `);
  env.eval('__log.length = 0');
  return env;
}

/** Everything a grid scenario can change, as plain data. */
function state(env, extra = {}) {
  const take = () => { const log = env.eval('JSON.stringify(__log)'); env.eval('__log.length = 0'); return JSON.parse(log); };
  const snap = env.snapshot('body', { normalize: { skip: 'script' } });
  return {
    html: snap.html,
    calls: snap.calls,
    log: take(),
    storage: env.localStorage.dump(),
    globals: JSON.parse(env.eval(`JSON.stringify({
      gridViewActive,
      activeSessionId,
      gridFocusedSessionId,
      gridCards: [...gridCards].map(([id, card]) => [id, card.isConnected, card.dataset.sessionId]),
    })`)),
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

const ALL = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2', 'd1', 'd2', 'n1', 'n2', 'e1', 'e2'];
const ORDER = ['/work/delta', '/work/beta', '/work/alpha', '/work/gamma'];

const show = async (env) => { await env.run(win => win.showGridView()); await env.tick(40); };
const done = (env) => { const errors = env.errors.map(String); env.close(); return errors; };

scenario('showGridView with no open session', 'show-0', async (mode) => {
  const env = await makePage(mode, { open: [] });
  const before = state(env);
  await show(env);
  const out = { before, shown: state(env) };
  assert.deepEqual(done(env), []);
  return out;
});

scenario('showGridView with one session (running, with Commands)', 'show-1', async (mode) => {
  const env = await makePage(mode, { open: ['a1'], running: ['a1'], order: ORDER });
  await show(env);
  const out = { shown: state(env) };
  assert.deepEqual(done(env), []);
  return out;
});

scenario('showGridView with three sessions across two projects, one stopped, one a terminal, the active one first', 'show-3', async (mode) => {
  const env = await makePage(mode, { open: ['b1', 'a1', 'b2'], sidebar: ['b1', 'a1', 'b2'], running: ['a1', 'b2'], order: ORDER, active: 'b2' });
  await show(env);
  const out = { shown: state(env) };
  assert.deepEqual(done(env), []);
  return out;
});

scenario('showGridView with twelve sessions: sidebar order, headings, closed ones and stragglers left out', 'show-12', async (mode) => {
  const sidebar = ['c1', 'a1', 'ghost', 'd1', 'a2', 'c2', 'b1', 'n1', 'b2', 'd2', 'a1', 'n2', 'e1', 'e2'];
  const env = await makePage(mode, {
    open: ['a1', 'a2', 'b1', 'b2', 'c1', 'c2', 'd1', 'd2', 'n1', 'n2', 'e1', '!e2'],
    sidebar,
    running: ['a1', 'b2', 'd1', 'e1'],
    order: ORDER,
    projects: [{ projectPath: '/work/gamma' }, { projectPath: '/work/zeta' }, { projectPath: '/work/alpha' }, { projectPath: '/work/delta' }, { projectPath: '/work/beta' }],
    active: 'zzz',
  });
  env.eval('window.jsonlSearch = { close(arg) { __log.push(["jsonlSearch.close", arg]); } }');
  await show(env);
  const out = { shown: state(env) };
  assert.deepEqual(done(env), []);
  return out;
});

scenario('showGridView without the optional page functions (no Commands, no Improve, no sortedOrder)', 'show-bare', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1', 'c1'], running: ['b1'] });
  // function declarations of a script cannot be deleted: hide them from typeof instead.
  env.window.sessionHasCommandCatalog = undefined;
  env.window.sessionCanImprove = undefined;
  await show(env);
  const out = { shown: state(env) };
  assert.deepEqual(done(env), []);
  return out;
});

scenario('showGridView with sessions in an order of sortedOrder that differs from the sidebar', 'show-order', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1', 'c1', 'd1'], order: ['/work/gamma', '/work/alpha'], projects: [{ projectPath: 'x' }, { projectPath: '/work/delta' }, { projectPath: '/work/gamma' }] });
  await show(env);
  const first = state(env);
  // A session opened while the grid shows: its heading goes where sortedOrder puts it.
  env.eval(`__open(${JSON.stringify(byId.e1)}); __open(${JSON.stringify(byId.n1)}); __open(${JSON.stringify(byId.b2)});`);
  await env.run(win => { win.wrapInGridCard('e1'); win.wrapInGridCard('n1'); win.wrapInGridCard('b2'); win.wrapInGridCard('nobody'); });
  const wrapped = state(env);
  assert.deepEqual(done(env), []);
  return { first, wrapped };
});

scenario('wrapInGridCard outside the grid view and for a session that only the entry knows', 'wrap-outside', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'c1'], running: ['a1'] });
  env.eval('sessionMap.delete("c1")');
  await env.run(win => { win.wrapInGridCard('a1'); win.wrapInGridCard('c1'); win.wrapInGridCard('unknown'); });
  const out = { wrapped: state(env) };
  assert.deepEqual(done(env), []);
  return out;
});

scenario('the card buttons and mouse handlers', 'card-clicks', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b2', 'c1'], running: ['a1', 'b2'], order: ORDER });
  await show(env);
  state(env);
  const out = {};
  const outside = [];
  env.document.addEventListener('mousedown', () => outside.push('mousedown'));
  env.document.addEventListener('click', () => outside.push('click'));
  env.document.addEventListener('dblclick', () => outside.push('dblclick'));
  const sel = id => `.grid-card[data-session-id="${id}"]`;
  await env.click(`${sel('a1')} .grid-card-stop-btn`);
  out.stop = state(env, { outside: outside.splice(0) });
  await env.click(`${sel('a1')} .grid-card-commands-btn`);
  out.commands = state(env, { outside: outside.splice(0) });
  env.eval(`commandPalette = { anchor: document.querySelector('${sel('a1')} .grid-card-commands-btn') }`);
  await env.click(`${sel('a1')} .grid-card-commands-btn`);
  out.commandsToggle = state(env, { outside: outside.splice(0) });
  env.eval('commandPalette = null');
  await env.click(`${sel('c1')} .grid-card-improve-btn`);
  out.improve = state(env, { outside: outside.splice(0) });
  await env.dispatch(`${sel('c1')} .grid-card-header`, 'mousedown');
  out.headerMouseDown = state(env, { outside: outside.splice(0) });
  await env.dispatch(`${sel('b2')} .grid-card-footer`, 'mousedown');
  out.footerMouseDown = state(env, { outside: outside.splice(0) });
  await env.dispatch(`${sel('a1')} .grid-card-name`, 'mousedown');
  out.nameMouseDown = state(env, { outside: outside.splice(0) });
  await env.dispatch(`${sel('c1')} .terminal-container`, 'focusin');
  out.terminalFocusIn = state(env, { outside: outside.splice(0) });
  await env.dispatch(`${sel('c1')} .terminal-container`, 'focusin');
  out.terminalFocusInAgain = state(env, { outside: outside.splice(0) });
  await env.dispatch(`${sel('a1')} .grid-card-header`, 'dblclick');
  out.headerDoubleClick = state(env, { outside: outside.splice(0) });
  await show(env);
  state(env);
  env.window.toggleSessionOverview = () => { env.eval('__log.push(["toggleSessionOverview"])'); };
  await env.dispatch(`${sel('a1')} .grid-card-header`, 'dblclick');
  out.headerDoubleClickOverview = state(env, { outside: outside.splice(0) });
  assert.deepEqual(done(env), []);
  return out;
});

scenario('focusGridCard', 'focus', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1', 'c1'], running: ['a1'], order: ORDER, sidebar: ['a1', 'b1', 'c1'] });
  env.eval(`sidebarContent.querySelector('[data-session-id="a1"]').classList.add('active')`);
  const scrolled = [];
  env.window.Element.prototype.scrollIntoView = function (opts) { scrolled.push([this.dataset.sessionId || this.className, opts]); };
  await show(env);
  scrolled.length = 0;
  const out = { shown: state(env) };
  await env.run(win => win.focusGridCard('b1'));
  out.b1 = state(env, { scrolled: scrolled.splice(0) });
  await env.run(win => win.focusGridCard('c1'));
  out.c1 = state(env, { scrolled: scrolled.splice(0) });
  await env.run(win => win.focusGridCard('nobody'));
  out.nobody = state(env, { scrolled: scrolled.splice(0) });
  await env.run(win => win.focusGridCard('b1'));
  out.b1Again = state(env, { scrolled: scrolled.splice(0) });
  assert.deepEqual(done(env), []);
  return out;
});

scenario('hideGridView and unwrapGridCards put the terminals back in #terminals', 'hide', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1', 'c1', 'c2'], running: ['a1'], order: ORDER, active: 'b1' });
  await show(env);
  env.eval('terminalsEl.style.gridTemplateColumns = "repeat(2, 1fr)"');
  const shown = state(env);
  await env.run(win => win.hideGridView());
  const hidden = state(env);
  await env.run(win => win.hideGridView());
  const again = state(env);
  // unwrapGridCards alone: headings and cards go, the terminals stay, classes drop.
  await show(env);
  await env.run(win => win.unwrapGridCards());
  const unwrapped = state(env);
  assert.deepEqual(done(env), []);
  return { shown, hidden, again, unwrapped };
});

scenario('toggleGridView on its own', 'toggle', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1'], running: ['b1'], order: ORDER, active: 'a1' });
  const out = {};
  env.eval('terminalHeader.style.display = "block"');
  await env.run(win => win.toggleGridView());
  await env.tick(40);
  out.on = state(env);
  env.eval('gridFocusedSessionId = "b1"');
  await env.run(win => win.toggleGridView());
  out.offToFocused = state(env);
  await show(env);
  env.eval('gridFocusedSessionId = null; activeSessionId = "a1"');
  await env.run(win => win.toggleGridView());
  out.offToActive = state(env);
  await show(env);
  env.eval('gridFocusedSessionId = "gone"; activeSessionId = "gone"');
  await env.run(win => win.toggleGridView());
  out.offToNothing = state(env);
  assert.deepEqual(done(env), []);
  return out;
});

scenario('toggleGridView hands over to the Session Overview when the page has it', 'toggle-overview', async (mode) => {
  const calls = [];
  const env = await makePage(mode, { open: ['a1'], order: ORDER, extraGlobals: { toggleSessionOverview: () => { calls.push('overview'); return 'handled'; } } });
  const result = await env.run(win => win.toggleGridView());
  const out = { result, calls, shown: state(env) };
  env.window.toggleSessionOverview = 'not a function';
  await env.run(win => win.toggleGridView());
  out.notAFunction = state(env);
  assert.deepEqual(done(env), []);
  return out;
});

scenario('updateGridColumns at a few widths', 'columns', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1', 'c1'], order: ORDER });
  const terminals = env.document.getElementById('terminals');
  let width = 0;
  Object.defineProperty(terminals, 'clientWidth', { get: () => width, configurable: true });
  const out = {};
  await env.run(win => win.updateGridColumns());
  out.inactive = terminals.style.gridTemplateColumns;
  await show(env);
  for (const w of [0, 400, 559, 560, 1000, 1188, 1189, 1800, 5000]) {
    width = w;
    await env.run(win => win.updateGridColumns());
    out[`w${w}`] = terminals.style.gridTemplateColumns;
  }
  // No card at all: one column.
  await env.run(win => win.unwrapGridCards());
  width = 3000;
  await env.run(win => win.updateGridColumns());
  out.noCards = terminals.style.gridTemplateColumns;
  out.final = state(env);
  assert.deepEqual(done(env), []);
  return out;
});

scenario('initGridObservers watches #terminals', 'observers', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1'], order: ORDER });
  const terminals = env.document.getElementById('terminals');
  Object.defineProperty(terminals, 'clientWidth', { get: () => 1500, configurable: true });
  await env.run(win => win.initGridObservers());
  const observed = env.observers.map(o => o.type);
  // The ResizeObserver's callback is updateGridColumns.
  const resize = env.observers.find(o => o.type === 'ResizeObserver');
  const out = { observed, callbackIsUpdate: typeof resize.observer.callback };
  await show(env);
  await env.settle();
  out.afterShow = terminals.style.gridTemplateColumns;
  terminals.style.gridTemplateColumns = '';
  resize.observer.callback();
  out.afterResize = terminals.style.gridTemplateColumns;
  terminals.style.gridTemplateColumns = '';
  terminals.appendChild(env.document.createElement('div'));
  await env.settle();
  out.afterMutation = terminals.style.gridTemplateColumns;
  assert.deepEqual(done(env), []);
  return out;
});

/** The cards' boxes: a layout of {id: [left, top, width, height]} as getBoundingClientRect answers. */
function layout(env, boxes) {
  for (const [id, [left, top, width, height]] of Object.entries(boxes)) {
    const card = env.document.querySelector(`.grid-card[data-session-id="${id}"]`);
    card.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
  }
}

const keyEvent = (env, key, extra = {}) => {
  const prevented = [];
  const e = { key, code: extra.code || key, type: 'keydown', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...extra, preventDefault() { prevented.push(true); } };
  return { e, prevented };
};

scenario('navigateSession and the order of the rows', 'nav-session', async (mode) => {
  const out = {};
  for (const [label, opts] of Object.entries({
    sessions: { tab: 'sessions' },
    projects: { tab: 'projects' },
  })) {
    const env = await makePage(mode, { open: ['a1', 'b1', 'c1', '!c2', 'd1'], sidebar: ['c1', 'a1', 'c2', 'a1', 'x9', 'd1', 'b1'], active: 'a1', ...opts });
    env.eval(`document.body.insertAdjacentHTML('beforeend', '<div id="projects-rows"><div class="session-item" data-session-id="d1"></div><div class="session-item" data-session-id="b1"></div><div class="session-item" data-session-id="a1"></div></div>')`);
    const run = async (fn) => { const r = await env.run(fn); return r; };
    const steps = {};
    steps.ids = await run(win => win.getOrderedOpenSessionIds());
    steps.rows = await run(win => [...win.sessionNavRows()].map(el => el.dataset.sessionId));
    await run(win => win.navigateSession(1));
    steps.next = state(env);
    await run(win => win.navigateSession(-1));
    steps.prev = state(env);
    await run(win => win.navigateSession(-1));
    steps.wrap = state(env);
    env.eval('activeSessionId = "not open"');
    await run(win => win.navigateSession(1));
    steps.unknownCurrent = state(env);
    // The grid: the focused card is the current one, and focusGridCard moves it.
    await show(env);
    state(env);
    env.eval('gridFocusedSessionId = "b1"');
    await run(win => win.navigateSession(1));
    steps.gridNext = state(env);
    await run(win => win.navigateSession(-1));
    steps.gridPrev = state(env);
    out[label] = steps;
    assert.deepEqual(done(env), []);
  }
  // Nothing open: nothing happens.
  const empty = await makePage(mode, { open: [], sidebar: ['a1'], active: 'a1' });
  await empty.run(win => win.navigateSession(1));
  out.empty = state(empty);
  // The page replaces navigateSession (session windows): the keys go through the replacement.
  const patched = await makePage(mode, { open: ['a1', 'b1'], active: 'a1' });
  const seen = [];
  patched.window.navigateSession = (direction) => { seen.push(direction); };
  const { e } = keyEvent(patched, ']', { code: 'BracketRight', metaKey: true, shiftKey: true });
  out.patched = { handled: await patched.run(win => win.handleSessionNavKey(e)), seen, state: state(patched) };
  assert.deepEqual(done(empty), []);
  assert.deepEqual(done(patched), []);
  return out;
});

scenario('navigateGrid moves between cards by their position', 'nav-grid', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'a2', 'b1', 'c1', 'd1', 'd2'], order: ORDER, active: 'a1' });
  const out = {};
  await run0(env, win => win.navigateGrid('right'));
  out.notInGrid = state(env);
  await show(env);
  state(env);
  // Two rows of three cards, then a lone one under the first.
  layout(env, { a1: [0, 0, 500, 300], a2: [520, 0, 500, 300], b1: [1040, 0, 500, 300], c1: [0, 320, 500, 300], d1: [520, 320, 500, 300], d2: [0, 700, 500, 300] });
  const steps = [];
  const go = async (dir) => { await run0(env, win => win.navigateGrid(dir)); steps.push([dir, state(env).globals.gridFocusedSessionId]); };
  env.eval('gridFocusedSessionId = "a1"');
  for (const dir of ['right', 'right', 'right', 'down', 'left', 'left', 'down', 'down', 'up', 'up', 'up', 'left', 'sideways']) await go(dir);
  out.steps = steps;
  // A focus that is no card: the first card takes it.
  env.eval('gridFocusedSessionId = "nobody"; activeSessionId = "nobody2"');
  await run0(env, win => win.navigateGrid('down'));
  out.noCurrent = state(env);
  // Closing every card: nothing to do.
  await run0(env, win => win.unwrapGridCards());
  env.eval('gridViewActive = true');
  await run0(env, win => win.navigateGrid('down'));
  out.noCards = state(env);
  assert.deepEqual(done(env), []);
  return out;
});
async function run0(env, fn) { return env.run(fn); }

scenario('the session navigation keys', 'nav-keys', async (mode) => {
  const out = {};
  for (const mac of [true, false]) {
    const env = await makePage(mode, { open: ['a1', 'b1', 'c1'], active: 'b1', mac });
    const table = [];
    const keys = [
      ['Cmd+Shift+[', { key: '{', code: 'BracketLeft', shiftKey: true }],
      ['Cmd+Shift+]', { key: '}', code: 'BracketRight', shiftKey: true }],
      ['Cmd+Left', { key: 'ArrowLeft' }], ['Cmd+Right', { key: 'ArrowRight' }],
      ['Cmd+Up', { key: 'ArrowUp' }], ['Cmd+Down', { key: 'ArrowDown' }],
      ['Cmd+Shift+Left', { key: 'ArrowLeft', shiftKey: true }],
      ['Cmd+Alt+Left', { key: 'ArrowLeft', altKey: true }],
      ['Cmd+K', { key: 'k' }],
      ['plain Left', { key: 'ArrowLeft', noMod: true }],
      ['Cmd+Shift+[ keyup', { key: '{', code: 'BracketLeft', shiftKey: true, type: 'keyup' }],
      ['Cmd+Left keyup', { key: 'ArrowLeft', type: 'keyup' }],
    ];
    for (const [label, init] of keys) {
      const { noMod, ...rest } = init;
      const mod = noMod ? {} : mac ? { metaKey: true } : { ctrlKey: true };
      const { e, prevented } = keyEvent(env, rest.key, { ...rest, ...mod });
      const win = env.window;
      const row = {
        label,
        isSessionNavKey: win.isSessionNavKey(e),
        isLineJumpKey: win.isLineJumpKey(e),
        handled: win.handleSessionNavKey(e),
        prevented: prevented.length,
        log: JSON.parse(env.eval('JSON.stringify(__log.splice(0))')),
        active: env.eval('activeSessionId'),
      };
      table.push(row);
      env.eval('activeSessionId = "b1"');
    }
    out[mac ? 'mac' : 'other'] = table;
    // In the grid the arrows go to navigateGrid (the page's, looked up when the key comes).
    const moves = [];
    env.window.navigateGrid = dir => moves.push(dir);
    env.eval('gridViewActive = true');
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      const { e } = keyEvent(env, key, mac ? { metaKey: true } : { ctrlKey: true });
      env.window.handleSessionNavKey(e);
    }
    out[mac ? 'macGrid' : 'otherGrid'] = moves;
    assert.deepEqual(done(env), []);
  }
  return out;
});

scenario('isTextEditingTarget', 'text-target', async (mode) => {
  const env = await makePage(mode, {});
  const doc = env.document;
  const make = (html) => { const host = doc.createElement('div'); host.innerHTML = html; return host.firstChild; };
  const editable = make('<div contenteditable="true"></div>');
  Object.defineProperty(editable, 'isContentEditable', { value: true });
  const out = {
    input: env.window.isTextEditingTarget(make('<input>')),
    textarea: env.window.isTextEditingTarget(make('<textarea></textarea>')),
    select: env.window.isTextEditingTarget(make('<select></select>')),
    editable: env.window.isTextEditingTarget(editable),
    div: env.window.isTextEditingTarget(make('<div></div>')),
    button: env.window.isTextEditingTarget(make('<button></button>')),
    nul: env.window.isTextEditingTarget(null),
    undef: env.window.isTextEditingTarget(undefined),
  };
  assert.deepEqual(done(env), []);
  return out;
});
