// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session tab's split panes (tile-view: layouts of 1 to 12 panes, focus,
// Maximize, Remove from split, a divider dragged, a session dropped beside
// another, Split, the focus keys, an exit, a re-key, the pane headers and
// #terminal-header's buttons) driven through the page's globals only, so the
// same scenarios run against the legacy tile-view.js and its TypeScript
// replacement (test/tile-view-golden.test.js). Goldens:
// testing/golden/r17/__goldens__/tiles-*.json.
const fs = require('node:fs');
const path = require('node:path');

const LEGACY_DIR = path.resolve(__dirname, '../../../src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');
const { must } = require('../../must.ts');
const GOLDENS = path.join(__dirname, '__goldens__');

const PAGE = `<!doctype html><html><head></head><body>
<div id="terminal-area"><div id="terminal-header"><span id="terminal-header-id"></span><div id="terminal-header-controls"><button id="terminal-stop-btn">Stop</button></div></div><div id="terminals"></div></div>
<div id="sidebar-content"></div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/** Whether the legacy tile-view.js is still there (phase A) or gone (phase B). */
const legacyTileView = () => fs.existsSync(legacyOrClassic(LEGACY_DIR, 'tile-view.js'));

/**
 * The page: icons.js, the converted modules the view uses (layout model,
 * split) and the view itself, the legacy script or the TypeScript one.
 * @param {import('./types').TileGolden} golden testing/golden
 * @param {{ sessions?: number, running?: string[], extra?: Record<string, unknown> }} [opts]
 * @returns {Promise<import('./types').TilePage>}
 */
async function loadTilePage(golden, { sessions = 4, running, extra = {} } = {}) {
  const { rendererScript, LEGACY } = require('../../renderer-classic');
  const legacy = legacyTileView();
  const modules = ['tile-layout-model.js', 'session-split.js', ...(legacy ? [] : ['tile-view.js'])];
  const converted = rendererScript({
    modules: modules.flatMap(name => LEGACY[name].modules),
    install: modules.flatMap(name => LEGACY[name].install || []),
  });
  const scripts = ['icons.js', ...(legacy ? ['tile-view.js'] : [])];
  const html = PAGE.replace('SCRIPTS', scripts.map(src => `<script src="${src}"></script>`).join('\n'));
  /** @type {string[]} */
  const log = [];
  const env = await golden.loadLegacy({
    html,
    scripts,
    primitives: false,
    beforeScripts: page => {
      const w = page.window;
      const doc = w.document;
      const ids = Array.from({ length: sessions }, (/** @type {unknown} */ _, i) => `S${i + 1}-0000-aaaa-bbbb`);
      const live = new Set(running || ids);
      w.sessionMap = new w.Map();
      w.openSessions = new w.Map();
      for (const [i, id] of ids.entries()) {
        const session = { sessionId: id, name: `Session ${i + 1}`, projectPath: '/demo/app', runtime: i % 3 === 2 ? 'codex' : 'claude', modified: 0, commands: i % 2 === 0, improve: i % 2 === 1 };
        w.sessionMap.set(id, session);
        if (!live.has(id)) continue;
        const element = doc.createElement('div');
        element.className = 'terminal-container';
        element.dataset.sessionId = id;
        const xterm = doc.createElement('textarea');
        xterm.className = 'xterm-helper-textarea';
        element.appendChild(xterm);
        doc.getElementById('terminals').appendChild(element);
        w.openSessions.set(id, {
          session, element, closed: false,
          terminal: { focus: () => { log.push(`focus ${id.slice(0, 2)}`); xterm.focus(); }, scrollToBottom: () => log.push(`bottom ${id.slice(0, 2)}`) },
        });
      }
      w.activeSessionId = null;
      w.activePtyIds = new w.Set([...live]);
      w.sessionBusyState = new w.Map();
      w.ideLostSessions = new w.Set();
      w.terminalsEl = doc.getElementById('terminals');
      w.terminalArea = doc.getElementById('terminal-area');
      w.gridViewActive = false;
      w.isMac = true;
      w.filePanelState = new w.Map();
      w.currentPanelSessionId = null;
      w.commandPalette = null;
      const short = (/** @type {string} */ id) => String(id).slice(0, 2);
      w.setActiveSession = id => { log.push(`setActiveSession ${short(id)}`); w.activeSessionId = id; };
      w.clearNotifications = id => log.push(`clearNotifications ${short(id)}`);
      w.showTerminalHeader = s => log.push(`showTerminalHeader ${short(s.sessionId)}`);
      w.isAtBottom = () => true;
      w.safeFit = e => log.push(`safeFit ${short(e.session.sessionId)}`);
      w.fitAndScroll = e => log.push(`fitAndScroll ${short(e.session.sessionId)}`);
      w.cleanDisplayName = s => s;
      w.sessionTitle = s => `${s.name}`;
      w.sessionMenuItems = s => [{ label: `Rename ${short(s.sessionId)}` }, { label: 'Star session' }];
      w.showContextMenu = (items, at) => {
        const where = at && at.anchor ? `anchor ${at.anchor.className || at.anchor.id}` : `at ${at && at.x},${at && at.y}`;
        log.push(`menu [${items.map(item => (item.sep ? '-' : item.label + (item.submenu ? `>${item.submenu.length}` : ''))).join('|')}] ${where}`);
        w.lastMenu = items;
      };
      w.confirmAndStopSession = id => log.push(`stop ${short(id)}`);
      w.popOutSession = id => log.push(`popOut ${short(id)}`);
      w.showSessionWindow = id => log.push(`showSessionWindow ${short(id)}`);
      w.openSession = s => { log.push(`openSession ${short(s.sessionId)}`); return Promise.resolve(); };
      w.projectForSession = () => null;
      w.terminalGpu = { touch: id => log.push(`gpu.touch ${short(id)}`) };
      w.sessionHasCommandCatalog = s => !!s.commands;
      w.sessionCanImprove = s => !!s.improve;
      w.openCommandPalette = () => log.push('openCommandPalette');
      w.openPromptImprover = () => log.push('openPromptImprover');
      w.toggleProjectBrowser = () => log.push('toggleProjectBrowser');
      // tile-view.ts imports these (R23) where the script checked typeof: the Session tab is not in this page.
      w.sessionsTabUnavailable = () => true;
      w.startSessionDrag = e => e.preventDefault();
      w.LAUNCH_CLIS = ['claude', 'codex', 'opencode'];
      w.harnessLabel = id => id;
      let launched = 0;
      w.resolveDefaultSessionOptions = async () => ({ model: 'sonnet' });
      w.launchNewSession = async (project, options) => {
        launched++;
        log.push(`launchNewSession ${project.projectPath} ${options.runtime}`);
        return `N${launched}`;
      };
      // showSession (terminal-manager) in short: the single view, then its hook.
      w.showSession = id => {
        log.push(`showSession ${short(id)}`);
        const entry = w.openSessions.get(id);
        if (!entry) return;
        for (const el of doc.querySelectorAll('.terminal-container.visible')) el.classList.remove('visible');
        entry.element.classList.add('visible');
        w.activeSessionId = id;
        if (typeof w.syncTileLayout === 'function') w.syncTileLayout(id);
      };
      let uuid = 0;
      try { Object.defineProperty(w, 'crypto', { configurable: true, value: { randomUUID: () => `uuid-${++uuid}` } }); } catch {}
      Object.assign(w, extra);
      w.eval(converted);
    },
  });
  const w = env.window;
  /** What the page's own state says, beside the HTML. */
  const state = () => {
    const tileState = env.eval('tileState');
    const active = env.document.activeElement;
    /** @type {unknown} */
    const tree = tileState.tree && JSON.parse(JSON.stringify(tileState.tree));
    return {
      log: log.splice(0),
      activeSessionId: w.activeSessionId,
      tile: { layoutId: tileState.layoutId, focusedId: tileState.focusedId, zoomedId: tileState.zoomedId, tree, panes: [...tileState.panes.keys()] },
      keys: active === env.document.body ? 'body' : `${active.tagName.toLowerCase()}${active.id ? '#' + active.id : ''}${active.closest('[data-session-id]') ? ' in ' + must(active.closest('[data-session-id]').dataset.sessionId).slice(0, 2) : ''}`,
      storage: env.localStorage.getItem('tileLayouts.v1'),
    };
  };
  const snap = () => ({ html: env.html('#terminal-area'), calls: env.fake.take(), ...state() });
  const ids = Array.from({ length: sessions }, (/** @type {unknown} */ _, i) => `S${i + 1}-0000-aaaa-bbbb`);
  return { env, w, log, snap, ids, legacy: legacyTileView() };
}

/**
 * A tree of `ids`, split the way repeated Splits of the last pane make it (dwindle), saved as one layout.
 * @param {import('./types').TilePage} page
 * @param {string[]} ids
 * @param {string[]} [directions]
 */
function saveLayout(page, ids, directions = []) {
  const { w } = page;
  /** @type {import('./types').TileNode} */
  let tree = { session: must(must(ids[0])) };
  for (let i = 1; i < ids.length; i++) tree = w.splitTile(tree, must(ids[i - 1]), must(ids[i]), { direction: directions[i - 1] || 'auto' });
  if (ids.length > 1) w.tileStore().set('layout-test', tree, 'main');
  return tree;
}

/**
 * Events, as a user makes them.
 * @param {import('./types').TilePage} page
 * @param {Element} el
 * @param {string} type
 * @param {object} [init]
 */
function mouse(page, el, type, init = {}) {
  const { w } = page;
  el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
}
/**
 * @param {import('./types').TilePage} page
 * @param {Element} el
 * @param {string} type
 * @param {object} [init]
 */
function pointer(page, el, type, init = {}) {
  const { w } = page;
  const event = new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  el.dispatchEvent(event);
}
/**
 * @param {import('./types').TilePage} page
 * @param {Element} target
 * @param {string} keyName
 * @param {object} [mods]
 */
function key(page, target, keyName, mods = {}) {
  const { w } = page;
  target.dispatchEvent(new w.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...mods }));
}
/**
 * @param {import('./types').TilePage} page
 * @param {string} id
 */
const pane = (page, id) => page.env.document.querySelector(`.tile-pane[data-session-id="${id}"]`);

/** @type {Record<string, (golden: import('./types').TileGolden) => Promise<object>>} */
const SCENARIOS = {};

for (const count of [1, 2, 3, 4, 5, 6, 8, 12]) {
  SCENARIOS[`layout-${count}`] = async golden => {
    const page = await loadTilePage(golden, { sessions: count });
    /** @type {object[]} */ const steps = [];
    saveLayout(page, page.ids, count === 4 ? ['right', 'down', 'auto'] : []);
    page.w.showSession(must(page.ids[0]));
    steps.push({ step: 'shown', ...page.snap() });
    await page.env.tick(2100);
    steps.push({ step: 'dots', ...page.snap() });
    page.w.showSession(must(page.ids[count - 1]));
    steps.push({ step: 'last shown', ...page.snap() });
    page.env.close();
    return { steps };
  };
}

SCENARIOS['focus-and-maximize'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 3 });
  /** @type {object[]} */ const steps = [];
  saveLayout(page, page.ids);
  page.w.showSession(must(page.ids[0]));
  page.snap();
  mouse(page, pane(page, must(page.ids[1])).querySelector('.tile-pane-body'), 'mousedown');
  steps.push({ step: 'press in pane 2', ...page.snap() });
  mouse(page, pane(page, must(page.ids[2])).querySelector('.tile-pane-name'), 'mousedown');
  steps.push({ step: 'press on header 3', ...page.snap() });
  pane(page, must(page.ids[1])).querySelector('.tile-btn-max').click();
  steps.push({ step: 'maximize 2', ...page.snap() });
  mouse(page, pane(page, must(page.ids[1])).querySelector('.tile-pane-header'), 'dblclick');
  steps.push({ step: 'double-click header 2', ...page.snap() });
  pane(page, must(page.ids[0])).querySelector('.tile-pane-ide').dispatchEvent(new page.w.FocusEvent('focusin', { bubbles: true }));
  pane(page, must(page.ids[0])).querySelector('.xterm-helper-textarea').focus();
  steps.push({ step: 'typing in pane 1', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['remove-and-close'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 4 });
  /** @type {object[]} */ const steps = [];
  saveLayout(page, page.ids);
  page.w.showSession(must(page.ids[2]));
  page.snap();
  pane(page, must(page.ids[2])).querySelector('.tile-btn-remove').click();
  steps.push({ step: 'remove the focused pane 3', ...page.snap() });
  page.w.removeFromSplit(must(page.ids[3]));
  steps.push({ step: 'remove pane 4', ...page.snap() });
  page.w.removeFromSplit(must(page.ids[0]));
  steps.push({ step: 'remove pane 1: one left, shown alone', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['drag-divider'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 3 });
  /** @type {object[]} */ const steps = [];
  saveLayout(page, page.ids, ['right', 'down']);
  page.w.showSession(must(page.ids[0]));
  page.snap();
  const root = page.env.document.querySelector('.tile-root');
  Reflect.set(root, 'getBoundingClientRect', () => ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600, x: 0, y: 0 }));
  const dividers = page.env.document.querySelectorAll('.tile-divider');
  const outer = must(dividers[0]);
  const inner = must(dividers[1]);
  pointer(page, outer, 'pointerdown', { clientX: 500, clientY: 300 });
  steps.push({ step: 'press the outer divider', ...page.snap() });
  pointer(page, outer, 'pointermove', { clientX: 700, clientY: 300 });
  steps.push({ step: 'move it to 70%', ...page.snap() });
  pointer(page, outer, 'pointermove', { clientX: 990, clientY: 300 });
  steps.push({ step: 'past the limit', ...page.snap() });
  pointer(page, outer, 'pointerup', { clientX: 990, clientY: 300 });
  steps.push({ step: 'let go', ...page.snap() });
  pointer(page, inner, 'pointerdown', { clientX: 900, clientY: 300 });
  pointer(page, inner, 'pointermove', { clientX: 900, clientY: 120 });
  pointer(page, inner, 'pointerup', { clientX: 900, clientY: 120 });
  steps.push({ step: 'the inner divider up', ...page.snap() });
  pointer(page, inner, 'pointerdown', { clientX: 900, clientY: 300, button: 2 });
  steps.push({ step: 'a right press does nothing', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['drop-and-split'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 5 });
  /** @type {object[]} */ const steps = [];
  saveLayout(page, page.ids.slice(0, 3));
  page.w.showSession(must(page.ids[0]));
  page.snap();
  steps.push({ step: 'drop 3 left of 1', placed: page.w.placeTileDrop(must(page.ids[0]), must(page.ids[2]), 'left'), ...page.snap() });
  steps.push({ step: 'drop 4 (alone) below 2', placed: page.w.placeTileDrop(must(page.ids[1]), must(page.ids[3]), 'down'), ...page.snap() });
  steps.push({ step: 'drop on itself', placed: page.w.placeTileDrop(must(page.ids[1]), must(page.ids[1]), 'down'), ...page.snap() });
  steps.push({ step: 'split 2 down with 5', placed: page.w.placeTileSplit(must(page.ids[1]), must(page.ids[4]), { direction: 'down' }), ...page.snap() });
  steps.push({ step: 'drop target', target: (() => { const t = page.w.tileDropTargetAt(pane(page, must(page.ids[0])).querySelector('.tile-pane-body')); return t && { id: t.id, rect: t.rect ?? null }; })(), ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['split-buttons'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 2 });
  /** @type {object[]} */ const steps = [];
  saveLayout(page, page.ids);
  page.w.showSession(must(page.ids[0]));
  page.snap();
  pane(page, must(page.ids[1])).querySelector('.tile-btn-split').click();
  steps.push({ step: 'Split of pane 2: its menu', ...page.snap() });
  must(page.w.lastMenu[0]).onClick();
  await page.env.settle();
  steps.push({ step: 'Like this session', ...page.snap() });
  pane(page, must(page.ids[0])).querySelector('.tile-btn-more').click();
  steps.push({ step: 'more of pane 1', ...page.snap() });
  mouse(page, pane(page, must(page.ids[0])).querySelector('.tile-pane-header'), 'contextmenu', { clientX: 40, clientY: 50 });
  steps.push({ step: 'right click on header 1', ...page.snap() });
  must(page.w.lastMenu[1]).onClick();
  steps.push({ step: 'its Remove from split', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['pane-header-states'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 4, running: ['S1-0000-aaaa-bbbb', 'S2-0000-aaaa-bbbb', 'S3-0000-aaaa-bbbb'] });
  /** @type {object[]} */ const steps = [];
  const { w, ids } = page;
  saveLayout(page, ids);
  w.activePtyIds.delete(must(ids[2]));
  w.sessionBusyState.set(must(ids[1]), true);
  w.ideLostSessions.add(must(ids[0]));
  w.filePanelState.set(must(ids[0]), { mcpActive: true, explorerVisible: true });
  w.currentPanelSessionId = must(ids[0]);
  w.openSessions.get(must(ids[0])).shadow = {};
  w.showSession(must(ids[0]));
  steps.push({ step: 'running IDE off, busy, stopped, closed', ...page.snap() });
  w.sessionMap.get(must(ids[1])).archived = true;
  await page.env.tick(2100);
  steps.push({ step: 'archived once shown', ...page.snap() });
  pane(page, must(ids[0])).querySelector('.tile-btn-window').click();
  pane(page, must(ids[0])).querySelector('.tile-btn-files').click();
  pane(page, must(ids[0])).querySelector('.tile-btn-commands').click();
  pane(page, must(ids[1])).querySelector('.tile-btn-improve').click();
  pane(page, must(ids[0])).querySelector('.tile-btn-stop').click();
  await page.env.settle();
  steps.push({ step: 'the buttons', ...page.snap() });
  const resume = pane(page, must(ids[3])).querySelector('.tile-resume-btn');
  resume.click();
  steps.push({ step: 'Resume of the closed pane', disabled: resume.hasAttribute('disabled'), ...page.snap() });
  await page.env.settle();
  steps.push({ step: 'resumed', disabled: resume.hasAttribute('disabled'), ...page.snap() });
  w.sessionBusyState.set(must(ids[1]), false);
  await page.env.emit('onCliBusyState', must(ids[1]), false);
  await page.env.tick(1);
  steps.push({ step: 'busy state', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['keys'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 4 });
  /** @type {object[]} */ const steps = [];
  saveLayout(page, page.ids, ['right', 'down', 'auto']);
  page.w.showSession(must(page.ids[0]));
  page.snap();
  const body = page.env.document.body;
  key(page, body, 'ArrowRight', { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Right', ...page.snap() });
  key(page, body, 'ArrowDown', { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Down', ...page.snap() });
  key(page, body, 'ArrowLeft', { ctrlKey: true, altKey: true });
  steps.push({ step: 'Ctrl+Alt+Left on a Mac: nothing', ...page.snap() });
  key(page, page.env.document.getElementById('elsewhere'), 'ArrowLeft', { metaKey: true, altKey: true });
  steps.push({ step: 'from a field outside: nothing', ...page.snap() });
  key(page, body, 'ArrowLeft', { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Left', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['exit-and-rekey'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 4 });
  /** @type {object[]} */ const steps = [];
  const { w, ids, env } = page;
  saveLayout(page, ids);
  w.showSession(must(ids[1]));
  page.snap();
  // A plain terminal ends: gone from sessionMap, its pane leaves.
  w.sessionMap.delete(must(ids[1]));
  await env.emit('onProcessExited', must(ids[1]));
  w.openSessions.get(must(ids[1])).element.remove();
  w.openSessions.delete(must(ids[1]));
  w.activePtyIds.delete(must(ids[1]));
  await env.tick(1);
  steps.push({ step: 'terminal 2 ended', ...page.snap() });
  // A CLI stops: it keeps its pane, stopped.
  await env.emit('onProcessExited', must(ids[2]));
  w.openSessions.get(must(ids[2])).element.remove();
  w.openSessions.delete(must(ids[2]));
  w.activePtyIds.delete(must(ids[2]));
  await env.tick(1);
  steps.push({ step: 'CLI 3 stopped', ...page.snap() });
  // Codex's real id arrives.
  const real = 'R4-1111-cccc-dddd';
  w.sessionMap.set(real, { ...w.sessionMap.get(must(ids[3])), sessionId: real });
  w.openSessions.set(real, w.openSessions.get(must(ids[3])));
  await env.emit('onSessionDetected', must(ids[3]), real);
  await env.tick(1);
  steps.push({ step: 'session 4 re-keyed', ...page.snap() });
  await env.emit('onSessionForked', 'nope', 'nope2');
  await env.tick(1);
  steps.push({ step: 'an unknown fork', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['header-buttons'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 2 });
  /** @type {object[]} */ const steps = [];
  const { w, ids, env } = page;
  const controls = () => env.html('#terminal-header-controls');
  steps.push({ step: 'before DOMContentLoaded', controls: controls(), ...page.snap() });
  w.activeSessionId = must(ids[0]);
  w.installTileHeaderButtons();
  steps.push({ step: 'installed, session 1', controls: controls(), ...page.snap() });
  env.document.getElementById('terminal-split-btn').click();
  steps.push({ step: 'Split', controls: controls(), ...page.snap() });
  env.document.getElementById('terminal-popout-btn').click();
  env.document.getElementById('terminal-more-btn').click();
  steps.push({ step: 'Open in new window, More', controls: controls(), ...page.snap() });
  w.openSessions.get(must(ids[0])).shadow = {};
  w.sessionMap.get(must(ids[1])).archived = true;
  env.document.getElementById('terminal-header-id').textContent = 'changed';
  await env.settle();
  steps.push({ step: 'shadowed: Show window', controls: controls(), ...page.snap() });
  w.activeSessionId = must(ids[1]);
  w.refreshTileHeaderButtons();
  steps.push({ step: 'archived session', controls: controls(), ...page.snap() });
  w.activeSessionId = null;
  w.refreshTileHeaderButtons();
  steps.push({ step: 'no session', controls: controls(), ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['blocked'] = async golden => {
  const page = await loadTilePage(golden, { sessions: 3 });
  /** @type {object[]} */ const steps = [];
  const { w, ids } = page;
  saveLayout(page, ids);
  w.showSession(must(ids[0]));
  page.snap();
  w.gridViewActive = true;
  steps.push({ step: 'grid on: focus, zoom, drop refused', focus: w.focusTilePane(must(ids[1])), zoom: w.toggleTileZoom(must(ids[1])), drop: w.placeTileDrop(must(ids[0]), must(ids[2]), 'left'), ...page.snap() });
  w.gridViewActive = false;
  w.unmountTileView();
  steps.push({ step: 'unmounted', ...page.snap() });
  w.showSession(must(ids[2]));
  steps.push({ step: 'shown again', ...page.snap() });
  page.env.close();
  return { steps };
};

module.exports = { SCENARIOS, GOLDENS, loadTilePage, legacyTileView };
