// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview's dock (sessions docked beside the cards: dock, undock,
// split, resize, Maximize, the pane headers, focus and its keys, the dock saved
// in overview.prefs.v1, a project's own, exits and re-keys), driven through the
// page's globals and the page's own buttons, so the same scenarios run against
// the legacy session-overview-dock.js and its TypeScript replacement
// (test/overview-dock-golden.test.js). The page is the legacy
// session-overview.js (since R18a a converted module too) with the converted modules the dock stands
// on (layout model, split, tiles, the overview model) and stubs for what app.js
// gives. Goldens: testing/golden/r18a/__goldens__/dock-*.json.
const fs = require('node:fs');
const path = require('node:path');

const LEGACY_DIR = path.resolve(__dirname, '../../../src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');
const GOLDENS = path.join(__dirname, '__goldens__');

const PAGE = `<!doctype html><html><head></head><body>
<div id="main">
  <div id="terminal-area"><div id="terminal-header"><span id="terminal-header-id"></span></div><div id="terminals"></div></div>
  <div id="placeholder"></div>
</div>
<div id="sidebar-content"></div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/** Whether the legacy session-overview-dock.js is still there (phase A) or gone (phase B). */
const legacyDock = () => fs.existsSync(legacyOrClassic(LEGACY_DIR, 'session-overview-dock.js'));

const short = (/** @type {string | null} */ id) => String(id).slice(0, 2);

/**
 * The page.
 * @param {typeof import('../index')} golden testing/golden
 * @param {{ sessions?: number, running?: string[], localStorage?: Record<string, string>, extra?: Record<string, unknown>, project?: boolean }} [opts]
 */
async function loadDockPage(golden, { sessions = 5, running, localStorage = {}, extra = {} } = {}) {
  const { rendererScript, LEGACY } = require('../../renderer-classic');
  const legacy = legacyDock();
  const modules = ['session-overview-model.js', 'session-overview.js', 'tile-layout-model.js', 'session-split.js', 'tile-view.js', ...(legacy ? [] : ['session-overview-dock.js'])];
  const converted = rendererScript({
    modules: modules.flatMap(name => LEGACY[name].modules),
    install: modules.flatMap(name => LEGACY[name].install || []),
    globals: modules.flatMap(name => LEGACY[name].globals || []),
  });
  const scripts = ['icons.js', 'session-view-model.js', 'session-list.js', ...(legacy ? ['session-overview-dock.js'] : [])];
  const html = PAGE.replace('SCRIPTS', scripts.map(src => `<script src="${src}"></script>`).join('\n'));
  /** @type {string[]} */
  const log = [];
  const ids = Array.from({ length: sessions }, (/** @type {unknown} */ _, i) => `S${i + 1}-0000-aaaa-bbbb`);
  const /** @type {import('./types').PageEnv<import('./types').OverviewWindow>} */ env = await golden.loadLegacy({
    html,
    scripts,
    primitives: false,
    localStorage,
    beforeScripts: (/** @type {import('./types').PageEnv<import('./types').OverviewWindow>} */ page) => {
      const w = page.window;
      const doc = w.document;
      const live = new Set(running || ids);
      w.sessionMap = new w.Map();
      w.openSessions = new w.Map();
      /** A session with its terminal, as app.js's createTerminalEntry makes one. */
      w.__openTerminal = (id, session) => {
        const element = doc.createElement('div');
        element.className = 'terminal-container';
        element.dataset.sessionId = id;
        const xterm = doc.createElement('textarea');
        xterm.className = 'xterm-helper-textarea';
        element.appendChild(xterm);
        doc.getElementById('terminals').appendChild(element);
        w.sessionMap.set(id, session);
        const entry = {
          session, element, closed: false,
          terminal: { focus: () => { log.push(`focus ${short(id)}`); xterm.focus(); }, scrollToBottom: () => log.push(`bottom ${short(id)}`) },
        };
        w.openSessions.set(id, entry); w.activePtyIds.add(id); return entry;
      };
      w.activePtyIds = new w.Set();
      for (const [i, id] of ids.entries()) {
        const session = {
          sessionId: id, name: `Session ${i + 1}`, projectPath: i % 2 ? '/demo/lib' : '/demo/app', runtime: i % 3 === 2 ? 'codex' : 'claude',
          modified: 1_000_000 - i * 1000, commands: i % 2 === 0, improve: i % 2 === 1,
        };
        if (live.has(id)) w.__openTerminal(id, session);
        else w.sessionMap.set(id, session);
      }
      w.cachedAllProjects = [];
      w.cachedProjectTreeAll = { projects: [] };
      w.attentionSessions = new w.Set();
      w.responseReadySessions = new w.Set();
      w.sessionBusyState = new w.Map();
      w.pendingSessions = new w.Map();
      w.ideLostSessions = new w.Set();
      w.sessionEventTime = s => Number(s.modified);
      w.visibleSessionCount = 10;
      w.sessionMaxAgeDays = 365;
      w.activeSessionId = null;
      w.activeTab = 'sessions';
      w.terminalsEl = doc.getElementById('terminals');
      w.terminalArea = doc.getElementById('terminal-area');
      w.terminalHeader = doc.getElementById('terminal-header');
      w.placeholder = doc.getElementById('placeholder');
      w.gridViewActive = false;
      w.gridCards = new w.Map();
      w.isMac = true;
      w.filePanelState = new w.Map();
      w.currentPanelSessionId = null;
      w.commandPalette = null;
      w.CSS = { escape: s => String(s) };
      w.isTextEditingTarget = el => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
      w.isSessionRunning = id => w.activePtyIds.has(id);
      w.formatDate = () => 'a date';
      w.projectForSession = () => null;
      w.currentLaunchIndex = () => null;
      w.launchChip = () => null;
      w.launchGroupOf = () => ({ key: 'none', label: 'None' });
      w.PICONS = { dots: () => '<svg class="dots"></svg>' };
      w.hideAllViewers = () => log.push('hideAllViewers');
      w.updateRunningIndicators = () => log.push('updateRunningIndicators');
      w.setActiveSession = id => { log.push(`setActiveSession ${short(id)}`); w.activeSessionId = id; };
      w.clearNotifications = id => log.push(`clearNotifications ${short(id)}`);
      w.showTerminalHeader = s => log.push(`showTerminalHeader ${short(s.sessionId)}`);
      w.isAtBottom = () => true;
      w.safeFit = e => log.push(`safeFit ${short(e.session.sessionId)}`);
      w.fitAndScroll = e => log.push(`fitAndScroll ${short(e.session.sessionId)}`);
      w.cleanDisplayName = s => s;
      w.sessionTitle = s => `${s.name}`;
      w.sessionMenuItems = s => [
        { label: 'Split', splitItem: true }, { label: `Rename ${short(s.sessionId)}` }, { label: 'Star session' }, { label: 'Split right', splitItem: true },
      ];
      // The module imports these (R23) where the script checked typeof: this page has no session window and no panel.
      w.sessionWindowMenuItems = () => [];
      w.overviewLeaveOutItems = () => [];
      w.showContextMenu = (items, at) => {
        const where = at && at.anchor ? `anchor ${at.anchor.className || at.anchor.id}` : `at ${at && at.x},${at && at.y}`;
        log.push(`menu [${items.map(item => (item.sep ? '-' : item.label + (item.submenu ? `>${item.submenu.length}` : ''))).join('|')}] ${where}`);
        w.lastMenu = items;
      };
      w.confirmAndStopSession = id => log.push(`stop ${short(id)}`);
      w.popOutSession = id => log.push(`popOut ${short(id)}`);
      w.showSessionWindow = id => log.push(`showSessionWindow ${short(id)}`);
      w.openSession = s => { log.push(`openSession ${short(s.sessionId)}`); return Promise.resolve(); };
      w.terminalGpu = { touch: id => log.push(`gpu.touch ${short(id)}`) };
      w.sessionHasCommandCatalog = s => !!s.commands;
      w.sessionCanImprove = s => !!s.improve;
      w.openCommandPalette = () => log.push('openCommandPalette');
      w.openPromptImprover = () => log.push('openPromptImprover');
      w.toggleProjectBrowser = () => log.push('toggleProjectBrowser');
      w.LAUNCH_CLIS = ['claude', 'codex', 'opencode'];
      w.harnessLabel = id => id;
      let launched = 0;
      w.resolveDefaultSessionOptions = async () => ({ model: 'sonnet' });
      w.launchNewSession = async (project, options) => {
        launched++;
        const id = `N${launched}-0000-aaaa-bbbb`;
        log.push(`launchNewSession ${project.projectPath} ${options.runtime}`);
        w.__openTerminal(id, { sessionId: id, name: `New ${launched}`, projectPath: project.projectPath, runtime: options.runtime, modified: 2_000_000 + launched });
        return id;
      };
      w.launchTerminalSession = async project => {
        launched++;
        const id = `T${launched}-0000-aaaa-bbbb`;
        log.push(`launchTerminalSession ${project.projectPath}`);
        w.__openTerminal(id, { sessionId: id, name: `Terminal ${launched}`, type: 'terminal', projectPath: project.projectPath, modified: 2_000_000 + launched });
        return id;
      };
      w.showSession = id => { log.push(`showSession ${short(id)}`); };
      let uuid = 0;
      try { Object.defineProperty(w, 'crypto', { configurable: true, value: { randomUUID: () => `uuid-${++uuid}` } }); } catch {}
      Object.assign(w, extra);
      w.eval(converted);
    },
  });
  const w = env.window;
  const doc = env.window.document;
  /** What the page's own state says, beside the HTML. */
  const state = () => {
    const dock = env.window.eval('ovDock');
    const ov = env.window.eval('ovState');
    const active = doc.activeElement;
    return {
      log: log.splice(0),
      activeSessionId: w.activeSessionId,
      dock: {
        mounted: !!dock.mount,
        tree: dock.tree && require('../r19/common').plain(dock.tree),
        zoomedId: dock.zoomedId,
        panes: [...dock.panes.keys()],
        cardsLeaf: !!dock.cardsLeaf,
        observer: !!dock.observer,
        timer: !!dock.timer,
      },
      overview: { open: !!ov.root, maximized: ov.maximized ? ov.maximized.session.sessionId : null, order: [...ov.order], adopted: [...ov.adopted] },
      keys: active === doc.body ? 'body' : `${active.tagName.toLowerCase()}${active.id ? '#' + active.id : ''}${active.closest('[data-session-id]') ? ' in ' + active.closest('[data-session-id]').dataset.sessionId.slice(0, 2) : ''}`,
      storage: { page: env.localStorage.getItem('overview.prefs.v1'), project: env.localStorage.getItem('overview.prefs.project.v1') },
      terminals: [...doc.querySelectorAll('#terminals > .terminal-container')].map(el => el.dataset.sessionId.slice(0, 2)),
    };
  };
  const snap = () => ({ html: env.html('#main'), calls: env.fake.take(), ...state() });
  return { env, w, doc, log, snap, ids, legacy };
}

/** Opens the overview (every session's page). @param {DockPage} page */
function openOverview(page) {
  page.w.openSessionOverview();
}

/** The page's own prefs as saved. @param {DockPage} page */
const /** @type {(page: DockPage, key?: string) => unknown} */ savedDock = (page, key = 'overview.prefs.v1') => {
  const raw = page.env.localStorage.getItem(key);
  const /** @type {{ dock?: unknown }} */ prefs = raw ? JSON.parse(raw) : {}; return prefs.dock;
};

function mouse(/** @type {Element} */ el, /** @type {string} */ type, /** @type {import('./types').OverviewWindow} */ w, /** @type {MouseEventInit} */ init = {}) {
  el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
}
function pointer(/** @type {Element} */ el, /** @type {string} */ type, /** @type {import('./types').OverviewWindow} */ w, /** @type {MouseEventInit} */ init = {}) {
  const event = new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  el.dispatchEvent(event);
}
function key(/** @type {EventTarget} */ target, /** @type {string} */ keyName, /** @type {import('./types').OverviewWindow} */ w, /** @type {KeyboardEventInit} */ mods = {}) {
  target.dispatchEvent(new w.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...mods }));
}
const rect = (/** @type {number} */ width, /** @type {number} */ height) => () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON() { return this; } });
const card = (/** @type {DockPage} */ page, /** @type {string} */ id) => page.doc.querySelector(`.ov-card[data-session-id="${id}"]`);
const dockPane = (/** @type {DockPage} */ page, /** @type {string} */ id) => page.doc.querySelector(`.ov-dock-pane[data-session-id="${id}"]`);
const sessionOf = (/** @type {DockPage} */ page, /** @type {string} */ id) => page.w.sessionMap.get(id);

/** @typedef {Awaited<ReturnType<typeof loadDockPage>>} DockPage */ /** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

SCENARIOS['opened'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 3 });
  const /** @type {object[]} */ steps = [];
  steps.push({ step: 'before the page opens', ...page.snap() });
  openOverview(page);
  steps.push({ step: 'opened, nothing docked', ...page.snap() });
  await page.env.tick(2100);
  steps.push({ step: 'two seconds on: no timer yet', ...page.snap() });
  page.env.close();
  return { steps };
};

for (const count of [1, 2, 3]) {
  SCENARIOS[`dock-${count}`] = async golden => {
    const page = await loadDockPage(golden, { sessions: 5 });
    const /** @type {object[]} */ steps = [];
    openOverview(page);
    page.snap();
    for (let i = 0; i < count; i++) {
      // The first by the card's own Split button, the others through the card's menu items.
      if (i === 0) card(page, page.ids[i]).querySelector('.ov-btn-split').click();
      else page.w.overviewSplitMenuItems(sessionOf(page, page.ids[i]))[0].onClick();
      steps.push({ step: `session ${i + 1} docked`, ...page.snap() });
    }
    await page.env.tick(2100);
    steps.push({ step: 'dots and names follow after two seconds', ...page.snap() });
    steps.push({ step: 'docking one already docked', result: page.w.dockInOverview(page.ids[0]), ...page.snap() });
    steps.push({ step: 'docking a closed one', result: page.w.dockInOverview('closed-0000-aaaa-bbbb'), ...page.snap() });
    steps.push({ step: 'docking nothing', result: page.w.dockInOverview(''), ...page.snap() });
    page.env.close();
    return { steps };
  };
}

SCENARIOS['dock-directions'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 5 });
  const /** @type {object[]} */ steps = [];
  const { w, doc } = page;
  openOverview(page);
  page.snap();
  // A wide cards area docks beside it; a tall one below.
  w.eval('ovDock').cardsLeaf.getBoundingClientRect = rect(1200, 500);
  w.dockInOverview(page.ids[0]);
  steps.push({ step: 'wide cards area', ...page.snap() });
  w.eval('ovDock').cardsLeaf.getBoundingClientRect = rect(400, 900);
  w.dockInOverview(page.ids[1]);
  steps.push({ step: 'tall cards area', ...page.snap() });
  // A pane's own Split, Split right, Split down.
  dockPane(page, page.ids[0]).getBoundingClientRect = rect(500, 400);
  w.overviewSplitMenuItems(sessionOf(page, page.ids[0]))[0].submenu?.[0].onClick();
  await page.env.settle();
  steps.push({ step: 'Split of pane 1 (Like this session)', ...page.snap() });
  w.overviewSplitMenuItems(sessionOf(page, page.ids[1]))[1].submenu?.[2].onClick();
  await page.env.settle();
  steps.push({ step: 'Split right of pane 2 (a claude)', ...page.snap() });
  w.overviewSplitMenuItems(sessionOf(page, page.ids[1]))[2].submenu?.[3].onClick();
  await page.env.settle();
  steps.push({ step: 'Split down of pane 2 (a terminal)', ...page.snap() });
  doc.querySelector('.ov-dock-pane .tile-btn-split')?.click();
  await page.env.settle();
  steps.push({ step: 'the pane button', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['undock'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  w.dockInOverview(ids[2]);
  page.snap();
  dockPane(page, ids[2]).querySelector('.tile-btn-remove').click();
  steps.push({ step: 'Remove from split on pane 3: its card is back', ...page.snap() });
  const menu = w.overviewCardMenuItems(sessionOf(page, ids[1]));
  steps.push({ step: 'the menu of docked 2', menu: menu.map(item => (item.sep ? '-' : item.label)) });
  menu.find(item => item.label === 'Remove from split')?.onClick();
  steps.push({ step: 'its Remove from split', ...page.snap() });
  steps.push({ step: 'undocking one not docked', result: w.undockFromOverview(ids[3]), ...page.snap() });
  steps.push({ step: 'the dock menu items of a card', items: w.overviewDockMenuItems(sessionOf(page, ids[3])).length, nothing: w.overviewDockMenuItems(null).length });
  w.undockFromOverview(ids[0]);
  steps.push({ step: 'the last one leaves: no dock', saved: savedDock(page) ?? null, ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['resize'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, doc } = page;
  openOverview(page);
  w.dockInOverview(page.ids[0]);
  w.dockInOverview(page.ids[1]);
  page.snap();
  const root = doc.querySelector('.ov-body > .tile-root');
  root.getBoundingClientRect = rect(1000, 600);
  const [outer, inner] = doc.querySelectorAll('.ov-body .tile-divider');
  pointer(outer, 'pointerdown', w, { clientX: 500, clientY: 300 });
  steps.push({ step: 'press the outer divider', ...page.snap() });
  pointer(outer, 'pointermove', w, { clientX: 700, clientY: 300 });
  steps.push({ step: 'move it to 70%', ...page.snap() });
  pointer(outer, 'pointermove', w, { clientX: 995, clientY: 300 });
  steps.push({ step: 'past the limit', ...page.snap() });
  pointer(outer, 'pointerup', w, { clientX: 995, clientY: 300 });
  steps.push({ step: 'let go: saved', ...page.snap() });
  pointer(inner, 'pointerdown', w, { clientX: 800, clientY: 300 });
  pointer(inner, 'pointermove', w, { clientX: 400, clientY: 300 });
  pointer(inner, 'pointerup', w, { clientX: 400, clientY: 300 });
  steps.push({ step: 'the inner divider', ...page.snap() });
  pointer(inner, 'pointerdown', w, { clientX: 400, clientY: 300, button: 2 });
  steps.push({ step: 'a right press does nothing', ...page.snap() });
  w.saveOverviewDockRatio(['a'], 0.3);
  steps.push({ step: 'a ratio by path', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['maximize'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, doc, ids } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  page.snap();
  dockPane(page, ids[0]).querySelector('.tile-btn-max').click();
  steps.push({ step: 'maximize pane 1', ...page.snap() });
  mouse(dockPane(page, ids[0]).querySelector('.tile-pane-header'), 'dblclick', w);
  steps.push({ step: 'double-click its header', ...page.snap() });
  steps.push({ step: 'toggle by the page', result: w.toggleOverviewDockZoom(ids[1]), zoomed: w.overviewDockZoomedId(), ...page.snap() });
  key(doc.body, 'Escape', w);
  steps.push({ step: 'Esc puts it back', ...page.snap() });
  steps.push({ step: 'a card cannot toggle the dock', result: w.toggleOverviewDockZoom(ids[2]), ...page.snap() });
  card(page, ids[2]).querySelector('.ov-btn-max').click();
  steps.push({ step: 'maximize a card: the cards area fills the body', ...page.snap() });
  dockPane(page, ids[1]).querySelector('.tile-btn-max').click();
  steps.push({ step: 'maximize a pane: the card goes back first', ...page.snap() });
  w.undockFromOverview(ids[1]);
  steps.push({ step: 'the maximized pane is removed', zoomed: w.overviewDockZoomedId(), ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['pane-header-states'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  w.dockInOverview(ids[2]);
  steps.push({ step: 'three panes', ...page.snap() });
  w.sessionBusyState.set(ids[1], true);
  w.attentionSessions.add(ids[2]);
  w.sessionMap.get(ids[0]).name = 'Renamed';
  w.ideLostSessions.add(ids[0]);
  w.filePanelState.set(ids[0], { mcpActive: true, explorerVisible: true });
  w.currentPanelSessionId = ids[0];
  steps.push({ step: 'states changed, nothing painted yet', ...page.snap() });
  await env.tick(2100);
  steps.push({ step: 'painted by the timer', ...page.snap() });
  w.sessionBusyState.set(ids[1], false);
  await env.emit('onCliBusyState', ids[1], false);
  await env.tick(1);
  steps.push({ step: 'a busy state: that pane painted', ...page.snap() });
  await env.emit('onCliBusyState', ids[3], true);
  await env.tick(1);
  steps.push({ step: 'a busy state of a card: nothing', ...page.snap() });
  dockPane(page, ids[0]).querySelector('.tile-btn-window').click();
  dockPane(page, ids[0]).querySelector('.tile-btn-files')?.click();
  dockPane(page, ids[0]).querySelector('.tile-btn-commands')?.click();
  dockPane(page, ids[1]).querySelector('.tile-btn-improve')?.click();
  dockPane(page, ids[0]).querySelector('.tile-btn-stop')?.click();
  await env.settle();
  steps.push({ step: 'the pane buttons', ...page.snap() });
  w.paintOverviewDockPanes();
  steps.push({ step: 'painted by hand', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['focus-and-keys'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, doc, ids } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  w.dockInOverview(ids[2]);
  page.snap();
  mouse(dockPane(page, ids[1]).querySelector('.tile-pane-body'), 'mousedown', w);
  steps.push({ step: 'press in pane 2', ...page.snap() });
  mouse(dockPane(page, ids[0]).querySelector('.tile-pane-name'), 'mousedown', w);
  steps.push({ step: 'press on header 1', ...page.snap() });
  steps.push({ step: 'the pane of a docked session', same: w.overviewDockPaneOf(ids[0]) === dockPane(page, ids[0]), none: w.overviewDockPaneOf(ids[3]) });
  dockPane(page, ids[2]).querySelector('.xterm-helper-textarea').focus();
  dockPane(page, ids[2]).querySelector('.xterm-helper-textarea').dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
  steps.push({ step: 'typing in pane 3', ...page.snap() });
  key(doc.body, 'ArrowRight', w, { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Right from the body', ...page.snap() });
  key(dockPane(page, ids[1]).querySelector('.tile-pane-body'), 'ArrowLeft', w, { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Left from pane 2', ...page.snap() });
  key(doc.body, 'ArrowDown', w, { metaKey: true, altKey: true });
  steps.push({ step: 'Cmd+Alt+Down', ...page.snap() });
  key(doc.body, 'ArrowLeft', w, { ctrlKey: true, altKey: true });
  steps.push({ step: 'Ctrl+Alt+Left on a Mac: nothing', ...page.snap() });
  key(doc.getElementById('elsewhere'), 'ArrowLeft', w, { metaKey: true, altKey: true });
  steps.push({ step: 'from a field outside: nothing', ...page.snap() });
  card(page, ids[3]).querySelector('.ov-card-header').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  key(doc.body, 'ArrowLeft', w, { metaKey: true, altKey: true });
  steps.push({ step: 'from a card: Cmd+Alt+Left (not a pane)', ...page.snap() });
  w.toggleOverviewDockZoom(ids[0]);
  key(doc.body, 'ArrowRight', w, { metaKey: true, altKey: true });
  steps.push({ step: 'a zoomed pane goes back on a focus key', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['menus'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4, running: ['S1-0000-aaaa-bbbb', 'S2-0000-aaaa-bbbb', 'S3-0000-aaaa-bbbb'] });
  const /** @type {object[]} */ steps = [];
  const { w, ids } = page;
  const labels = (/** @type {import('./types').MenuItem[]} */ items) => items.map(item => (item.sep ? '-' : `${item.label}${item.submenu ? `>${item.submenu.length}` : ''}`));
  openOverview(page);
  page.snap();
  steps.push({ step: 'a card (not docked)', items: labels(w.overviewSplitMenuItems(sessionOf(page, ids[0]))) });
  steps.push({ step: 'a closed card', items: labels(w.overviewSplitMenuItems(sessionOf(page, ids[3]))) });
  steps.push({ step: 'no session', items: labels(w.overviewSplitMenuItems(null)), empty: labels(w.overviewSplitMenuItems({})) });
  w.sessionMap.get(ids[1]).archived = true;
  steps.push({ step: 'an archived one', items: labels(w.overviewSplitMenuItems(sessionOf(page, ids[1]))) });
  w.sessionMap.get(ids[1]).archived = false;
  steps.push({ step: 'the whole menu of a card', items: labels(w.overviewCardMenuItems(sessionOf(page, ids[0]))) });
  w.dockInOverview(ids[0]);
  page.snap();
  steps.push({ step: 'a docked pane', items: labels(w.overviewSplitMenuItems(sessionOf(page, ids[0]))), kinds: w.overviewSplitMenuItems(sessionOf(page, ids[0]))[1].submenu?.map(i => (i.sep ? '-' : i.label)) });
  steps.push({ step: 'the whole menu of a docked pane', items: labels(w.overviewCardMenuItems(sessionOf(page, ids[0]))) });
  dockPane(page, ids[0]).querySelector('.tile-btn-more').click();
  steps.push({ step: 'more of the pane', ...page.snap() });
  mouse(dockPane(page, ids[0]).querySelector('.tile-pane-header'), 'contextmenu', w, { clientX: 40, clientY: 50 });
  steps.push({ step: 'right click on its header', ...page.snap() });
  dockPane(page, ids[0]).querySelector('.tile-btn-split').click();
  steps.push({ step: 'the Split button of the pane: its kinds', ...page.snap() });
  w.lastMenu[0].onClick();
  await page.env.settle();
  steps.push({ step: 'Like this session', ...page.snap() });
  card(page, ids[1]).querySelector('.ov-btn-more').click();
  steps.push({ step: 'more of a card', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['new-split-session'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 3 });
  const /** @type {object[]} */ steps = [];
  const { w, ids } = page;
  openOverview(page);
  page.snap();
  const items = w.overviewSplitMenuItems(sessionOf(page, ids[0]));
  const kinds = items[1].submenu;
  kinds?.[0].onClick();
  await page.env.settle();
  steps.push({ step: 'New split session, like this one: docked beside the cards', ...page.snap() });
  kinds?.[5].onClick();
  await page.env.settle();
  steps.push({ step: 'a terminal', ...page.snap() });
  kinds?.[3].onClick();
  await page.env.settle();
  steps.push({ step: 'a codex', ...page.snap() });
  steps.push({ step: 'a split of a session that left', placed: (() => { w.placeInOverviewDock(ids[1])('N9-0000-aaaa-bbbb'); return true; })(), ...page.snap() });
  const place = w.placeInOverviewDock(ids[0], 'down');
  place(ids[2]);
  steps.push({ step: 'placing a session already docked, and one that is not open', ...page.snap() });
  place('');
  place(undefined);
  steps.push({ step: 'placing nothing', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['saved-dock-and-prune'] = async golden => {
  const ids = Array.from({ length: 5 }, (/** @type {unknown} */ _, i) => `S${i + 1}-0000-aaaa-bbbb`);
  const tree = { split: 'row', ratio: 0.4, a: { session: ids[0] }, b: { split: 'col', ratio: 0.5, a: { session: ids[1] }, b: { cards: true } } };
  const page = await loadDockPage(golden, {
    sessions: 5,
    running: [ids[0], ids[2], ids[3], ids[4]],
    localStorage: { 'overview.prefs.v1': JSON.stringify({ dock: tree, layout: { mode: 'grid-fit', cols: 2, rows: 2 } }) },
  });
  const /** @type {object[]} */ steps = [];
  const { w, env } = page;
  openOverview(page);
  steps.push({ step: 'opened with a saved dock: 2 is not open, so it left', ...page.snap() });
  w.openSessions.delete(ids[0]);
  w.activePtyIds.delete(ids[0]);
  page.doc.querySelector(`.terminal-container[data-session-id="${ids[0]}"]`).remove();
  w.refreshSessionOverview();
  steps.push({ step: 'session 1 stopped: its pane left', ...page.snap() });
  // A session resuming for the page stays docked while its terminal is on its way.
  w.dockInOverview(ids[2]);
  w.openSessions.delete(ids[2]);
  w.overviewAdopt(ids[2]);
  w.refreshSessionOverview();
  steps.push({ step: 'a docked one resuming (adopted) stays', ...page.snap() });
  w.openSessions.set(ids[2], { session: w.sessionMap.get(ids[2]), element: page.doc.querySelector(`.terminal-container[data-session-id="${ids[2]}"]`), closed: false, terminal: { focus() {} } });
  w.refreshSessionOverview();
  steps.push({ step: 'its terminal is back', ...page.snap() });
  steps.push({ step: 'the dock value and tree', value: w.overviewDockValue(), dock: w.overviewDock(), docked: [w.isOverviewDocked(ids[2]), w.isOverviewDocked(ids[3]), w.isOverviewDocked(''), w.isOverviewDocked(undefined)] });
  steps.push({ step: 'saveOverviewDock(null)', result: w.saveOverviewDock(null), ...page.snap() });
  steps.push({ step: 'saveOverviewDock of junk', result: w.saveOverviewDock({ nonsense: true }), ...page.snap() });
  env.close();
  return { steps };
};

SCENARIOS['bad-saved-dock'] = async golden => {
  const /** @type {object[]} */ results = [];
  for (const [name, dock] of Object.entries({ string: 'x', number: 5, array: [1], 'no session': { split: 'row', ratio: 0.5, a: { cards: true }, b: { cards: true } }, 'project map': { projects: { p1: { session: 'S1-0000-aaaa-bbbb' } } } })) {
    const page = await loadDockPage(golden, { sessions: 2, localStorage: { 'overview.prefs.v1': JSON.stringify({ dock }) } });
    openOverview(page);
    results.push({ name, ...page.snap() });
    page.env.close();
  }
  return { results };
};

SCENARIOS['rekey'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  dockPane(page, ids[1]).querySelector('.tile-btn-max').click();
  page.snap();
  // Codex's real id arrives for the maximized pane.
  const real = 'R2-1111-cccc-dddd';
  w.sessionMap.set(real, { ...w.sessionMap.get(ids[1]), sessionId: real });
  w.openSessions.set(real, w.openSessions.get(ids[1]));
  await env.emit('onSessionDetected', ids[1], real);
  steps.push({ step: 'detected, right away', ...page.snap() });
  await env.tick(1);
  steps.push({ step: 'a tick later: the page is drawn again', ...page.snap() });
  w.openSessions.delete(ids[1]);
  w.sessionMap.delete(ids[1]);
  await env.tick(40);
  steps.push({ step: 'after the refresh', ...page.snap() });
  // A fork's new id for a card (not docked): nothing.
  await env.emit('onSessionForked', ids[3], 'F4-2222-eeee-ffff');
  await env.tick(1);
  steps.push({ step: 'a card forked: nothing for the dock', ...page.snap() });
  await env.emit('onSessionForked', ids[0], 'F1-3333-eeee-ffff');
  steps.push({ step: 'a docked session forked', ...page.snap() });
  await env.emit('onSessionDetected', ids[0], ids[0]);
  await env.emit('onSessionDetected', real, '');
  await env.emit('onSessionDetected', real, null);
  steps.push({ step: 'no change, no new id', ...page.snap() });
  steps.push({ step: 'rekey by hand', result: w.rekeyOverviewDock('F1-3333-eeee-ffff', 'G1-4444-eeee-ffff'), ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['close-and-reopen'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  await env.tick(2100);
  steps.push({ step: 'two docked, the timer on', ...page.snap() });
  w.closeSessionOverview('page');
  steps.push({ step: 'closed: the terminals are back in #terminals', ...page.snap() });
  key(page.doc.body, 'ArrowRight', w, { metaKey: true, altKey: true });
  await env.tick(5000);
  steps.push({ step: 'no timer, no key', ...page.snap() });
  openOverview(page);
  steps.push({ step: 'reopened: the saved dock is drawn', ...page.snap() });
  w.unmountOverviewDock();
  steps.push({ step: 'unmounted by hand', ...page.snap() });
  steps.push({ step: 'drawing and painting while unmounted', draw: w.drawOverviewDock(), paint: w.paintOverviewDock(), zoom: w.toggleOverviewDockZoom(ids[0]), zoomed: w.overviewDockZoomedId() });
  page.env.close();
  return { steps };
};

SCENARIOS['terminal-removed'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 3 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  openOverview(page);
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  page.snap();
  // destroySession: the terminal leaves its pane and the session leaves the page.
  const entry = w.openSessions.get(ids[0]);
  w.openSessions.delete(ids[0]);
  w.activePtyIds.delete(ids[0]);
  entry.element.remove();
  await env.settle();
  steps.push({ step: 'the terminal left its pane', ...page.snap() });
  await env.tick(40);
  steps.push({ step: 'the page was drawn again', ...page.snap() });
  // Terminals moved by the page itself are not news.
  w.dockInOverview(ids[2]);
  await env.settle();
  await env.tick(40);
  steps.push({ step: 'a move of the page\'s own', ...page.snap() });
  page.env.close();
  return { steps };
};

SCENARIOS['project-cards'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 4 });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  const project = { id: 'p1', name: 'Demo' };
  w.projectForSession = () => ({ project });
  w.openSessionOverview({ projectId: 'p1' });
  steps.push({ step: 'a project\'s cards', ...page.snap() });
  w.dockInOverview(ids[0]);
  w.dockInOverview(ids[1]);
  steps.push({ step: 'two docked in the project', scope: w.overviewProjectScope(), value: w.overviewDockValue(), ...page.snap() });
  steps.push({ step: 'the saved shape', saved: savedDock(page) ?? null, project: savedDock(page, 'overview.prefs.project.v1') ?? null });
  w.undockFromOverview(ids[0]);
  w.undockFromOverview(ids[1]);
  steps.push({ step: 'all removed: no dock', ...page.snap() });
  w.dockInOverview(ids[2]);
  w.closeSessionOverview('page');
  w.openSessionOverview();
  steps.push({ step: 'the page\'s own scope: no dock there', ...page.snap() });
  w.dockInOverview(ids[3]);
  steps.push({ step: 'docked on the page', saved: savedDock(page) ?? null, ...page.snap() });
  env.close();
  return { steps };
};

SCENARIOS['unavailable'] = async golden => {
  const page = await loadDockPage(golden, { sessions: 3, extra: { PROJECT_WINDOW: { id: 'p1' } } });
  const /** @type {object[]} */ steps = [];
  const { w, ids, env } = page;
  w.openSessionOverview();
  steps.push({ step: 'a project window: the page does not open', ...page.snap() });
  w.dockInOverview(ids[0]);
  steps.push({ step: 'docking without the page', ...page.snap() });
  await env.emit('onSessionDetected', ids[0], 'R1-1111-cccc-dddd');
  await env.emit('onSessionForked', ids[0], 'F1-1111-cccc-dddd');
  await env.emit('onCliBusyState', ids[0], true);
  await env.tick(1);
  steps.push({ step: 'events are not followed', ...page.snap() });
  env.close();
  return { steps };
};

module.exports = { SCENARIOS, GOLDENS, loadDockPage, legacyDock };
