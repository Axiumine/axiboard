// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The page dock-scenarios.js drives (loadDockPage), and the helpers its steps use on it.

const fs = require('node:fs');
const path = require('node:path');

const LEGACY_DIR = path.resolve(__dirname, '../../../src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages'),
  { loadPage, sessionIds } = require('./page-helpers');
const { must } = require('../../must.ts');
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

/** A menu item as the log keeps it. @param {import('./types').MenuItem} item */
function menuLabel(item) {
  if (item.sep) return '-';
  const submenu = item.submenu ? `>${item.submenu.length}` : '';
  return item.label + submenu;
}

/** Where the keys go. @param {import('./types').PageElement} active @param {import('./types').PageElement} body */
function focusName(active, body) {
  if (active === body) return 'body';
  const id = active.id ? '#' + active.id : '';
  const owner = active.closest('[data-session-id]');
  const inside = owner ? ' in ' + active.closest('[data-session-id]').dataset.sessionId.slice(0, 2) : '';
  return `${active.tagName.toLowerCase()}${id}${inside}`;
}

/**
 * The page.
 * @param {typeof import('../index')} golden testing/golden
 * @param {{ sessions?: number, running?: string[], localStorage?: Record<string, string>, extra?: Record<string, unknown>, project?: boolean }} [opts]
 */
async function loadDockPage(golden, { sessions = 5, running, localStorage = {}, extra = {} } = {}) {
  const { rendererScript, LEGACY } = require('../../renderer-classic');
  const legacyEntry = (/** @type {string} */ name) => must(LEGACY[name], name);
  const legacy = legacyDock();
  const modules = ['session-overview-model.js', 'session-overview.js', 'tile-layout-model.js', 'session-split.js', 'tile-view.js', ...(legacy ? [] : ['session-overview-dock.js'])];
  const converted = rendererScript({
    modules: modules.flatMap((name) => legacyEntry(name).modules),
    install: modules.flatMap((name) => legacyEntry(name).install || []),
    globals: modules.flatMap((name) => legacyEntry(name).globals || []),
  });
  const scripts = ['icons.js', 'session-view-model.js', 'session-list.js', ...(legacy ? ['session-overview-dock.js'] : [])];
  const html = PAGE.replace('SCRIPTS', scripts.map((src) => `<script src="${src}"></script>`).join('\n'));
  /** @type {string[]} */
  const log = [];
  const ids = sessionIds(sessions);
  const /** @type {import('./types').PageEnv<import('./types').OverviewWindow>} */ env = await loadPage({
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
            session,
            element,
            closed: false,
            terminal: {
              focus: () => {
                log.push(`focus ${short(id)}`);
                xterm.focus();
              },
              scrollToBottom: () => log.push(`bottom ${short(id)}`),
            },
          };
          w.openSessions.set(id, entry);
          w.activePtyIds.add(id);
          return entry;
        };
        w.activePtyIds = new w.Set();
        for (const [i, id] of ids.entries()) {
          const session = {
            sessionId: id,
            name: `Session ${i + 1}`,
            projectPath: i % 2 ? '/demo/lib' : '/demo/app',
            runtime: i % 3 === 2 ? 'codex' : 'claude',
            modified: 1_000_000 - i * 1000,
            commands: i % 2 === 0,
            improve: i % 2 === 1,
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
        w.sessionEventTime = (s) => Number(s.modified);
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
        w.CSS = { escape: (s) => String(s) };
        w.isTextEditingTarget = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
        w.isSessionRunning = (id) => w.activePtyIds.has(id);
        w.formatDate = () => 'a date';
        w.projectForSession = () => null;
        w.currentLaunchIndex = () => null;
        w.launchChip = () => null;
        w.launchGroupOf = () => ({ key: 'none', label: 'None' });
        w.PICONS = { dots: () => '<svg class="dots"></svg>' };
        w.hideAllViewers = () => log.push('hideAllViewers');
        w.updateRunningIndicators = () => log.push('updateRunningIndicators');
        w.setActiveSession = (id) => {
          log.push(`setActiveSession ${short(id)}`);
          w.activeSessionId = id;
        };
        w.clearNotifications = (id) => log.push(`clearNotifications ${short(id)}`);
        w.showTerminalHeader = (s) => log.push(`showTerminalHeader ${short(s.sessionId)}`);
        w.isAtBottom = () => true;
        w.safeFit = (e) => log.push(`safeFit ${short(e.session.sessionId)}`);
        w.fitAndScroll = (e) => log.push(`fitAndScroll ${short(e.session.sessionId)}`);
        w.cleanDisplayName = (s) => s;
        w.sessionTitle = (s) => `${s.name}`;
        w.sessionMenuItems = (s) => [{ label: 'Split', splitItem: true }, { label: `Rename ${short(s.sessionId)}` }, { label: 'Pin session' }, { label: 'Split right', splitItem: true }];
        // The module imports these (R23) where the script checked typeof: this page has no session window and no panel.
        w.sessionWindowMenuItems = () => [];
        w.overviewLeaveOutItems = () => [];
        w.showContextMenu = (items, at) => {
          const where = at && at.anchor ? `anchor ${at.anchor.className || at.anchor.id}` : `at ${at && at.x},${at && at.y}`;
          log.push(`menu [${items.map(menuLabel).join('|')}] ${where}`);
          w.lastMenu = items;
        };
        w.confirmAndStopSession = (id) => log.push(`stop ${short(id)}`);
        w.popOutSession = (id) => log.push(`popOut ${short(id)}`);
        w.showSessionWindow = (id) => log.push(`showSessionWindow ${short(id)}`);
        w.openSession = (s) => {
          log.push(`openSession ${short(s.sessionId)}`);
          return Promise.resolve();
        };
        w.terminalGpu = { touch: (id) => log.push(`gpu.touch ${short(id)}`) };
        w.sessionHasCommandCatalog = (s) => !!s.commands;
        w.sessionCanImprove = (s) => !!s.improve;
        w.openCommandPalette = () => log.push('openCommandPalette');
        w.openPromptImprover = () => log.push('openPromptImprover');
        w.toggleProjectBrowser = () => log.push('toggleProjectBrowser');
        w.LAUNCH_CLIS = ['claude', 'codex', 'opencode'];
        w.harnessLabel = (id) => id;
        let launched = 0;
        w.resolveDefaultSessionOptions = async () => ({ model: 'sonnet' });
        w.launchNewSession = async (project, options) => {
          launched++;
          const id = `N${launched}-0000-aaaa-bbbb`;
          log.push(`launchNewSession ${project.projectPath} ${options.runtime}`);
          w.__openTerminal(id, { sessionId: id, name: `New ${launched}`, projectPath: project.projectPath, runtime: options.runtime, modified: 2_000_000 + launched });
          return id;
        };
        w.launchTerminalSession = async (project) => {
          launched++;
          const id = `T${launched}-0000-aaaa-bbbb`;
          log.push(`launchTerminalSession ${project.projectPath}`);
          w.__openTerminal(id, { sessionId: id, name: `Terminal ${launched}`, type: 'terminal', projectPath: project.projectPath, modified: 2_000_000 + launched });
          return id;
        };
        w.showSession = (id) => {
          log.push(`showSession ${short(id)}`);
        };
        let uuid = 0;
        try {
          Object.defineProperty(w, 'crypto', { configurable: true, value: { randomUUID: () => `uuid-${++uuid}` } });
        } catch {
          /* the window keeps its own crypto */
        }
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
      keys: focusName(active, doc.body),
      storage: { page: env.localStorage.getItem('overview.prefs.v1'), project: env.localStorage.getItem('overview.prefs.project.v1') },
      terminals: [...doc.querySelectorAll('#terminals > .terminal-container')].map((el) => el.dataset.sessionId.slice(0, 2)),
    };
  };
  const snap = () => ({ html: env.html('#main'), calls: env.fake.take(), ...state() });
  return { env, w, doc, log, snap, ids, legacy };
}

/** @typedef {Awaited<ReturnType<typeof loadDockPage>>} DockPage */

/** Opens the overview (every session's page). @param {DockPage} page */
function openOverview(page) {
  page.w.openSessionOverview();
}

/** The page's own prefs as saved. @param {DockPage} page */
const /** @type {(page: DockPage, key?: string) => unknown} */ savedDock = (page, key = 'overview.prefs.v1') => {
    const raw = page.env.localStorage.getItem(key);
    const /** @type {{ dock?: unknown }} */ prefs = raw ? JSON.parse(raw) : {};
    return prefs.dock;
  };

function mouse(/** @type {Element} */ el, /** @type {string} */ type, /** @type {import('./types').OverviewWindow} */ w, /** @type {MouseEventInit} */ init = {}) {
  el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
}
function pointer(/** @type {Element | undefined} */ el, /** @type {string} */ type, /** @type {import('./types').OverviewWindow} */ w, /** @type {MouseEventInit} */ init = {}) {
  const event = new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  el?.dispatchEvent(event);
}
function key(/** @type {EventTarget} */ target, /** @type {string} */ keyName, /** @type {import('./types').OverviewWindow} */ w, /** @type {KeyboardEventInit} */ mods = {}) {
  target.dispatchEvent(new w.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...mods }));
}
const rect = (/** @type {number} */ width, /** @type {number} */ height) => () => ({
  left: 0,
  top: 0,
  width,
  height,
  right: width,
  bottom: height,
  x: 0,
  y: 0,
  toJSON() {
    return this;
  },
});
const card = (/** @type {DockPage} */ page, /** @type {string} */ id) => page.doc.querySelector(`.ov-card[data-session-id="${id}"]`);
const dockPane = (/** @type {DockPage} */ page, /** @type {string} */ id) => page.doc.querySelector(`.ov-dock-pane[data-session-id="${id}"]`);
const sessionOf = (/** @type {DockPage} */ page, /** @type {string} */ id) => page.w.sessionMap.get(id);

module.exports = { loadDockPage, legacyDock, GOLDENS, openOverview, savedDock, mouse, pointer, key, rect, card, dockPane, sessionOf, menuLabel };
