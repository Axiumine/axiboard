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

/** @import { Fn, KeyEvent, MenuItem, SearchResult, SearchOptions, HandlerKind } from './terminal-page-types' */

/** @type {(value: unknown) => value is Fn} */
const isFn = value => typeof value === 'function';
/** @type {(value: unknown) => value is Record<string, unknown>} */
const isRecord = value => typeof value === 'object' && value !== null;
/** @type {(value: Record<string, unknown>) => value is Record<string, unknown> & { nodeType: number }} */
const isNode = value => typeof value.nodeType === 'number';
/** @type {(node: { nodeType: number }) => node is Element} */
const isElement = node => node.nodeType === 1;
/** @type {(value: unknown) => value is unknown[] | Set<unknown>} */
const isList = value => Array.isArray(value) || value instanceof Set;
/** @type {(value: unknown) => value is Map<unknown, unknown>} */
const isMap = value => value instanceof Map;

/**
 * A short, stable description of a value for the log.
 * @param {unknown} value
 * @returns {unknown}
 */
function describe(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'function') return '[function]';
  if (!isRecord(value)) return value;
  if (value.__fake) return value.__fake;
  if (isNode(value)) {
    if (!isElement(value)) return `#node${value.nodeType}`;
    const cls = value.getAttribute('class');
    return `<${value.tagName.toLowerCase()}${cls ? '.' + cls.trim().split(/\s+/).join('.') : ''}>`;
  }
  if (value.session && value.terminal && value.element) return `[entry ${Reflect.get(Object(value.session), 'sessionId')}]`;
  if (depth > 3) return '[deep]';
  if (isList(value)) return [...value].map(v => describe(v, depth + 1));
  if (isMap(value)) return [...value].map(([k, v]) => [describe(k, depth + 1), describe(v, depth + 1)]);
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = describe(value[key], depth + 1);
  return out;
}

/** @type {(w: object) => w is { __advanceClock(ms: number): void }} */
const hasClock = w => '__advanceClock' in w;

/**
 * Loads the page's terminals.
 * @param {{
 *   platform?: string,
 *   appTheme?: Record<string, string> | null,
 *   storage?: Record<string, string>,
 *   stubs?: Record<string, Fn>,
 *   results?: Record<string, unknown>,
 * }} [opts]
 */
function loadTerminalPage(opts = {}) {
  const { JSDOM, VirtualConsole } = require('jsdom');
  const virtualConsole = new VirtualConsole();
  /** @type {string[][]} */
  const consoleLog = [];
  for (const level of ['log', 'info', 'warn', 'error']) virtualConsole.on(level, (...args) => consoleLog.push([level, ...args.map(a => String(a && Reflect.get(Object(a), 'message') || a))]));
  /** @type {Error[]} */
  const errors = [];
  virtualConsole.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(PAGE_HTML, { url: 'http://localhost/index.html', runScripts: 'outside-only', virtualConsole });
  const win = dom.window;
  const document = win.document;
  const context = dom.getInternalVMContext();
  /** @type {unknown[][]} */
  const log = [];
  const note = (/** @type {unknown[]} */ ...entry) => log.push(entry.map(v => describe(v)));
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
  if (!hasClock(win)) throw new Error('terminal-page: the fixed clock did not install');
  let timerId = 0;
  /** @type {{id: number, at: number, fn: () => void}[]} */
  let timers = [];
  let clock = 0;
  Object.assign(win, {
    setTimeout: (/** @type {() => void} */ fn, ms = 0) => { const id = ++timerId; timers.push({ id, at: clock + Number(ms || 0), fn }); return id; },
    clearTimeout: (/** @type {number} */ id) => { timers = timers.filter(t => t.id !== id); },
  });
  const tick = (/** @type {number} */ ms) => {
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
  /** @type {Map<number, (time: number) => void>} */
  let frames = new Map();
  Object.assign(win, {
    requestAnimationFrame: (/** @type {(time: number) => void} */ fn) => { const id = ++frameId; frames.set(id, fn); return id; },
    cancelAnimationFrame: (/** @type {number} */ id) => { frames.delete(id); },
  });
  const frame = () => { const run = [...frames.values()]; frames = new Map(); run.forEach(fn => fn(0)); };
  const flushFrames = () => { for (let i = 0; i < 20 && frames.size; i++) frame(); };

  // window.api: every call logged; promises for the invoke-style ones.
  const results = { ...(opts.results || {}) };
  /** @type {Record<string, unknown[]>} */
  const listeners = {};
  const api = new Proxy({ platform: opts.platform || 'darwin' }, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key in target) return Reflect.get(target, key);
      if (key === 'then') return undefined;
      return (/** @type {unknown[]} */ ...args) => {
        if (/^on[A-Z]/.test(key)) {
          (listeners[key] = listeners[key] || []).push(args[0]);
          note('api.' + key);
          return () => { listeners[key] = listeners[key].filter(fn => fn !== args[0]); };
        }
        note('api.' + key, ...args);
        if (key === 'getPathForFile') {
          const [file] = args;
          if (!isRecord(file)) throw new TypeError('getPathForFile: no file');
          return `/drop/${file.name}`;
        }
        const canned = results[key];
        /** @type {unknown} */
        const result = isFn(canned) ? Reflect.apply(canned, results, args) : canned;
        return win.Promise.resolve(result);
      };
    },
  });
  Object.assign(win, { api });
  const emit = (/** @type {string} */ name, /** @type {unknown[]} */ ...args) => (listeners[name] || []).forEach(fn => {
    if (!isFn(fn)) throw new TypeError(`${name}: the listener is not a function`);
    fn(...args);
  });

  // xterm and its addons.
  let terminalCount = 0;
  /** @type {Terminal[]} */
  const terminals = [];
  class FakeAddon {
    /** @param {string} name @param {...unknown} args */
    constructor(name, ...args) {
      /** @type {string} */ this.__fake = name;
      /** @type {unknown[]} */ this.args = args;
      note('new ' + name, ...args);
    }
    activate() { note(this.__fake + '.activate'); }
    dispose() { note(this.__fake + '.dispose'); }
  }
  class FitAddon extends FakeAddon {
    constructor() {
      super('FitAddon');
      /** @type {{ cols: number, rows: number }} */ this.dims = { cols: 100, rows: 30 };
    }
    proposeDimensions() { note('FitAddon.proposeDimensions'); return this.dims; }
    fit() { note('FitAddon.fit'); }
  }
  // Three matches for any query but 'none'; with decorations on, each search says which one is current (onDidChangeResults).
  class SearchAddon extends FakeAddon {
    constructor() {
      super('SearchAddon');
      /** @type {((result: SearchResult) => void)[]} */
      this.__listeners = [];
      /** @type {number} */ this.__index = -1;
    }
    get onDidChangeResults() {
      return (/** @type {(result: SearchResult) => void} */ listener) => {
        this.__listeners.push(listener);
        return { dispose: () => { this.__listeners = this.__listeners.filter(l => l !== listener); } };
      };
    }
    /** @param {string} q @param {SearchOptions} [o] */
    __fire(q, o) {
      const count = q === 'none' ? 0 : 3;
      if (!count) this.__index = -1;
      if (o && o.decorations) for (const l of this.__listeners) l({ resultIndex: this.__index, resultCount: count });
    }
    /** @param {string} q @param {SearchOptions} [o] */
    findNext(q, o) { note('SearchAddon.findNext', q, o); this.__index = o && o.incremental ? Math.max(this.__index, 0) : (this.__index + 1) % 3; this.__fire(q, o); return q !== 'none'; }
    /** @param {string} q @param {SearchOptions} [o] */
    findPrevious(q, o) { note('SearchAddon.findPrevious', q, o); this.__index = (this.__index + 2) % 3; this.__fire(q, o); return q !== 'none'; }
    clearDecorations() { note('SearchAddon.clearDecorations'); this.__index = -1; }
  }
  let webglCount = 0;
  class WebglAddon extends FakeAddon {
    constructor() {
      super(`WebglAddon#${++webglCount}`);
      /** @type {(() => void)[]} */
      this.lossHandlers = [];
    }
    /** @override @param {Terminal} [terminal] */
    activate(terminal) {
      note(this.__fake + '.activate');
      /** @type {Element | undefined} */
      const element = Reflect.get(Object(terminal), 'element');
      const screen = element && element.querySelector('.xterm-screen');
      if (screen) {
        const canvas = document.createElement('canvas');
        const name = this.__fake;
        const getExtension = (/** @type {string} */ ext) => (ext === 'WEBGL_lose_context' ? { loseContext: () => note(name + ' context lost (freed)') } : null);
        Object.assign(canvas, { getContext: (/** @type {string} */ kind) => (kind === 'webgl2' ? { getExtension } : null) });
        screen.appendChild(canvas);
        this.canvas = canvas;
      }
    }
    /** @param {() => void} fn */
    onContextLoss(fn) { this.lossHandlers.push(fn); return { dispose() {} }; }
    loseContext() { this.lossHandlers.forEach(fn => fn()); }
    /** @override */
    dispose() { note(this.__fake + '.dispose'); this.canvas?.remove(); }
  }
  class Terminal {
    /** @param {{ rows?: number } & Record<string, unknown>} options */
    constructor(options) {
      /** @type {string} */ this.__fake = `term#${++terminalCount}`;
      /** @type {Record<string, unknown>} */ this.options = { ...options };
      /** @type {{ activate(terminal: Terminal): void, dispose(): void }[]} */
      this.addons = [];
      /** @type {Record<number, unknown>} */
      this.osc = {};
      /** @type {Record<HandlerKind, ((value: unknown) => void)[]>} */
      this.handlers = { data: [], resize: [], title: [], scroll: [] };
      /** @type {unknown[]} */
      this.linkProviders = [];
      /** @type {string} */ this.selection = '';
      /** @type {{ active: { viewportY: number, baseY: number, length: number, getLine(): undefined } }} */ this.buffer = { active: { viewportY: 0, baseY: 0, length: 0, getLine: () => undefined } };
      /** @type {{ activeVersion: string }} */ this.unicode = { activeVersion: '6' };
      /** @type {number} */ this.cols = 80;
      /** @type {number | undefined} */ this.rows = options.rows;
      const self = this;
      /** @type {{ registerOscHandler(code: number, fn: unknown): { dispose(): unknown } }} */ this.parser = {
        /** @param {number} code @param {unknown} fn */
        registerOscHandler(code, fn) {
          note(self.__fake + '.registerOscHandler', code);
          self.osc[code] = fn;
          return { dispose: () => note(self.__fake + '.osc dispose', code) };
        },
      };
      terminals.push(this);
      note('new Terminal', this.__fake, options);
    }
    /** @param {{ __fake?: string, activate(terminal: Terminal): void, dispose(): void }} addon */
    loadAddon(addon) { note(this.__fake + '.loadAddon', addon.__fake || '[addon]'); this.addons.push(addon); addon.activate(this); }
    /** @param {Element} container */
    open(container) {
      note(this.__fake + '.open', container);
      const el = document.createElement('div');
      el.className = 'xterm';
      el.innerHTML = '<div class="xterm-screen"></div><textarea class="xterm-helper-textarea"></textarea>';
      container.appendChild(el);
      // xterm's own types make `element` read-only: the fake sets it on itself, as a plain assignment would.
      Object.assign(this, { element: el });
    }
    /** @param {(event: KeyEvent) => unknown} fn */
    attachCustomKeyEventHandler(fn) { note(this.__fake + '.attachCustomKeyEventHandler'); this.keyHandler = fn; }
    /** @param {HandlerKind} kind @param {(value: unknown) => void} fn */
    on(kind, fn) {
      this.handlers[kind].push(fn);
      return { dispose: () => { note(this.__fake + '.dispose on' + kind); this.handlers[kind] = this.handlers[kind].filter(f => f !== fn); } };
    }
    onData(/** @type {(value: unknown) => void} */ fn) { return this.on('data', fn); }
    onResize(/** @type {(value: unknown) => void} */ fn) { return this.on('resize', fn); }
    onTitleChange(/** @type {(value: unknown) => void} */ fn) { return this.on('title', fn); }
    onScroll(/** @type {(value: unknown) => void} */ fn) { return this.on('scroll', fn); }
    /** @param {unknown} provider */
    registerLinkProvider(provider) {
      note(this.__fake + '.registerLinkProvider');
      this.linkProviders.push(provider);
      return { dispose: () => note(this.__fake + '.linkProvider dispose') };
    }
    /** @param {unknown} data @param {() => void} [cb] */
    write(data, cb) { note(this.__fake + '.write', data); if (cb) cb(); }
    /** @param {number} cols @param {number} rows */
    resize(cols, rows) {
      note(this.__fake + '.resize', cols, rows);
      this.cols = cols; this.rows = rows;
      this.handlers.resize.forEach(fn => fn({ cols, rows }));
    }
    focus() { note(this.__fake + '.focus'); }
    scrollToBottom() { note(this.__fake + '.scrollToBottom'); }
    /** @param {number} n */
    scrollLines(n) { note(this.__fake + '.scrollLines', n); }
    /** @param {number} n */
    scrollToLine(n) { note(this.__fake + '.scrollToLine', n); }
    hasSelection() { return !!this.selection; }
    getSelection() { return this.selection; }
    dispose() {
      note(this.__fake + '.dispose');
      for (const addon of [...this.addons].reverse()) addon.dispose();
    }
    // Test drivers, not xterm's.
    /** @param {unknown} data */
    type(data) { this.handlers.data.forEach(fn => fn(data)); }
    /** @param {string} text */
    title(text) { this.handlers.title.forEach(fn => fn(text)); }
    /** @param {Partial<KeyEvent>} event */
    key(event) {
      /** @type {KeyEvent} */
      const e = { type: 'keydown', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, keyCode: 0, isComposing: false, ...event };
      e.prevented = false;
      e.preventDefault = () => { e.prevented = true; };
      if (!this.keyHandler) throw new TypeError('terminal-page: no key handler');
      const result = this.keyHandler(e);
      return { result, prevented: e.prevented, handled: !!e._handled };
    }
  }
  class WebLinksAddon extends FakeAddon {
    /** @param {unknown} handler @param {unknown} options */
    constructor(handler, options) { super('WebLinksAddon', handler, options); }
  }
  class UnicodeGraphemesAddon extends FakeAddon { constructor() { super('UnicodeGraphemesAddon'); } }
  Object.assign(win, {
    Terminal,
    FitAddon: { FitAddon },
    WebLinksAddon: { WebLinksAddon },
    SearchAddon: { SearchAddon },
    UnicodeGraphemesAddon: { UnicodeGraphemesAddon },
    WebglAddon: { WebglAddon },
  });

  // IntersectionObserver: see(element, visible) tells the observers watching it.
  /** @type {FakeObserver[]} */
  const observers = [];
  class FakeObserver {
    /** @param {(entries: { isIntersecting: boolean, target: Element }[]) => void} callback */
    constructor(callback) {
      /** @type {(entries: { isIntersecting: boolean, target: Element }[]) => void} */ this.callback = callback;
      /** @type {Set<Element>} */
      this.targets = new Set();
      observers.push(this);
    }
    observe(/** @type {Element} */ target) { this.targets.add(target); }
    disconnect() { this.targets.clear(); }
  }
  Object.assign(win, { IntersectionObserver: FakeObserver });
  const see = (/** @type {Element} */ element, /** @type {boolean} */ isIntersecting) => {
    for (const observer of observers) if (observer.targets.has(element)) observer.callback([{ isIntersecting, target: element }]);
  };

  if (opts.appTheme) {
    const AppTheme = {
      terminalPalette: () => opts.appTheme,
      color: (/** @type {string} */ value, /** @type {string} */ property) => `themed(${value},${property})`,
    };
    Object.assign(win, { AppTheme });
  }

  // The other page scripts' functions the terminal code calls.
  /** @type {(name: string, result?: unknown) => Fn} */
  const stub = (name, result) => (...args) => { note(name, ...args); return isFn(result) ? result(...args) : result; };
  /** @type {() => Map<unknown, { element: Element }>} */
  const openMap = () => vm.runInContext('openSessions', context);
  /** @type {() => Map<unknown, Element>} */
  const cardMap = () => vm.runInContext('gridCards', context);
  const byId = (/** @type {string} */ id) => {
    const found = document.getElementById(id);
    if (!found) throw new TypeError(`terminal-page: no #${id}`);
    return found;
  };
  const stubs = {
    setActiveSession: stub('setActiveSession'),
    clearNotifications: stub('clearNotifications'),
    showGridView: stub('showGridView', () => byId('terminals').classList.add('grid-layout')),
    focusGridCard: stub('focusGridCard'),
    wrapInGridCard: stub('wrapInGridCard', (/** @type {unknown} */ id) => {
      const card = document.createElement('div');
      card.className = 'grid-card';
      const entry = openMap().get(id);
      if (!entry) throw new TypeError(`terminal-page: no session ${id}`);
      byId('terminals').appendChild(card);
      card.appendChild(entry.element);
      cardMap().set(id, card);
    }),
    hidePlanViewer: stub('hidePlanViewer'),
    showTerminalHeader: stub('showTerminalHeader'),
    updatePtyTitle: stub('updatePtyTitle'),
    toggleGridView: stub('toggleGridView'),
    isSessionNavKey: (/** @type {KeyEvent} */ e) => e.key === ']' && e.metaKey && e.shiftKey,
    handleSessionNavKey: stub('handleSessionNavKey'),
    isLineJumpKey: (/** @type {KeyEvent} */ e) => (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (opts.platform === 'linux' ? e.ctrlKey : e.metaKey) && !e.shiftKey && !e.altKey,
    showContextMenu: stub('showContextMenu', (/** @type {MenuItem[]} */ items) => {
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
    shellEscape: (/** @type {string} */ s) => `'${s}'`,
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

  /** @type {(code: string) => unknown} */
  const run = code => vm.runInContext(code, context);
  const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
  return {
    window: win, document, log, note, run, emit, tick, frame, flushFrames, see, settle, terminals, observers, errors, console: consoleLog,
    /** The log since the last take, cleared. */
    take: () => log.splice(0),
    /** The entry of a session (openSessions). */
    entry: (/** @type {string} */ id) => openMap().get(id),
    storage: () => {
      /** @type {Record<string, string | null>} */
      const out = {};
      for (let i = 0; i < win.localStorage.length; i++) { const k = String(win.localStorage.key(i)); out[k] = win.localStorage.getItem(k); }
      return out;
    },
    close: () => { try { win.close(); } catch {} },
  };
}

module.exports = { loadTerminalPage, legacyTerminals, terminalClassic, describe, LEGACY_SCRIPTS };
