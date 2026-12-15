// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The page's terminals in jsdom, for the tests of the terminal manager:
// xterm, its addons, the WebGL addon and IntersectionObserver are fakes that
// log what is done to them, and the functions of the other page scripts the
// terminal code calls (grid view, header, context menu...) are stubs that log
// their calls. The terminal code is what index.html runs: the legacy classic
// scripts (terminal-zoom, terminal-themes, terminal-links, terminal-gpu,
// terminal-manager) while they exist, else the TypeScript of
// src/renderer/terminal through a classic build (esbuild IIFE) that publishes
// the same globals, as the islands bundle does.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = path.resolve(__dirname, '..');
const LEGACY = path.join(APP, 'src/renderer/legacy');
const { legacyOrClassic } = require('./classic/pages');
const TERMINAL = path.join(APP, 'src/renderer/terminal');
const LEGACY_SCRIPTS = ['terminal-zoom.js', 'terminal-themes.js', 'terminal-links.js', 'terminal-gpu.js', 'terminal-manager.js'];
const FIXED_NOW = Date.UTC(2026, 0, 15, 10, 30, 0);

/** Whether the page still loads the legacy terminal scripts. */
const legacyTerminals = () => fs.existsSync(legacyOrClassic(LEGACY, 'terminal-manager.js'));

/** The TypeScript terminal modules as one classic script that publishes their globals (as islands/index.tsx does). */
function terminalClassic() {
  return require('./terminal-classic').terminalScript({ install: ['installTerminals'] });
}

/** The terminal scripts the page runs, as [filename, code]. */
function terminalScripts() {
  if (legacyTerminals()) return LEGACY_SCRIPTS.map(name => [legacyOrClassic(LEGACY, name), fs.readFileSync(legacyOrClassic(LEGACY, name), 'utf8')]);
  return [[path.join(TERMINAL, 'terminal-classic.js'), terminalClassic()]];
}

// app.js's lexical globals the terminal code reads.
const APP_GLOBALS = `
const openSessions = new Map();
const sessionMap = new Map();
let activeSessionId = null;
let gridViewActive = false;
const gridCards = new Map();
let activePtyIds = new Set();
const terminalsEl = document.getElementById('terminals');
const placeholder = document.getElementById('placeholder');
const gridViewerCount = document.getElementById('grid-viewer-count');
const terminalHeader = document.getElementById('terminal-header');
`;

const PAGE_HTML = `<!doctype html><html><head></head><body>
<div id="placeholder"></div><div id="terminal-header"></div><span id="grid-viewer-count"></span>
<div id="terminals"></div>
<div class="session-item" data-session-id="s1"></div><div class="session-item active" data-session-id="s2"></div>
</body></html>`;

/** A short, stable description of a value for the log. */
function describe(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'function') return '[function]';
  if (typeof value !== 'object') return value;
  if (value.__fake) return value.__fake;
  if (typeof value.nodeType === 'number') {
    const el = /** @type {any} */ (value);
    if (el.nodeType !== 1) return `#node${el.nodeType}`;
    const cls = el.getAttribute('class');
    return `<${el.tagName.toLowerCase()}${cls ? '.' + cls.trim().split(/\s+/).join('.') : ''}>`;
  }
  if (value.session && value.terminal && value.element) return `[entry ${value.session.sessionId}]`;
  if (depth > 3) return '[deep]';
  if (Array.isArray(value) || value instanceof Set) return [...value].map(v => describe(v, depth + 1));
  if (value instanceof Map) return [...value].map(([k, v]) => [describe(k, depth + 1), describe(v, depth + 1)]);
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = describe(value[key], depth + 1);
  return out;
}

/**
 * Loads the page's terminals.
 * @param {{
 *   platform?: string,
 *   appTheme?: Record<string, string> | null,
 *   storage?: Record<string, string>,
 *   stubs?: Record<string, Function>,
 *   results?: Record<string, unknown>,
 * }} [opts]
 */
function loadTerminalPage(opts = {}) {
  const { JSDOM, VirtualConsole } = require('jsdom');
  const virtualConsole = new VirtualConsole();
  const consoleLog = [];
  for (const level of ['log', 'info', 'warn', 'error']) virtualConsole.on(level, (...args) => consoleLog.push([level, ...args.map(a => String(a && a.message || a))]));
  const errors = [];
  virtualConsole.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(PAGE_HTML, { url: 'http://localhost/index.html', runScripts: 'outside-only', virtualConsole });
  const win = /** @type {any} */ (dom.window);
  const document = win.document;
  const context = dom.getInternalVMContext();
  /** @type {unknown[][]} */
  const log = [];
  const note = (...entry) => log.push(entry.map(v => describe(v)));
  for (const [key, value] of Object.entries(opts.storage || {})) win.localStorage.setItem(key, value);

  // A fixed clock: Date and the timers move only with tick().
  vm.runInContext(`(() => {
    const RealDate = Date; let now = ${FIXED_NOW};
    class FixedDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(now); else super(...args); }
      static now() { return now; }
    }
    globalThis.Date = FixedDate;
    globalThis.__advanceClock = ms => { now += ms; };
  })();`, context);
  let timerId = 0;
  /** @type {{id: number, at: number, fn: Function}[]} */
  let timers = [];
  let clock = 0;
  win.setTimeout = (fn, ms = 0) => { const id = ++timerId; timers.push({ id, at: clock + Number(ms || 0), fn }); return id; };
  win.clearTimeout = id => { timers = timers.filter(t => t.id !== id); };
  const tick = ms => {
    const until = clock + ms;
    for (;;) {
      const due = timers.filter(t => t.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      timers = timers.filter(t => t !== due);
      win.__advanceClock(due.at - clock);
      clock = due.at;
      due.fn();
    }
    win.__advanceClock(until - clock);
    clock = until;
  };
  let frameId = 0;
  /** @type {Map<number, Function>} */
  let frames = new Map();
  win.requestAnimationFrame = fn => { const id = ++frameId; frames.set(id, fn); return id; };
  win.cancelAnimationFrame = id => { frames.delete(id); };
  const frame = () => { const run = [...frames.values()]; frames = new Map(); run.forEach(fn => fn(0)); };
  const flushFrames = () => { for (let i = 0; i < 20 && frames.size; i++) frame(); };

  // window.api: every call logged; promises for the invoke-style ones.
  const results = { ...(opts.results || {}) };
  const listeners = {};
  const api = new Proxy({ platform: opts.platform || 'darwin' }, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key in target) return target[key];
      if (key === 'then') return undefined;
      return (...args) => {
        if (/^on[A-Z]/.test(key)) {
          (listeners[key] = listeners[key] || []).push(args[0]);
          note('api.' + key);
          return () => { listeners[key] = listeners[key].filter(fn => fn !== args[0]); };
        }
        note('api.' + key, ...args);
        if (key === 'getPathForFile') return `/drop/${args[0].name}`;
        const result = typeof results[key] === 'function' ? /** @type {Function} */ (results[key])(...args) : results[key];
        return win.Promise.resolve(result);
      };
    },
  });
  win.api = api;
  const emit = (name, ...args) => (listeners[name] || []).forEach(fn => fn(...args));

  // xterm and its addons.
  let terminalCount = 0;
  const terminals = [];
  class FakeAddon {
    constructor(name, ...args) { this.__fake = name; this.args = args; note('new ' + name, ...args); }
    activate() { note(this.__fake + '.activate'); }
    dispose() { note(this.__fake + '.dispose'); }
  }
  class FitAddon extends FakeAddon {
    constructor() { super('FitAddon'); this.dims = { cols: 100, rows: 30 }; }
    proposeDimensions() { note('FitAddon.proposeDimensions'); return this.dims; }
    fit() { note('FitAddon.fit'); }
  }
  // Three matches for any query but 'none'; with decorations on, each search says which one is current (onDidChangeResults).
  class SearchAddon extends FakeAddon {
    constructor() { super('SearchAddon'); this.__listeners = []; this.__index = -1; }
    get onDidChangeResults() {
      return listener => {
        this.__listeners.push(listener);
        return { dispose: () => { this.__listeners = this.__listeners.filter(l => l !== listener); } };
      };
    }
    __fire(q, o) {
      const count = q === 'none' ? 0 : 3;
      if (!count) this.__index = -1;
      if (o && o.decorations) for (const l of this.__listeners) l({ resultIndex: this.__index, resultCount: count });
    }
    findNext(q, o) { note('SearchAddon.findNext', q, o); this.__index = o && o.incremental ? Math.max(this.__index, 0) : (this.__index + 1) % 3; this.__fire(q, o); return q !== 'none'; }
    findPrevious(q, o) { note('SearchAddon.findPrevious', q, o); this.__index = (this.__index + 2) % 3; this.__fire(q, o); return q !== 'none'; }
    clearDecorations() { note('SearchAddon.clearDecorations'); this.__index = -1; }
  }
  let webglCount = 0;
  class WebglAddon extends FakeAddon {
    constructor() { super(`WebglAddon#${++webglCount}`); this.lossHandlers = []; }
    activate(terminal) {
      note(this.__fake + '.activate');
      const screen = terminal.element && terminal.element.querySelector('.xterm-screen');
      if (screen) {
        const canvas = document.createElement('canvas');
        const name = this.__fake;
        canvas.getContext = kind => (kind === 'webgl2' ? { getExtension: ext => (ext === 'WEBGL_lose_context' ? { loseContext: () => note(name + ' context lost (freed)') } : null) } : null);
        screen.appendChild(canvas);
        this.canvas = canvas;
      }
    }
    onContextLoss(fn) { this.lossHandlers.push(fn); return { dispose() {} }; }
    loseContext() { this.lossHandlers.forEach(fn => fn()); }
    dispose() { note(this.__fake + '.dispose'); this.canvas?.remove(); }
  }
  class Terminal {
    constructor(options) {
      this.__fake = `term#${++terminalCount}`;
      this.options = { ...options };
      this.addons = [];
      this.osc = {};
      this.handlers = { data: [], resize: [], title: [], scroll: [] };
      this.linkProviders = [];
      this.selection = '';
      this.buffer = { active: { viewportY: 0, baseY: 0, length: 0, getLine: () => undefined } };
      this.unicode = { activeVersion: '6' };
      this.cols = 80;
      this.rows = options.rows;
      const self = this;
      this.parser = {
        registerOscHandler(code, fn) {
          note(self.__fake + '.registerOscHandler', code);
          self.osc[code] = fn;
          return { dispose: () => note(self.__fake + '.osc dispose', code) };
        },
      };
      terminals.push(this);
      note('new Terminal', this.__fake, options);
    }
    loadAddon(addon) { note(this.__fake + '.loadAddon', addon.__fake || '[addon]'); this.addons.push(addon); addon.activate(this); }
    open(container) {
      note(this.__fake + '.open', container);
      const el = document.createElement('div');
      el.className = 'xterm';
      el.innerHTML = '<div class="xterm-screen"></div><textarea class="xterm-helper-textarea"></textarea>';
      container.appendChild(el);
      // xterm's own types make `element` read-only: the fake sets it on itself, as a plain assignment would.
      Object.assign(this, { element: el });
    }
    attachCustomKeyEventHandler(fn) { note(this.__fake + '.attachCustomKeyEventHandler'); this.keyHandler = fn; }
    on(kind, fn) {
      this.handlers[kind].push(fn);
      return { dispose: () => { note(this.__fake + '.dispose on' + kind); this.handlers[kind] = this.handlers[kind].filter(f => f !== fn); } };
    }
    onData(fn) { return this.on('data', fn); }
    onResize(fn) { return this.on('resize', fn); }
    onTitleChange(fn) { return this.on('title', fn); }
    onScroll(fn) { return this.on('scroll', fn); }
    registerLinkProvider(provider) {
      note(this.__fake + '.registerLinkProvider');
      this.linkProviders.push(provider);
      return { dispose: () => note(this.__fake + '.linkProvider dispose') };
    }
    write(data, cb) { note(this.__fake + '.write', data); if (cb) cb(); }
    resize(cols, rows) {
      note(this.__fake + '.resize', cols, rows);
      this.cols = cols; this.rows = rows;
      this.handlers.resize.forEach(fn => fn({ cols, rows }));
    }
    focus() { note(this.__fake + '.focus'); }
    scrollToBottom() { note(this.__fake + '.scrollToBottom'); }
    scrollLines(n) { note(this.__fake + '.scrollLines', n); }
    scrollToLine(n) { note(this.__fake + '.scrollToLine', n); }
    hasSelection() { return !!this.selection; }
    getSelection() { return this.selection; }
    dispose() {
      note(this.__fake + '.dispose');
      for (const addon of [...this.addons].reverse()) addon.dispose();
    }
    // Test drivers, not xterm's.
    type(data) { this.handlers.data.forEach(fn => fn(data)); }
    title(text) { this.handlers.title.forEach(fn => fn(text)); }
    key(event) {
      const e = { type: 'keydown', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, keyCode: 0, isComposing: false, ...event };
      e.prevented = false;
      e.preventDefault = () => { e.prevented = true; };
      const result = this.keyHandler(e);
      return { result, prevented: e.prevented, handled: !!e._handled };
    }
  }
  win.Terminal = Terminal;
  win.FitAddon = { FitAddon };
  win.WebLinksAddon = { WebLinksAddon: class extends FakeAddon { constructor(handler, options) { super('WebLinksAddon', handler, options); } } };
  win.SearchAddon = { SearchAddon };
  win.UnicodeGraphemesAddon = { UnicodeGraphemesAddon: class extends FakeAddon { constructor() { super('UnicodeGraphemesAddon'); } } };
  win.WebglAddon = { WebglAddon };

  // IntersectionObserver: see(element, visible) tells the observers watching it.
  const observers = [];
  win.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; this.targets = new Set(); observers.push(this); }
    observe(target) { this.targets.add(target); }
    disconnect() { this.targets.clear(); }
  };
  const see = (element, isIntersecting) => {
    for (const observer of observers) if (observer.targets.has(element)) observer.callback([{ isIntersecting, target: element }]);
  };

  if (opts.appTheme) {
    win.AppTheme = {
      terminalPalette: () => opts.appTheme,
      color: (value, property) => `themed(${value},${property})`,
    };
  }

  // The other page scripts' functions the terminal code calls.
  const stub = (name, result) => (...args) => { note(name, ...args); return typeof result === 'function' ? result(...args) : result; };
  const stubs = {
    setActiveSession: stub('setActiveSession'),
    clearNotifications: stub('clearNotifications'),
    showGridView: stub('showGridView', () => document.getElementById('terminals').classList.add('grid-layout')),
    focusGridCard: stub('focusGridCard'),
    wrapInGridCard: stub('wrapInGridCard', id => {
      const card = document.createElement('div');
      card.className = 'grid-card';
      const entry = vm.runInContext('openSessions', context).get(id);
      document.getElementById('terminals').appendChild(card);
      card.appendChild(entry.element);
      vm.runInContext('gridCards', context).set(id, card);
    }),
    hidePlanViewer: stub('hidePlanViewer'),
    showTerminalHeader: stub('showTerminalHeader'),
    updatePtyTitle: stub('updatePtyTitle'),
    toggleGridView: stub('toggleGridView'),
    isSessionNavKey: e => e.key === ']' && e.metaKey && e.shiftKey,
    handleSessionNavKey: stub('handleSessionNavKey'),
    isLineJumpKey: e => (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (opts.platform === 'linux' ? e.ctrlKey : e.metaKey) && !e.shiftKey && !e.altKey,
    showContextMenu: stub('showContextMenu', (items) => {
      const menu = document.createElement('div');
      menu.className = 'ctx-menu';
      for (const item of items) {
        if (item.head) continue;
        const row = document.createElement('div');
        row.className = 'ctx-item';
        row.textContent = item.label;
        row.addEventListener('click', () => item.onClick());
        menu.appendChild(row);
      }
      document.body.appendChild(menu);
      return menu;
    }),
    placeMenu: stub('placeMenu'),
    openFileInPanel: stub('openFileInPanel'),
    shellEscape: s => `'${s}'`,
    leaveTaskLogView: stub('leaveTaskLogView'),
    syncTileLayout: stub('syncTileLayout'),
    onSessionShown: stub('onSessionShown'),
    noteScreen: stub('noteScreen'),
    forgetProjectSessionState: stub('forgetProjectSessionState'),
    ...(opts.stubs || {}),
  };
  for (const [name, fn] of Object.entries(stubs)) win[name] = fn;

  new vm.Script(APP_GLOBALS, { filename: 'app-globals.js' }).runInContext(context);
  for (const [filename, code] of terminalScripts()) new vm.Script(code, { filename }).runInContext(context);

  const run = code => vm.runInContext(code, context);
  const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
  return {
    window: win, document, log, note, run, emit, tick, frame, flushFrames, see, settle, terminals, observers, errors, console: consoleLog,
    /** The log since the last take, cleared. */
    take: () => log.splice(0),
    /** The entry of a session (openSessions). */
    entry: id => run('openSessions').get(id),
    storage: () => {
      const out = {};
      for (let i = 0; i < win.localStorage.length; i++) { const k = win.localStorage.key(i); out[k] = win.localStorage.getItem(k); }
      return out;
    },
    close: () => { try { win.close(); } catch {} },
  };
}

module.exports = { loadTerminalPage, legacyTerminals, terminalClassic, describe, LEGACY_SCRIPTS };
