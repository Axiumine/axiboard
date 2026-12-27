// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page and the terminals that test/session-window*.test.js runs the session window code against.
const { legacyScript } = require('../../testing/renderer-classic');
const vm = require('node:vm');

// Since R19 the placeholder is a React root on its div and popOutButton's label another (host.ts, PopOutPlaceholder.tsx), which a
// hand-made element cannot host: the div and the button the host makes are jsdom elements, given what the tests read off the old
// fake (`find`, `dispatch`, a place in the fake container's `children`). `document` below is that of the vm contexts.
const { JSDOM } = require('jsdom');

// Objects made inside the vm have its prototypes; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = () => new Promise((resolve) => setImmediate(resolve));

const APP = '/Users/demo/app';

/** A console whose warnings are kept, to check that a failure says why. */
function warningConsole() {
  const warnings = [];
  return { warnings, console: { ...console, warn: (...args) => warnings.push(args.map(String).join(' ')) } };
}

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

function classes() {
  const set = new Set();
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    toggle: (name, on = !set.has(name)) => {
      if (on) set.add(name);
      else set.delete(name);
      return on;
    },
    contains: (name) => set.has(name),
  };
}

/** An element with what these files touch: classes, children, listeners and text. */
function element(tag = 'div') {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    type: '',
    title: '',
    id: '',
    classList: classes(),
    children: [],
    parentNode: null,
    listeners: {},
    focused: 0,
    rect: { width: 800, height: 600 },
    getBoundingClientRect() {
      return el.rect;
    },
    appendChild(child) {
      child.remove?.();
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    append(...kids) {
      kids.forEach((kid) => el.appendChild(kid));
    },
    remove() {
      if (!el.parentNode) return;
      el.parentNode.children = el.parentNode.children.filter((child) => child !== el);
      el.parentNode = null;
    },
    addEventListener(type, fn) {
      el.listeners[type] ||= [];
      el.listeners[type].push(fn);
    },
    dispatch(type) {
      let stopped = false;
      for (const fn of el.listeners[type] || [])
        fn({
          stopPropagation: () => {
            stopped = true;
          },
          preventDefault() {},
        });
      return stopped;
    },
    click() {
      el.dispatch('click');
    },
    focus() {
      el.focused++;
    },
    contains: () => false,
    setAttribute(name, value) {
      el[name] = value;
    },
    find(className) {
      for (const child of el.children) {
        if (child.className.split(' ').includes(className)) return child;
        const found = child.find(className);
        if (found) return found;
      }
      return null;
    },
  };
  return el;
}
const hostDom = new JSDOM('<!doctype html><html><body></body></html>').window;

function hostElement(tag) {
  const el = hostDom.document.createElement(tag);
  // The fake container it is appended to (element().appendChild sets parentNode, and remove() takes it off).
  const setParent = (value) => Object.defineProperty(el, 'parentNode', { value, configurable: true, writable: true });
  setParent(null);
  el.remove = () => {
    if (!el.parentNode) return;
    el.parentNode.children = el.parentNode.children.filter((child) => child !== el);
    setParent(null);
  };
  el.find = (className) => el.querySelector(`.${className}`);
  el.dispatch = (type) => {
    let stopped = false;
    const event = new hostDom.Event(type, { bubbles: true, cancelable: true });
    const stop = event.stopPropagation.bind(event);
    event.stopPropagation = () => {
      stopped = true;
      stop();
    };
    el.dispatchEvent(event);
    return stopped;
  };
  return el;
}

/** document.createElement of the vm contexts: jsdom for what React mounts into, the fake for the rest. */
const createElement = (tag) => (tag === 'div' || tag === 'button' ? hostElement(tag) : element(tag));

// React's DOM client reads these of the page's globals when it loads.
const reactGlobals = { navigator: hostDom.navigator, queueMicrotask };

/**
 * An xterm with what the files use; its writes wait until parse() is called,
 * as xterm parses later. As xterm 6's, resize does nothing for an unchanged
 * size, and only a change reaches onResize.
 */
function fakeTerminal(log, { cols = 120, rows = 40 } = {}) {
  const pending = [];
  const resized = [];
  const terminal = {
    options: { disableStdin: false },
    cols,
    rows,
    textarea: element('textarea'),
    reset: () => log.push(['reset']),
    write: (data, done) => pending.push({ data, done }),
    focus() {},
    resize(newCols, newRows) {
      if (newCols === terminal.cols && newRows === terminal.rows) return;
      terminal.cols = newCols;
      terminal.rows = newRows;
      [...resized].forEach((fn) => fn({ cols: newCols, rows: newRows }));
    },
    onResize(fn) {
      resized.push(fn);
      return { dispose: () => resized.splice(resized.indexOf(fn), 1) };
    },
    parse() {
      while (pending.length) pending.shift().done?.();
    },
    pending,
  };
  return terminal;
}

function terminalEntry(id, log, extra = {}, size) {
  return {
    session: { sessionId: id, projectPath: APP, runtime: 'claude', ...extra },
    element: element(),
    terminal: fakeTerminal(log, size),
    closed: false,
  };
}

// ---- The main window ----

/** session-window.js and session-window-host.js in the main window, with `ids` open here. */
function mainWindow({ ids = ['S1'], live = ids, closes = true, storage = memoryStorage(), tabStorage = memoryStorage(), setup } = {}) {
  const log = [];
  const listeners = {};
  const { warnings, console } = warningConsole();
  const on = (name) => (fn) => {
    listeners[name] = fn;
  };
  const entries = new Map(ids.map((id) => [id, terminalEntry(id, log)]));
  const api = {
    openTerminal: async (...args) => {
      log.push(['openTerminal', ...plain(args)]);
      return { ok: true, reattached: true, mcpActive: true };
    },
    resizeTerminal: (...args) => log.push(['resize', ...args]),
    openSessionWindow: async (id) => log.push(['open', id]),
    focusSessionWindow: async (id) => {
      log.push(['focus', id]);
      return true;
    },
    closeSessionWindow: async (id) => {
      log.push(['close', id]);
      return closes;
    },
    moveSessionToWindow: async (...args) => {
      log.push(['move', ...args]);
      return true;
    },
    onSessionOwnerChanged: on('owner'),
    onSessionWindowRun: on('run'),
    onProcessExited: on('exited'),
    onSessionDetected: on('detected'),
    onSessionForked: on('forked'),
    onTerminalReplayed: on('replayed'),
    getSetting: async () => ({ openWindows: [{ kind: 'session', scope: 'back' }, { kind: 'stats' }] }),
  };
  const context = vm.createContext({
    console,
    Map,
    Set,
    JSON,
    Promise,
    URLSearchParams,
    Object,
    Array,
    ...reactGlobals,
    location: { search: '' },
    document: { body: element('body'), activeElement: null, createElement, addEventListener() {} },
    localStorage: storage,
    sessionStorage: tabStorage,
    setTimeout: () => 0,
    clearTimeout: () => {},
    cancelAnimationFrame: () => {},
    activePtyIds: new Set(live),
    activeSessionId: ids[0],
    openSessions: entries,
    sessionMap: new Map([...entries].map(([id, entry]) => [id, entry.session])),
    terminalWriteBuffers: new Map(),
    flushTerminalBuffer: (id) => log.push(['flush', id]),
    setSessionMcpActive: (id, on) => log.push(['mcp', id, on]),
    safeFit: () => log.push(['fit']),
    refreshTileHeaderButtons: () => {},
    ICONS: { popOut: () => '<svg></svg>' },
    // The modules import tileStore and tileCurrentId (R23) where the scripts checked typeof: an empty store and no re-keys.
    tileStore: () => ({ all: () => [], drop() {}, set() {} }),
    tileCurrentId: (id) => id,
  });
  context.window = context;
  context.api = api;
  setup?.(context);
  vm.runInContext(legacyScript('session-window.js'), context);
  vm.runInContext(legacyScript('session-window-host.js'), context);
  return { context, log, listeners, entries, warnings };
}

/** A window's `setup` with the real tile layout store over its localStorage, given to `keep` too. */
const withTileStore = (keep) => (context) => {
  vm.runInContext(legacyScript('tile-layout-model.js'), context);
  const store = vm.runInContext('createTileStore(localStorage)', context);
  context.tileStore = () => store;
  keep(store);
};

module.exports = { plain, settle, APP, warningConsole, memoryStorage, element, createElement, reactGlobals, terminalEntry, mainWindow, withTileStore };
