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
const assert = require('node:assert/strict');
const { byId, makePage, state, scenario, ORDER, show, done } = require('./helpers/grid-view-golden-rig');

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
  await env.run((win) => {
    win.wrapInGridCard('e1');
    win.wrapInGridCard('n1');
    win.wrapInGridCard('b2');
    win.wrapInGridCard('nobody');
  });
  const wrapped = state(env);
  assert.deepEqual(done(env), []);
  return { first, wrapped };
});

scenario('wrapInGridCard outside the grid view and for a session that only the entry knows', 'wrap-outside', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'c1'], running: ['a1'] });
  env.eval('sessionMap.delete("c1")');
  await env.run((win) => {
    win.wrapInGridCard('a1');
    win.wrapInGridCard('c1');
    win.wrapInGridCard('unknown');
  });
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
  const sel = (id) => `.grid-card[data-session-id="${id}"]`;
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
  env.window.toggleSessionOverview = () => {
    env.eval('__log.push(["toggleSessionOverview"])');
  };
  await env.dispatch(`${sel('a1')} .grid-card-header`, 'dblclick');
  out.headerDoubleClickOverview = state(env, { outside: outside.splice(0) });
  assert.deepEqual(done(env), []);
  return out;
});

scenario('focusGridCard', 'focus', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1', 'c1'], running: ['a1'], order: ORDER, sidebar: ['a1', 'b1', 'c1'] });
  env.eval(`sidebarContent.querySelector('[data-session-id="a1"]').classList.add('active')`);
  const scrolled = [];
  env.window.Element.prototype.scrollIntoView = function (opts) {
    scrolled.push([this.dataset.sessionId || this.className, opts]);
  };
  await show(env);
  scrolled.length = 0;
  const out = { shown: state(env) };
  await env.run((win) => win.focusGridCard('b1'));
  out.b1 = state(env, { scrolled: scrolled.splice(0) });
  await env.run((win) => win.focusGridCard('c1'));
  out.c1 = state(env, { scrolled: scrolled.splice(0) });
  await env.run((win) => win.focusGridCard('nobody'));
  out.nobody = state(env, { scrolled: scrolled.splice(0) });
  await env.run((win) => win.focusGridCard('b1'));
  out.b1Again = state(env, { scrolled: scrolled.splice(0) });
  assert.deepEqual(done(env), []);
  return out;
});

scenario('hideGridView and unwrapGridCards put the terminals back in #terminals', 'hide', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1', 'c1', 'c2'], running: ['a1'], order: ORDER, active: 'b1' });
  await show(env);
  env.eval('terminalsEl.style.gridTemplateColumns = "repeat(2, 1fr)"');
  const shown = state(env);
  await env.run((win) => win.hideGridView());
  const hidden = state(env);
  await env.run((win) => win.hideGridView());
  const again = state(env);
  // unwrapGridCards alone: headings and cards go, the terminals stay, classes drop.
  await show(env);
  await env.run((win) => win.unwrapGridCards());
  const unwrapped = state(env);
  assert.deepEqual(done(env), []);
  return { shown, hidden, again, unwrapped };
});

scenario('toggleGridView on its own', 'toggle', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1'], running: ['b1'], order: ORDER, active: 'a1' });
  const out = {};
  env.eval('terminalHeader.style.display = "block"');
  await env.run((win) => win.toggleGridView());
  await env.tick(40);
  out.on = state(env);
  env.eval('gridFocusedSessionId = "b1"');
  await env.run((win) => win.toggleGridView());
  out.offToFocused = state(env);
  await show(env);
  env.eval('gridFocusedSessionId = null; activeSessionId = "a1"');
  await env.run((win) => win.toggleGridView());
  out.offToActive = state(env);
  await show(env);
  env.eval('gridFocusedSessionId = "gone"; activeSessionId = "gone"');
  await env.run((win) => win.toggleGridView());
  out.offToNothing = state(env);
  assert.deepEqual(done(env), []);
  return out;
});

scenario('toggleGridView hands over to the Session Overview when the page has it', 'toggle-overview', async (mode) => {
  const calls = [];
  const env = await makePage(mode, {
    open: ['a1'],
    order: ORDER,
    extraGlobals: {
      toggleSessionOverview: () => {
        calls.push('overview');
        return 'handled';
      },
    },
  });
  const result = await env.run((win) => win.toggleGridView());
  const out = { result, calls, shown: state(env) };
  env.window.toggleSessionOverview = 'not a function';
  await env.run((win) => win.toggleGridView());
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
  await env.run((win) => win.updateGridColumns());
  out.inactive = terminals.style.gridTemplateColumns;
  await show(env);
  for (const w of [0, 400, 559, 560, 1000, 1188, 1189, 1800, 5000]) {
    width = w;
    await env.run((win) => win.updateGridColumns());
    out[`w${w}`] = terminals.style.gridTemplateColumns;
  }
  // No card at all: one column.
  await env.run((win) => win.unwrapGridCards());
  width = 3000;
  await env.run((win) => win.updateGridColumns());
  out.noCards = terminals.style.gridTemplateColumns;
  out.final = state(env);
  assert.deepEqual(done(env), []);
  return out;
});

scenario('initGridObservers watches #terminals', 'observers', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'b1'], order: ORDER });
  const terminals = env.document.getElementById('terminals');
  Object.defineProperty(terminals, 'clientWidth', { get: () => 1500, configurable: true });
  await env.run((win) => win.initGridObservers());
  const observed = env.observers.map((o) => o.type);
  // The ResizeObserver's callback is updateGridColumns.
  const resize = env.observers.find((o) => o.type === 'ResizeObserver');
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
