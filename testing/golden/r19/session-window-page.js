// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A jsdom page for the session window (session-window.js) and the main window's
// side of it (session-window-host.js), and later the TypeScript modules that
// replace them, driven through the page's globals, DOM events and the fake
// window.api's listeners only, so the same scenarios run before and after each
// conversion.
//
// Each script is the legacy file while it exists (a classic script, at its
// place in index.html's tag order: session-window.js first, the host later), else
// its converted module: a LEGACY entry of testing/renderer-classic.js
// (rendererScript with its modules, globals and install), installed BEFORE every
// classic script, as the islands bundle is. The page's stand-ins for what app.js,
// dialogs.js, terminal-manager, tile-view, tool-window and the others give these
// scripts are all window properties set in beforeScripts, so the order of the
// scripts does not matter; they record what they were called with (`log`).
// The converted entries (not added yet):
//   'session-window.js':      modules ['views/session-window/session-window'], globals ['defineSessionWindowGlobals'], install ['installSessionWindow']
//   'session-window-host.js': modules ['views/session-window/host'], globals ['defineSessionWindowHostGlobals'], install ['installSessionWindowHost']
//
// Time is the fake clock (REPLAY_HOLD_MS, the 20 s relay limit, setTimeout 0).
// window.close is a recorder; document.hidden is a switch.
const fs = require('node:fs');
const path = require('node:path');

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic } = require('../../classic/pages');

const PAGE = `<!doctype html><html><head></head><body>
<div id="app-container">
<div id="sidebar"></div>
<div id="main">
  <div id="placeholder"></div>
  <div id="terminal-area">
    <div id="terminal-header" style="display:none;"><span id="terminal-header-name"></span><span id="terminal-header-id"></span><div id="terminal-header-controls"><button id="terminal-stop-btn">Stop</button></div></div>
    <div id="terminals"></div>
  </div>
</div>
</div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/** The window.api subscriptions these scripts register. */
const SUBSCRIPTIONS = [
  'onTerminalReplayed', 'onMoveSessionToWindow', 'onSessionOwnerChanged', 'onProcessExited',
  'onSessionWindowRun', 'onSessionDetected', 'onSessionForked',
];

/** @param {string} name */
const legacyExists = name => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/** @param {string} name  'session-window.js' or 'session-window-host.js' */
function sourceOf(name) {
  if (legacyExists(name)) return 'legacy';
  const { LEGACY } = require('../../renderer-classic');
  if (LEGACY[name]) return 'converted';
  throw new Error(`r19 session window page: no ${name} (legacy file or LEGACY entry)`);
}

/**
 * @typedef {object} SessionWindowPageOptions
 * @property {'main' | 'project' | 'session'} [window]  the kind of window (default 'main'); 'session' opens ?sessionWindow=<sessionId>
 * @property {string} [sessionId]  the session of a session window (default 'S1')
 * @property {string} [url]  the page's address, instead of the one `window` makes
 * @property {boolean} [host]  load session-window-host.js too (default false)
 * @property {boolean} [hostOnly]  load session-window-host.js without session-window.js
 * @property {boolean} [keepLoad]  keep what the scripts called while loading in the first snapshot
 * @property {Array<any>} [layouts]  the layouts the tile store holds at load: {id, scope, tree}
 * @property {Record<string, string>} [localStorage]
 * @property {Record<string, string>} [sessionStorage]
 * @property {string[]} [without]  stand-ins to leave out (the page does not have them): 'tileStore', 'setupWindowPin', 'graftTile'...
 * @property {string | null} [active]  activeSessionId at load
 */

/**
 * The page.
 * @param {any} golden testing/golden
 * @param {SessionWindowPageOptions} [opts]
 */
async function loadSessionWindowPage(golden, opts = {}) {
  const { rendererScript, LEGACY } = require('../../renderer-classic');
  const kind = opts.window || 'main';
  const sessionId = opts.sessionId || 'S1';
  const names = [...(opts.hostOnly ? [] : ['session-window.js']), ...(opts.host || opts.hostOnly ? ['session-window-host.js'] : [])];
  const sources = Object.fromEntries(names.map(n => [n, sourceOf(n)]));
  const converted = names.filter(n => sources[n] === 'converted');
  const convertedScript = converted.length === 0 ? '' : rendererScript({
    modules: converted.flatMap(n => LEGACY[n].modules),
    install: converted.flatMap(n => LEGACY[n].install || []),
    globals: converted.flatMap(n => LEGACY[n].globals || []),
  });
  const tags = names.filter(n => sources[n] === 'legacy').map(n => `<script src="${n}"></script>`);
  const html = PAGE.replace('SCRIPTS', tags.join('\n'));
  const url = opts.url || (kind === 'session' ? `http://localhost/index.html?sessionWindow=${encodeURIComponent(sessionId)}` : 'http://localhost/index.html');

  /** @type {string[]} */
  const log = [];
  /** @param {...any} parts */
  const L = (...parts) => log.push(parts.map(p => (typeof p === 'string' ? p : JSON.stringify(p) ?? 'undefined')).join(' '));

  /** What the scenarios change in what the stand-ins say and do. */
  const config = {
    /** @type {any[]} getSessionStates' answer */ states: [],
    /** @type {null | (() => Promise<any>)} */ statesCall: null,
    /** @type {any[]} persistedTerminalSessions' answer */ persisted: [],
    /** the answer of closeSessionWindow */ closes: true,
    /** @type {(...a: any[]) => Promise<any>} */ run: () => Promise.resolve(true),
    /** @type {(...a: any[]) => Promise<any>} */ openTerminal: () => Promise.resolve({ ok: true, reattached: true, mcpActive: true }),
    /** @type {'ok' | 'closed' | 'none' | 'throw'} what the page's openSession does */ openMode: 'ok',
    /** @type {any} what openRawTerminalSession answers */ rawResult: { ok: true, reattached: true },
    /** @type {'id' | 'none'} */ launch: 'id',
    /** @type {Record<string, string>} tileCurrentId's re-keys */ tileRekeys: {},
    /** @type {any[]} the tile store's layouts */ layouts: opts.layouts ? JSON.parse(JSON.stringify(opts.layouts)) : [],
    /** @type {any} the overview's dock tree */ dock: null,
    overviewOpen: false,
    hidden: false,
  };

  const env = await golden.loadLegacy({
    html,
    url,
    primitives: false,
    localStorage: opts.localStorage || {},
    sessionStorage: opts.sessionStorage || {},
    results: {
      getSessionStates: () => (config.statesCall ? config.statesCall() : Promise.resolve(config.states)),
      sessionWindowRun: (/** @type {any[]} */ ...a) => config.run(...a),
      openTerminal: (/** @type {any[]} */ ...a) => config.openTerminal(...a),
      closeSessionWindow: () => Promise.resolve(config.closes),
      focusSessionWindow: () => Promise.resolve(true),
      openSessionWindow: () => Promise.resolve(true),
      moveSessionToWindow: () => Promise.resolve(true),
    },
    beforeScripts: (/** @type {any} */ page) => {
      const w = page.window;
      const doc = w.document;
      const define = (/** @type {any} */ target, /** @type {string} */ name, /** @type {any} */ value) => Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });
      // React's scheduler (the converted modules' roots) takes setImmediate when the page has one, else the page's
      // setTimeout, which is the fake clock: its own tasks would count as the page's timers. Node's setImmediate keeps
      // them out of the clock (the legacy scripts never call it).
      define(w, 'setImmediate', (/** @type {any} */ fn, /** @type {any[]} */ ...args) => setImmediate(fn, ...args));
      if (kind === 'project') w.PROJECT_WINDOW = { projectId: 'p1' };

      // ---- jsdom has no geometry and a window.close that closes it ----
      define(w, 'close', () => L('window.close'));
      Object.defineProperty(doc, 'hidden', { configurable: true, get: () => config.hidden });
      const zero = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 };
      w.HTMLElement.prototype.getBoundingClientRect = function () {
        const box = this.__rect;
        return box ? { left: 0, top: 0, x: 0, y: 0, right: box.width, bottom: box.height, ...box } : { ...zero };
      };

      // ---- the sessions and their terminals ----
      w.activePtyIds = new w.Set();
      w.openSessions = new w.Map();
      w.sessionMap = new w.Map();
      w.terminalWriteBuffers = new w.Map();
      w.activeSessionId = opts.active ?? null;

      /** An xterm with what these files use; writes wait for parse(), as xterm parses later. */
      const fakeTerminal = (/** @type {string} */ id, /** @type {any} */ textarea, /** @type {{cols?: number, rows?: number}} */ size = {}) => {
        const pending = /** @type {any[]} */ ([]);
        const resized = /** @type {any[]} */ ([]);
        const terminal = {
          options: { disableStdin: false },
          cols: size.cols ?? 120,
          rows: size.rows ?? 40,
          textarea,
          pending,
          reset: () => L(`terminal ${id} reset`),
          write: (/** @type {string} */ data, /** @type {any} */ done) => { L(`terminal ${id} write ${JSON.stringify(data)}${done ? ' (with callback)' : ''}`); pending.push({ data, done }); },
          focus: () => textarea.focus(),
          /** As xterm 6's: an unchanged size does nothing, a change reaches onResize. */
          resize: (/** @type {number} */ cols, /** @type {number} */ rows) => {
            if (cols === terminal.cols && rows === terminal.rows) return;
            terminal.cols = cols;
            terminal.rows = rows;
            [...resized].forEach(fn => fn({ cols, rows }));
          },
          onResize: (/** @type {Function} */ fn) => {
            resized.push(fn);
            return { dispose: () => { resized.splice(resized.indexOf(fn), 1); } };
          },
          resizeListeners: () => resized.length,
          /** xterm has read what was written: the callbacks run. */
          parse: () => { while (pending.length) pending.shift().done?.(); },
        };
        return terminal;
      };

      /** The terminal of a session, as createTerminalEntry leaves it in #terminals. */
      const makeEntry = (/** @type {string} */ id, /** @type {any} */ extra = {}, /** @type {{cols?: number, rows?: number, closed?: boolean}} */ more = {}) => {
        const element = doc.createElement('div');
        element.className = 'terminal-container';
        element.dataset.sessionId = id;
        const textarea = doc.createElement('textarea');
        textarea.className = 'xterm-helper-textarea';
        element.appendChild(textarea);
        doc.getElementById('terminals').appendChild(element);
        if (!w.sessionMap.has(id) || Object.keys(extra).length) {
          w.sessionMap.set(id, { sessionId: id, name: `Demo ${id}`, projectPath: '/demo/app', runtime: 'claude', ...extra });
        }
        const entry = { session: w.sessionMap.get(id), element, terminal: fakeTerminal(id, textarea, more), closed: !!more.closed };
        w.openSessions.set(id, entry);
        return entry;
      };
      /** A session the lists know, with no terminal here yet. */
      const know = (/** @type {string} */ id, /** @type {any} */ extra = {}) => {
        const session = { sessionId: id, name: `Demo ${id}`, projectPath: '/demo/app', runtime: 'claude', ...extra };
        w.sessionMap.set(id, session);
        return session;
      };

      // ---- what app.js, dialogs.js, terminal-manager.ts, tile-view.ts and the others give the scripts ----
      let launched = 0;
      const nameEl = doc.getElementById('terminal-header-name');
      const idEl = doc.getElementById('terminal-header-id');
      w.showSession = (/** @type {string} */ id) => {
        L('showSession', id);
        if (!id) return;
        w.activeSessionId = id;
        const s = w.sessionMap.get(id);
        nameEl.textContent = s ? s.name || s.summary || id : id;
        idEl.textContent = id;
      };
      w.openSession = async (/** @type {any} */ session) => {
        const id = session.sessionId;
        L('openSession', id);
        if (config.openMode === 'throw') throw new w.Error('open failed');
        if (config.openMode !== 'none') {
          let entry = w.openSessions.get(id);
          if (!entry) {
            entry = makeEntry(id);
            w.beginTerminalReplay(entry); // createTerminalEntry's hook
          }
          const result = await w.api.openTerminal(id, session.projectPath, false, null);
          w.endTerminalReplay(entry, result);
          if (config.openMode === 'closed') entry.closed = true;
        }
        w.showSession(id);
      };
      w.launchNewSession = async (/** @type {any} */ project, /** @type {any} */ options, /** @type {any} */ o) => {
        L('launchNewSession', project, options ?? null, o ?? null);
        if (config.launch === 'none') return undefined;
        const id = `N${++launched}`;
        makeEntry(id, { projectPath: project && project.projectPath });
        w.activePtyIds.add(id);
        return id;
      };
      w.openRawTerminalSession = async (/** @type {any} */ session, /** @type {any} */ options) => {
        L('openRawTerminalSession', session && session.sessionId, options ?? null);
        if (session && session.sessionId && !w.openSessions.has(session.sessionId)) makeEntry(session.sessionId, session);
        return config.rawResult;
      };
      w.navigateSession = (/** @type {any[]} */ ...a) => L('navigateSession', a);
      w.loadProjects = () => { L('loadProjects'); return Promise.resolve(); };
      w.persistedTerminalSessions = () => config.persisted;
      w.flushTerminalBuffer = (/** @type {string} */ id) => L('flushTerminalBuffer', id);
      w.destroySession = (/** @type {string} */ id, /** @type {any} */ o) => {
        L('destroySession', id, o);
        const entry = w.openSessions.get(id);
        if (entry) { entry.element.remove(); w.openSessions.delete(id); }
      };
      w.createTerminalEntry = (/** @type {any} */ session) => {
        L('createTerminalEntry', session.sessionId);
        return makeEntry(session.sessionId, {}, { cols: 80, rows: 24 });
      };
      w.safeFit = (/** @type {any} */ entry) => L('safeFit', entry.session.sessionId);
      w.setSessionMcpActive = (/** @type {string} */ id, /** @type {boolean} */ on) => L('setSessionMcpActive', id, on);
      w.setupWindowPin = (/** @type {any} */ button) => { L('setupWindowPin', button.id); button.dataset.pin = 'set up'; };
      w.terminalGpu = { hold: (/** @type {string} */ id, /** @type {boolean} */ on, /** @type {any} */ terminal) => L('terminalGpu.hold', id, on, terminal ? 'terminal' : 'no terminal') };
      w.ICONS = { popOut: (/** @type {number} */ size) => `<svg data-icon="popOut" width="${size}"></svg>` };

      // The split's tiles and the overview's dock: a store of layouts and trees that record what is done to them.
      w.tileState = { scope: 'main', tree: null };
      /** @type {(tree: any) => string[]} */
      const tileIds = (/** @type {any} */ tree) => (!tree ? [] : tree.session ? [tree.session] : [...tileIds(tree.a), ...tileIds(tree.b)]);
      /** graftTile: the leaf of `anchor` becomes `sub`. */
      /** @type {(tree: any, anchor: string, sub: any) => any} */
      const graft = (/** @type {any} */ tree, /** @type {string} */ anchor, /** @type {any} */ sub) => (tree.session
        ? (tree.session === anchor ? sub : tree)
        : { ...tree, a: graft(tree.a, anchor, sub), b: graft(tree.b, anchor, sub) });
      w.tileIds = tileIds;
      w.graftTile = (/** @type {any} */ tree, /** @type {string} */ anchor, /** @type {any} */ sub) => { L('graftTile', tree, anchor, sub); return graft(tree, anchor, sub); };
      w.tileStore = () => ({
        all: () => config.layouts.map((/** @type {any} */ l) => ({ ...l })),
        drop: (/** @type {string} */ id) => { L('tileStore.drop', id); config.layouts = config.layouts.filter((/** @type {any} */ l) => l.id !== id); },
        set: (/** @type {string} */ id, /** @type {any} */ tree, /** @type {string} */ scope) => {
          L('tileStore.set', id, tree, scope);
          const at = config.layouts.findIndex((/** @type {any} */ l) => l.id === id);
          const layout = { id, scope, tree };
          if (at >= 0) config.layouts[at] = layout; else config.layouts.push(layout);
        },
      });
      let layoutIds = 0;
      w.newTileLayoutId = () => `L${++layoutIds}`;
      w.tileCurrentId = (/** @type {string} */ id) => config.tileRekeys[id] || id;
      w.removeFromSplit = (/** @type {string} */ id) => L('removeFromSplit', id);
      w.placeTileSplit = (/** @type {string} */ a, /** @type {string} */ b) => L('placeTileSplit', a, b);
      w.refreshTileView = () => L('refreshTileView');
      w.syncTileLayout = (/** @type {string} */ id) => L('syncTileLayout', id);
      w.refreshTileHeaderButtons = () => L('refreshTileHeaderButtons');
      w.overviewDock = () => config.dock;
      w.saveOverviewDock = (/** @type {any} */ tree) => { L('saveOverviewDock', tree); config.dock = tree; };
      w.isSessionOverviewOpen = () => config.overviewOpen;
      w.refreshSessionOverview = () => L('refreshSessionOverview');

      // R23: the modules import what the scripts guarded with typeof, so what "the page does not have it" did is a
      // stand-in that does the same: an empty store, no re-keys, no icon, no pin button; the layout state is
      // kept for the module (it holds the object it was given) and gone from the page after it ran.
      const absent = /** @type {Record<string, any>} */ ({
        tileStore: () => ({ all: () => [], drop() {}, set() {} }),
        tileCurrentId: (/** @type {string} */ id) => id,
        setupWindowPin: (/** @type {any} */ button) => button.remove(),
      });
      const goneAfterLoad = [];
      for (const name of opts.without || []) {
        if (name === 'tileState') goneAfterLoad.push(name);
        else if (name in absent) w[name] = absent[name];
        else delete w[name];
      }
      const original = {
        launchNewSession: w.launchNewSession, openRawTerminalSession: w.openRawTerminalSession,
        showSession: w.showSession, navigateSession: w.navigateSession,
      };
      page.__original = original;
      page.__tools = { makeEntry, know, L };
      if (convertedScript) w.eval(convertedScript);
      for (const name of goneAfterLoad) delete w[name];
    },
  });
  const w = env.window;
  const doc = env.document;
  const { makeEntry, know } = env.__tools;
  const original = env.__original;
  if (!opts.keepLoad) {
    env.fake.take();
    log.splice(0);
    env.console.splice(0);
  }

  /** A terminal whose options cannot be read says so. */
  const stdin = (/** @type {any} */ e) => { try { return e.terminal.options.disableStdin; } catch { return 'throws'; } };

  /** What the page's own state says, beside the HTML. */
  const entries = () => Object.fromEntries([...w.openSessions].map(([id, e]) => [id, {
    shadow: !!e.shadow,
    closed: !!e.closed,
    replaying: !!e.replaying,
    reattaching: !!e.reattaching,
    unfitted: e.unfitted === undefined ? 'unset' : e.unfitted,
    disableStdin: stdin(e),
    holdTimer: !!e.replayTimer,
    resizeListeners: e.terminal.resizeListeners(),
    classes: [...e.element.classList].filter((/** @type {string} */ c) => c !== 'terminal-container').sort(),
    placeholder: !!e.popOutPlaceholder,
    focusGuard: !!e.popOutFocusGuard,
    pendingWrites: e.terminal.pending.length,
  }]));

  /** The module's own variables, read as the page's globals (they are bare names others and the tests read). */
  const state = () => JSON.parse(JSON.stringify(w.eval(`({
    sessionWindow: typeof SESSION_WINDOW === 'undefined' ? 'undefined' : SESSION_WINDOW,
    replayExpected: typeof replayExpected === 'undefined' ? null : [...replayExpected],
    quiet: typeof sessionWindowQuiet === 'undefined' ? null : [...sessionWindowQuiet],
    relays: typeof sessionWindowRelays === 'undefined' ? null : sessionWindowRelays.map(r => r.id),
  })`)));

  const dumped = (/** @type {Record<string, string>} */ stored) => Object.fromEntries(Object.entries(stored).map(([k, v]) => {
    try { return [k, /^[[{]/.test(v) ? JSON.parse(v) : v]; } catch { return [k, v]; }
  }));

  /** @type {Map<string, string>} the html of the step before, per selector */
  const lastHtml = new Map();
  const htmlOf = (/** @type {string} */ selector) => {
    const node = doc.querySelector(selector);
    return node ? golden.normalizeHtml(node, { skip: '' }) : '';
  };
  /** What the focus is on, by class or id. */
  const focused = () => {
    const a = doc.activeElement;
    if (!a || a === doc.body) return 'body';
    return `${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''}${a.className ? '.' + String(a.className).split(/\s+/).filter(Boolean).join('.') : ''}`;
  };

  /** @type {Map<string, string>} what the page's state said at the step before, per part */
  const lastState = new Map();
  /** A part of the page's state, or '= the step before' when it did not change (the goldens stay readable). */
  const part = (/** @type {string} */ key, /** @type {any} */ value) => {
    const text = JSON.stringify(value);
    const same = lastState.get(key) === text;
    lastState.set(key, text);
    return same ? '= the step before' : value;
  };

  const snap = (/** @type {string} */ selector = '#terminal-area') => {
    const html = htmlOf(selector);
    const same = lastHtml.get(selector) === html;
    lastHtml.set(selector, html);
    return {
      html: same ? '= the html of the step before' : html,
      calls: env.fake.take(),
      log: log.splice(0),
      warnings: env.console.splice(0).map((/** @type {any} */ c) => `${c.level}: ${c.args.join(' ')}`),
      errors: env.errors.splice(0).map((/** @type {any} */ e) => String((e && e.message) || e)),
      body: doc.body.className,
      title: doc.title,
      tileScope: w.tileState ? w.tileState.scope : 'no tileState',
      activeSessionId: w.activeSessionId,
      focus: focused(),
      entries: part('entries', entries()),
      state: part('state', state()),
      storage: part('storage', { local: dumped(env.localStorage.dump()), session: dumped(env.sessionStorage.dump()) }),
      layouts: part('layouts', JSON.parse(JSON.stringify(config.layouts))),
      pendingTimers: env.clock.pending(),
    };
  };

  /** Calls a page function and lets the promises settle; returns what it returned. */
  const call = async (/** @type {(w: any) => any} */ fn) => {
    const out = fn(w);
    await env.settle();
    return out;
  };

  /**
   * Starts a page function that may stay pending (a relayed start waits for main): lets the promises settle and
   * returns a box that says how it ended, for `outcome`.
   */
  const start = async (/** @type {(w: any) => any} */ fn) => {
    /** @type {{ done: boolean, value: any, error: string | undefined }} */
    const box = { done: false, value: undefined, error: undefined };
    Promise.resolve(fn(w)).then(v => { box.done = true; box.value = v; }, e => { box.done = true; box.error = String(e); });
    await env.settle();
    return box;
  };
  /** How a started call stands now. @param {any} box */
  const outcome = box => {
    if (!box.done) return 'pending';
    if (box.error !== undefined) return { rejected: box.error };
    return { resolved: box.value === undefined ? 'undefined' : JSON.parse(JSON.stringify(box.value)) };
  };

  /** Shows or hides the document, and tells the page. */
  const setHidden = async (/** @type {boolean} */ hidden) => {
    config.hidden = hidden;
    doc.dispatchEvent(new w.Event('visibilitychange'));
    await env.settle();
  };

  /** How many listeners each window.api subscription has. */
  const listeners = () => Object.fromEntries(SUBSCRIPTIONS.map(m => [m, env.fake.listeners(m).length]));

  /** Which of the page's functions are still the stand-ins (or the originals the scripts replaced). */
  const untouched = () => Object.fromEntries(Object.entries(original).map(([name, fn]) => [name, w[name] === fn]));

  return { env, w, doc, log, snap, call, start, outcome, config, makeEntry, know, setHidden, listeners, untouched, original, sources, entries, state, legacy: sources['session-window.js'] === 'legacy' };
}

module.exports = { loadSessionWindowPage, SUBSCRIPTIONS, legacyExists };
