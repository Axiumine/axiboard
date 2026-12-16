// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The main page (index.html) in jsdom with its whole classic-script chain and the
// islands bundle, for the goldens of app.js (R22a): app state, IPC listeners, tab
// switching, search, polling, the status bar and the boot, in every window mode of
// the page. Driven through the page's globals, its DOM and the fake window.api's
// listeners only, so the same scenarios run before and after app.js becomes
// TypeScript/React (scenarios.js, test/app-shell-golden.test.js).
//
// VARIANTS
//   'legacy'     index.html as it is, app.js included (the default).
//   'converted'  index.html without the app.js tag: the islands bundle provides what app.js
//                gave the page (state, listeners, boot). Not available until the conversion
//                exists: it throws while legacy/app.js is still a file (pass force: true to
//                run the page without app.js anyway).
//
// WHAT IS LOADED
//   Every tag of index.html in order, as the window runs them: islands-index.js (built in
//   memory, React included), the vendor scripts the harness cannot run in jsdom replaced by
//   the fakes below (xterm and its addons, morphdom and dompurify are real), the classic
//   scripts, app.js, files-drop.js, sidebar-tips.js, donate.js, sidebar-undock.js. The
//   scripts that are TypeScript in src/common (squad-presets, schedule-time, project-icon,
//   new-project-model) are the page copies the build writes (types stripped), inlined at
//   their place. codemirror-bundle.js and jsonc-parser-bundle.js are not built here: no
//   scenario opens an editor.
//
// WINDOW MODES (the URL the main process loads index.html with)
//   main      index.html
//   project   index.html?projectWindow=<id>&tab=<tab>             (main/app/project-windows.ts)
//   note      index.html?projectWindow=<id>&tab=note              (the project note's window)
//   compare   index.html?projectWindow=<id>&tab=git&compare=<json>  (main/app/git-windows.ts)
//   gitfile   index.html?projectWindow=<id>&tab=git&file=<json>      (main/app/git-windows.ts)
//   session   index.html?sessionWindow=<id>&projectPath=..&kind=..&runtime=..  (main/session-windows.ts)
//
// DETERMINISM
//   Time is the harness's fake clock (2026-01-01T00:00:00Z, moved only by tick()), timers and
//   animation frames included; Math.random is seeded; crypto.randomUUID counts; React's
//   scheduler runs on Node's setImmediate (not the fake clock). window.api is the recording
//   fake with fixture answers made from `cfg` (what a scenario changes between steps).
const fs = require('node:fs');
const path = require('node:path');

process.env.TZ = 'UTC';

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const { legacyOrClassic, withVendorTags } = require('../../classic/pages');
const { pageFile } = require('../paths');
const COMMON_DIR = path.join(DESKTOP, 'src/common');

/** The time the page starts at (harness default): sessions are dated from it. */
const NOW = Date.UTC(2026, 0, 1);
const iso = (/** @type {number} */ minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();

// ---- Fixtures: what the main process answers ----

/**
 * A session row as getProjects gives it.
 * @param {string} id
 * @param {Record<string, any>} [o]
 * @param {number} [agoMin]  minutes before the page's start
 */
function session(id, o = {}, agoMin = 5) {
  return {
    sessionId: id,
    summary: `Summary of ${id}`,
    firstPrompt: `First prompt of ${id}`,
    name: null,
    aiTitle: null,
    slug: null,
    projectPath: '/work/alpha',
    runtime: 'claude',
    starred: 0,
    archived: 0,
    messageCount: 4,
    modified: iso(agoMin),
    created: iso(agoMin + 30),
    ...o,
  };
}

/** A folder of sessions as getProjects gives it. */
const folder = (/** @type {string} */ projectPath, /** @type {any[]} */ sessions) => ({
  folder: projectPath.replace(/\//g, '-'),
  projectPath,
  sessions: sessions.map(s => ({ projectPath, ...s })),
});

/** A project of the project tree (getProjectTree). */
function project(/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ root, /** @type {Record<string, any>} */ o = {}) {
  return { id, name, slug: id, root, status: 'active', folders: [], sessions: [], tracks: [], ...o };
}

/** The projects of the "many" fixture: archived, starred, running, scheduled-looking rows in three folders. */
function manyFolders() {
  return [
    folder('/work/alpha', [
      session('a1', { name: 'Fix the login bug', starred: 1 }, 2),
      session('a2', { summary: 'Add search to the list' }, 15),
      session('a3', { aiTitle: 'Refactor the parser', slug: 'refactor-parser' }, 60),
      session('a4', { aiTitle: 'Refactor the parser, round two', slug: 'refactor-parser' }, 90),
      session('a5', { summary: 'Old idea', archived: 1 }, 60 * 24 * 10),
      session('a6', { summary: 'Written a month ago' }, 60 * 24 * 30),
    ]),
    folder('/work/beta', [
      session('b1', { summary: 'Codex session', runtime: 'codex' }, 7),
      session('b2', { summary: 'Starred and old', starred: 1 }, 60 * 24 * 5),
      session('b3', { summary: 'Archived in beta', archived: 1 }, 600),
    ]),
    folder('/work/gamma', [
      session('g1', { summary: 'Only session of gamma' }, 120),
    ]),
  ];
}

/** window.api answers made from the scenario's `cfg`; every answer is a fresh copy, as through IPC. */
function makeResults(/** @type {any} */ cfg, /** @type {() => any} */ winOf) {
  const copy = (/** @type {any} */ v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const withoutArchived = (/** @type {any[]} */ folders) => folders
    .map(f => ({ ...f, sessions: f.sessions.filter((/** @type {any} */ s) => !s.archived) }))
    .filter(f => f.sessions.length);
  const treeWithoutArchived = (/** @type {any} */ tree) => ({
    ...tree,
    projects: (tree.projects || []).map((/** @type {any} */ p) => ({
      ...p,
      sessions: (p.sessions || []).filter((/** @type {any} */ s) => !s.archived),
      tracks: (p.tracks || []).map((/** @type {any} */ t) => ({ ...t, sessions: (t.sessions || []).filter((/** @type {any} */ s) => !s.archived) })),
    })),
  });
  return /** @type {Record<string, any>} */ ({
    getProjects: (/** @type {boolean} */ withArchived) => Promise.resolve(copy(withArchived ? cfg.folders : withoutArchived(cfg.folders))),
    getProjectTree: (/** @type {boolean} */ withArchived) => Promise.resolve(copy(withArchived ? cfg.tree : treeWithoutArchived(cfg.tree))),
    getActiveSessions: () => Promise.resolve([...cfg.active]),
    getActiveTerminals: () => Promise.resolve(copy(cfg.terminals)),
    getSetting: (/** @type {string} */ key) => Promise.resolve(copy(key in cfg.settings ? cfg.settings[key] : null)),
    setSetting: () => Promise.resolve(true),
    getEffectiveSettings: () => Promise.resolve(copy(cfg.effective)),
    getAppVersion: () => Promise.resolve('1.11.0'),
    getShellProfiles: () => Promise.resolve([]),
    getSessionStates: () => Promise.resolve(copy(cfg.states)), getNotifications: () => Promise.resolve({ items: [], counts: { unread: 0, read: 0, archived: 0 }, more: false }),
    getProcessUsage: () => (cfg.processUsage instanceof Error ? Promise.reject(cfg.processUsage) : Promise.resolve(copy(cfg.processUsage))),
    getUsage: () => (cfg.usage instanceof Error ? Promise.reject(cfg.usage) : Promise.resolve(copy(cfg.usage))),
    getCodexUsage: () => (cfg.codexUsage instanceof Error ? Promise.reject(cfg.codexUsage) : Promise.resolve(copy(cfg.codexUsage))),
    listSchedules: () => Promise.resolve([]),
    getHarnesses: () => Promise.resolve([]),
    getPromptImproverSettings: () => Promise.resolve({}),
    getCommandCatalogClis: () => Promise.resolve(copy(cfg.catalogClis || [])),
    remoteAccessStatus: () => Promise.resolve({ enabled: false, running: false, port: 8787, error: null, clients: [], paired: 0, tunnels: {} }),
    search: (/** @type {string} */ kind, /** @type {string} */ query, /** @type {boolean} */ titlesOnly) => {
      if (cfg.searchError) return Promise.reject(new (winOf().Error)(cfg.searchError));
      return Promise.resolve(copy(cfg.search(kind, query, titlesOnly)));
    },
    openTerminal: (/** @type {string} */ id) => Promise.resolve(copy(cfg.openTerminal(id))),
    stopSession: (/** @type {string} */ id) => Promise.resolve(copy(cfg.stopSession(id))),
    archiveSession: () => Promise.resolve({}),
    listTasksForProjects: () => Promise.resolve({}),
    readSessionTail: () => Promise.resolve(copy(cfg.tail)),
    getGitGraphCompareDetail: () => Promise.resolve({ ok: true, files: [] }),
    getSessionMessages: () => Promise.resolve([]),
    getPathForFile: (/** @type {{ name: string }} */ file) => `/drop/${file.name}`,
  });
}

/** What a scenario changes between steps (the fixture the fake api answers from). */
function defaultConfig(/** @type {Record<string, any>} */ opts) {
  /** @type {any} */
  const cfg = {
    folders: opts.folders ?? [],
    tree: opts.tree ?? { projects: [] },
    active: opts.active ?? [],
    terminals: opts.terminals ?? [],
    settings: { global: {}, ...(opts.settings || {}) },
    effective: {},
    tail: opts.tail ?? { entries: [], before: 0, earlier: 0 },
    states: opts.states ?? [],
    processUsage: opts.processUsage ?? null,
    usage: opts.usage ?? {},
    codexUsage: opts.codexUsage ?? {},
    /** @type {string | null} */ searchError: null,
    /** What api.search answers: ids of the sessions whose summary or name has the query. */
    search: (/** @type {string} */ kind, /** @type {string} */ query) => {
      const q = query.toLowerCase();
      if (kind !== 'session') return [];
      const all = [];
      for (const f of cfg.folders) for (const s of f.sessions) {
        if (`${s.summary} ${s.name || ''} ${s.firstPrompt}`.toLowerCase().includes(q)) all.push({ id: s.sessionId });
      }
      return all;
    },
    openTerminal: () => ({ ok: true, mcpActive: false }),
    stopSession: () => ({ ok: true }),
    ...(opts.cfg || {}),
  };
  return cfg;
}

// ---- The window modes ----

function urlFor(/** @type {string} */ mode, /** @type {Record<string, any>} */ opts) {
  const base = 'http://localhost/index.html';
  const q = (/** @type {Record<string, string>} */ o) => '?' + Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const projectId = opts.projectId || 'p1';
  switch (mode) {
    case 'main': return base;
    case 'project': return base + q({ projectWindow: projectId, tab: opts.tab || 'overview' });
    case 'note': return base + q({ projectWindow: projectId, tab: 'note' });
    case 'compare': return base + q({ projectWindow: projectId, tab: 'git', compare: JSON.stringify({ repo: '/work/alpha', hashes: ['abc1234', 'def5678'], labels: ['main', 'feature'], subjects: ['First commit', 'Second commit'] }) });
    case 'gitfile': return base + q({ projectWindow: projectId, tab: 'git', file: JSON.stringify({ repo: '/work/alpha', kind: 'diff', path: 'src/index.js', oldPath: null, status: 'modified', fromRev: 'abc1234', toRev: 'def5678', label: 'feature', subject: 'Second commit' }) });
    case 'session': return base + q({ sessionWindow: opts.sessionId || 'S1', projectPath: opts.sessionPath || '/work/alpha', kind: 'cli', runtime: 'claude' });
    default: throw new Error(`app-page: unknown window mode ${mode}`);
  }
}

// ---- The page's html ----

/** index.html with the page copies of src/common/*.ts inlined where their tags are, and app.js left out for 'converted'. */
function pageHtml(/** @type {string} */ variant) {
  const esbuild = require(path.join(DESKTOP, 'node_modules', 'esbuild'));
  // R24: the page's module entry as its classic islands tag, and its vendor tags (denied, faked or run) where they were.
  let html = withVendorTags(fs.readFileSync(pageFile('index'), 'utf8'), 'index');
  html = html.replace(/<script src="([\w.-]+)\.js"><\/script>/g, (tag, name) => {
    if (fs.existsSync(legacyOrClassic(LEGACY_DIR, `${name}.js`))) return tag;
    const source = path.join(COMMON_DIR, `${name}.ts`);
    if (!fs.existsSync(source)) return tag;
    return `<script>${esbuild.transformSync(fs.readFileSync(source, 'utf8'), { loader: 'ts' }).code}</script>`;
  });
  if (variant === 'converted') html = html.replace(/<script src="app\.js"><\/script>\s*/, '');
  return html;
}

// ---- xterm and its addons: fakes that keep a log ----

/** @param {(line: string) => void} note */
function xtermFakes(note) {
  let count = 0;
  const terminals = /** @type {any[]} */ ([]);
  const noop = () => undefined;
  const disposable = () => ({ dispose: noop });
  class Addon {
    constructor(/** @type {string} */ name) { this.__name = name; }
    activate() {}
    dispose() {}
  }
  class FitAddon extends Addon {
    constructor() { super('FitAddon'); }
    proposeDimensions() { return { cols: 100, rows: 30 }; }
    fit() {}
  }
  class SearchAddon extends Addon {
    constructor() { super('SearchAddon'); }
    findNext() { return true; }
    findPrevious() { return true; }
    clearDecorations() {}
  }
  class WebglAddon extends Addon {
    constructor() { super('WebglAddon'); }
    onContextLoss() { return disposable(); }
  }
  class Terminal {
    constructor(/** @type {any} */ options) {
      this.__id = `term#${++count}`;
      this.options = { ...options };
      this.cols = 80;
      this.rows = (options && options.rows) || 24;
      this.buffer = { active: { viewportY: 0, baseY: 0, length: 0, getLine: () => undefined } };
      this.unicode = { activeVersion: '6' };
      this.parser = { registerOscHandler: () => disposable() };
      this.handlers = /** @type {Record<string, Function[]>} */ ({ data: [], resize: [], title: [], scroll: [] });
      terminals.push(this);
      note(`${this.__id} created`);
      // Anything the fake does not know is a no-op, so a script that calls more of xterm than it needs here still runs.
      return new Proxy(this, { get: (target, prop, receiver) => (prop in target || typeof prop !== 'string' || prop === 'then' ? Reflect.get(target, prop, receiver) : noop) });
    }
    loadAddon(/** @type {any} */ addon) { addon.activate(this); }
    open(/** @type {Element} */ container) {
      const el = container.ownerDocument.createElement('div');
      el.className = 'xterm';
      el.innerHTML = '<div class="xterm-screen"></div><textarea class="xterm-helper-textarea"></textarea>';
      container.appendChild(el);
      // xterm's own types make these two read-only: the fake sets them on itself, as a plain assignment would.
      Object.assign(this, { element: el, textarea: el.querySelector('textarea') });
    }
    attachCustomKeyEventHandler(/** @type {Function} */ fn) { this.keyHandler = fn; }
    onData(/** @type {Function} */ fn) { this.handlers.data.push(fn); return disposable(); }
    onResize(/** @type {Function} */ fn) { this.handlers.resize.push(fn); return disposable(); }
    onTitleChange(/** @type {Function} */ fn) { this.handlers.title.push(fn); return disposable(); }
    onScroll(/** @type {Function} */ fn) { this.handlers.scroll.push(fn); return disposable(); }
    registerLinkProvider() { return disposable(); }
    write(/** @type {string} */ data, /** @type {Function} */ done) { note(`${this.__id} write ${JSON.stringify(data)}`); if (done) done(); }
    resize(/** @type {number} */ cols, /** @type {number} */ rows) { this.cols = cols; this.rows = rows; this.handlers.resize.forEach(fn => fn({ cols, rows })); }
    focus() { note(`${this.__id} focus`); }
    hasSelection() { return false; }
    getSelection() { return ''; }
    dispose() { note(`${this.__id} disposed`); }
  }
  return {
    terminals,
    globals: {
      Terminal,
      FitAddon: { FitAddon },
      WebLinksAddon: { WebLinksAddon: class extends Addon { constructor() { super('WebLinksAddon'); } } },
      SearchAddon: { SearchAddon },
      UnicodeGraphemesAddon: { UnicodeGraphemesAddon: class extends Addon { constructor() { super('UnicodeGraphemesAddon'); } } },
      WebglAddon: { WebglAddon },
    },
  };
}

// ---- The page ----

/**
 * @typedef {object} AppPageOptions
 * @property {'legacy' | 'converted'} [variant]  default 'legacy'
 * @property {boolean} [force]  run the 'converted' variant even while legacy/app.js exists
 * @property {'main' | 'project' | 'session' | 'note' | 'compare' | 'gitfile'} [mode]  the window (default 'main')
 * @property {string} [projectId]  the project of a project window (default 'p1')
 * @property {string} [tab]  the tab a project window opens on (default 'overview')
 * @property {string} [sessionId]  the session of a session window (default 'S1')
 * @property {any[]} [folders]  what getProjects answers (folder(...) rows)
 * @property {any} [tree]  what getProjectTree answers ({ projects: [project(...)] })
 * @property {string[]} [active]  the sessions with a running PTY (getActiveSessions)
 * @property {any[]} [terminals]  getActiveTerminals
 * @property {Record<string, any>} [settings]  getSetting answers by key (global, searchTitlesOnly...)
 * @property {any[]} [states]  getSessionStates
 * @property {any} [processUsage]  getProcessUsage
 * @property {any} [usage]  getUsage
 * @property {any} [codexUsage]  getCodexUsage
 * @property {Record<string, string>} [localStorage]
 * @property {Record<string, string>} [sessionStorage]
 * @property {boolean} [confirm]  what confirm() answers (default true)
 * @property {boolean} [hidden]  document.hidden at load
 * @property {Record<string, any>} [cfg]  more fixture answers (openTerminal, stopSession, search...)
 * @property {boolean} [keepLoad]  keep what the scripts called while loading in the first snapshot
 * @property {boolean} [settle]  let the boot finish (default true: loadProjects and the restore flow)
 * @property {boolean} [sidebarWindow]  window.open('about:blank', ...) (what the sidebar bridge takes at creation) returns a second
 *   jsdom window, as the detached sidebar's window (r22b keyboard golden); page.detach() then clicks #sidebar-detach-btn. Off: window.open is jsdom's.
 */

/**
 * Boots index.html as the main process opens it.
 * @param {any} golden  testing/golden
 * @param {AppPageOptions} [opts]
 */
async function loadAppPage(golden, opts = {}) {
  const variant = opts.variant || 'legacy';
  if (variant === 'converted' && !opts.force && fs.existsSync(legacyOrClassic(LEGACY_DIR, 'app.js'))) {
    // TODO(R22a phase B): the converted page. Until legacy/app.js is gone there is nothing for the islands bundle to take over.
    throw new Error("app-page: variant 'converted' needs the TypeScript app shell in islands-index.js and legacy/app.js removed (R22a phase B)");
  }
  const mode = opts.mode || 'main';
  const cfg = defaultConfig(opts);
  /** @type {string[]} */
  const termLog = [];
  const xterm = xtermFakes(line => termLog.push(line));
  let winRef = /** @type {any} */ (null);
  /** @type {() => void} */
  let origClose = () => {};
  /** @type {string[]} window.close() calls of the page */
  const windowCloses = [];
  const results = makeResults(cfg, () => winRef);
  /** @type {any[]} the second windows window.open handed out (opts.sidebarWindow) */
  const children = [];
  /**
   * jsdom's selector engine throws an internal TypeError (reading 'nodeType' of null, in its tree walker) for some
   * compound selectors run in a document or element whose subtree had nodes moved to another window: a Chromium
   * answers "no match". The page's lookups (the bridge's getElementById / querySelector fall back to the other
   * window) rely on that answer, so with a second window the engine's TypeError reads as "no match".
   * @param {any} win
   */
  const noMatchOnEngineError = win => {
    for (const proto of [win.Document.prototype, win.Element.prototype]) {
      for (const name of ['querySelector', 'querySelectorAll']) {
        const native = proto[name];
        Object.defineProperty(proto, name, {
          configurable: true, writable: true,
          value(/** @type {string} */ selector) {
            try { return native.call(this, selector); } catch (e) {
              if (!e || /** @type {any} */ (e).name !== 'TypeError') throw e;
              return name === 'querySelector' ? null : win.document.createDocumentFragment().querySelectorAll('*');
            }
          },
        });
      }
    }
  };
  /** The sidebar's window: its own JSDOM, an about:blank page; a stylesheet <link> copied into it loads at once (jsdom never fetches). */
  const makeChild = () => {
    const { JSDOM } = /** @type {any} */ (require('jsdom'));
    const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'about:blank', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window;
    noMatchOnEngineError(win);
    Object.defineProperty(win, 'closed', { value: false, writable: true, configurable: true });
    Object.defineProperty(win, 'innerWidth', { value: 360, writable: true, configurable: true });
    const styles = new win.MutationObserver((/** @type {any[]} */ changes) => {
      for (const change of changes) for (const node of change.addedNodes) {
        if (node.nodeType === 1 && node.localName === 'link') Promise.resolve().then(() => node.dispatchEvent(new win.Event('load')));
      }
    });
    styles.observe(win.document, { childList: true, subtree: true });
    return win;
  };

  const env = await golden.loadLegacy({
    page: 'index',
    html: pageHtml(variant),
    islands: true,
    url: urlFor(mode, opts),
    localStorage: opts.localStorage || {},
    sessionStorage: opts.sessionStorage || {},
    results,
    dialogs: { confirm: opts.confirm ?? true },
    onScriptError: 'collect',
    globals: {
      ...xterm.globals,
      // react-dom/server (a part of the islands bundle) wants one at load; only streams use it.
      MessageChannel: class { constructor() { this.port1 = {}; this.port2 = { postMessage() {} }; } },
    },
    beforeScripts: (/** @type {any} */ page) => {
      const w = page.window;
      winRef = w;
      const define = (/** @type {any} */ target, /** @type {string} */ name, /** @type {any} */ value) => Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });
      // React's scheduler takes setImmediate when the page has one: Node's keeps its tasks out of the fake clock.
      define(w, 'setImmediate', (/** @type {any} */ fn, /** @type {any[]} */ ...args) => setImmediate(fn, ...args));
      let uuids = 0;
      try {
        define(w.crypto, 'randomUUID', () => `00000000-0000-4000-8000-${String(++uuids).padStart(12, '0')}`);
      } catch {
        define(w, 'crypto', { randomUUID: () => `00000000-0000-4000-8000-${String(++uuids).padStart(12, '0')}`, getRandomValues: (/** @type {any} */ a) => a });
      }
      // The sidebar bridge takes window.open at creation (nativeOpen): with sidebarWindow it opens a second jsdom window.
      if (opts.sidebarWindow) {
        noMatchOnEngineError(w);
        define(w, 'open', () => { const child = makeChild(); children.push(child); return child; });
      }
      // A session window closes itself when its session is gone; jsdom's close would end the page.
      origClose = w.close.bind(w);
      define(w, 'close', () => { windowCloses.push('window.close'); });
      // jsdom has no layout: every box is empty unless an element says otherwise.
      const zero = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 };
      w.HTMLElement.prototype.getBoundingClientRect = function () { return { ...zero }; };
      Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => cfg.hidden === true });
      if (opts.hidden) cfg.hidden = true;
      // The platform the preload reports.
      const api = page.fake.api;
      page.fake.api = new Proxy(api, { get: (t, p, r) => (p === 'platform' ? 'darwin' : Reflect.get(t, p, r)) });
      define(w, 'api', page.fake.api);
      page.window.__cfg = cfg;
    },
  });
  winRef = env.window;

  if (opts.settle !== false) {
    await env.settle(20);
  }

  const w = env.window;
  const doc = env.document;
  const consoleOf = () => env.console.splice(0).map((/** @type {any} */ c) => `${c.level}: ${c.args.join(' ')}`);
  const errorsOf = () => env.errors.splice(0).map((/** @type {any} */ e) => String((e && e.message) || e));
  /** What the page ran or could not run at load. */
  const loadReport = { skipped: env.skipped, missing: env.missing, errors: errorsOf() };
  if (!opts.keepLoad) {
    env.fake.take();
    termLog.splice(0);
    env.dialogs.splice(0);
    env.opened.splice(0);
    consoleOf();
  }

  // ---- Snapshots ----
  const lastHtml = new Map();
  const lastPart = new Map();
  /** A part of the page's state, or '= the step before' when it did not change (the goldens stay readable). */
  const part = (/** @type {string} */ key, /** @type {any} */ value) => {
    const text = JSON.stringify(value);
    const same = lastPart.get(key) === text;
    lastPart.set(key, text);
    return same ? '= the step before' : value;
  };
  const dumped = (/** @type {Record<string, string>} */ stored) => Object.fromEntries(Object.entries(stored).map(([k, v]) => {
    try { return [k, /^[[{]/.test(v) ? JSON.parse(v) : v]; } catch { return [k, v]; }
  }));
  /** The key a region's html goes under: '#sidebar-content' becomes sidebarContentHtml. */
  const keyOf = (/** @type {string} */ selector) => `${selector.replace(/^[#.]/, '').replace(/[^a-zA-Z0-9]+(.)?/g, (_m, c) => (c ? c.toUpperCase() : ''))}Html`;
  /**
   * An element of the page: in the main document, else in the detached sidebar's (what the page's lookups find;
   * the bridge's patched document did the same until R21b part 2). @param {string} selector
   */
  const findInPage = selector => {
    const other = children.length ? children[children.length - 1] : null;
    return doc.querySelector(selector) || (other && !other.closed ? other.document.querySelector(selector) : null);
  };
  /** The focused element of the window the user last pressed in (views/sidebar/page-lookups.ts activeElementInPage). */
  const activeElementInPage = () => {
    const bridge = /** @type {any} */ (w).sidebarBridge;
    const active = bridge && typeof bridge.activeWindow === 'function' ? bridge.activeWindow() : null;
    return (active ? active.document : doc).activeElement;
  };
  const htmlOf = (/** @type {string} */ selector, /** @type {any} */ options) => {
    const node = selector === 'body' ? doc.body : findInPage(selector);
    return node ? golden.normalizeHtml(node, { skip: 'script, svg', ...options }) : '(no such element)';
  };

  /** The page's own state, read by the bare names the other scripts use. */
  const state = () => JSON.parse(JSON.stringify(w.eval(`({
    window: typeof PROJECT_WINDOW !== 'undefined' && PROJECT_WINDOW ? 'project ' + PROJECT_WINDOW.projectId : typeof SESSION_WINDOW !== 'undefined' && SESSION_WINDOW ? 'session ' + SESSION_WINDOW.sessionId : 'main',
    activeSessionId: typeof activeSessionId === 'undefined' ? 'undefined' : activeSessionId,
    activeTab: typeof activeTab === 'undefined' ? 'undefined' : activeTab,
    showArchived: typeof showArchived === 'undefined' ? 'undefined' : showArchived,
    gridViewActive: typeof gridViewActive === 'undefined' ? 'undefined' : gridViewActive,
    searchMatchIds: typeof searchMatchIds === 'undefined' ? 'undefined' : searchMatchIds && [...searchMatchIds].sort(),
    searchMatchProjectPaths: typeof searchMatchProjectPaths === 'undefined' ? 'undefined' : searchMatchProjectPaths && [...searchMatchProjectPaths].sort(),
    searchExcluded: typeof searchExcluded === 'undefined' ? 'undefined' : { query: searchExcluded.query, sessions: [...searchExcluded.sessions].sort(), projects: [...searchExcluded.projects].sort() },
    activePtyIds: typeof activePtyIds === 'undefined' ? 'undefined' : [...activePtyIds].sort(),
    openSessions: typeof openSessions === 'undefined' ? 'undefined' : [...openSessions].map(([id, e]) => id + (e.closed ? ' (closed)' : '')).sort(),
    pendingSessions: typeof pendingSessions === 'undefined' ? 'undefined' : [...pendingSessions].map(([id, p]) => id + (p.exited ? ' (exited)' : '') + (p.restored ? ' (restored)' : '')).sort(),
    sessionMap: typeof sessionMap === 'undefined' ? 'undefined' : [...sessionMap.keys()].sort(),
    attention: typeof attentionSessions === 'undefined' ? 'undefined' : [...attentionSessions].sort(),
    responseReady: typeof responseReadySessions === 'undefined' ? 'undefined' : [...responseReadySessions].sort(),
    busy: typeof sessionBusyState === 'undefined' ? 'undefined' : [...sessionBusyState].map(([id, b]) => id + '=' + b).sort(),
    subagents: typeof sessionSubagentState === 'undefined' ? 'undefined' : [...sessionSubagentState.keys()].sort(),
    eventTimes: typeof sessionEventTimes === 'undefined' ? 'undefined' : [...sessionEventTimes].map(([id, t]) => id + '=' + t).sort(),
    windowOnScreen: typeof windowOnScreen === 'undefined' ? 'undefined' : windowOnScreen,
    remoteViewing: typeof remoteViewing === 'undefined' ? 'undefined' : [...remoteViewing].sort(),
    sessionListPrefs: typeof sessionListPrefs === 'undefined' ? 'undefined' : sessionListPrefs,
    visibleSessionCount: typeof visibleSessionCount === 'undefined' ? 'undefined' : visibleSessionCount,
    sessionMaxAgeDays: typeof sessionMaxAgeDays === 'undefined' ? 'undefined' : sessionMaxAgeDays,
    cachedProjects: typeof cachedProjects === 'undefined' ? 'undefined' : cachedProjects.map(p => p.projectPath + ':' + p.sessions.length),
    cachedAllProjects: typeof cachedAllProjects === 'undefined' ? 'undefined' : cachedAllProjects.map(p => p.projectPath + ':' + p.sessions.length),
    cachedProjectTree: typeof cachedProjectTree === 'undefined' ? 'undefined' : (cachedProjectTree.projects || []).map(p => p.id),
    sortedOrder: typeof sortedOrder === 'undefined' ? 'undefined' : sortedOrder,
    projectsChangedWhileAway: typeof projectsChangedWhileAway === 'undefined' ? 'undefined' : projectsChangedWhileAway,
    activeTaskView: typeof activeTaskView === 'undefined' ? 'undefined' : !!activeTaskView,
  })`)));

  const take = (/** @type {any[]} */ list) => list.splice(0);

  /**
   * One step of a scenario: the html of the regions, what window.api was called with since the
   * last step, the terminal log, dialogs, window.open calls, console output and errors, storage,
   * the page's state and the number of pending timers.
   * @param {string[]} [regions]  selectors ('body' for the whole page, scripts left out)
   * @param {{ state?: boolean, storage?: boolean, htmlOptions?: any }} [options]
   */
  const snap = (regions = [], options = {}) => {
    /** @type {Record<string, any>} */
    const html = {};
    for (const selector of regions) {
      const text = htmlOf(selector, options.htmlOptions);
      const same = lastHtml.get(selector) === text;
      lastHtml.set(selector, text);
      html[keyOf(selector)] = same ? '= the html of the step before' : text;
    }
    return {
      ...html,
      calls: env.fake.take(),
      terminal: take(termLog),
      windowCloses: take(windowCloses),
      dialogs: take(env.dialogs),
      opened: take(env.opened),
      console: consoleOf(),
      errors: errorsOf(),
      ...(options.state === false ? {} : { state: part('state', state()) }),
      ...(options.storage === false ? {} : { storage: part('storage', { local: dumped(env.localStorage.dump()), session: dumped(env.sessionStorage.dump()) }) }),
      title: doc.title,
      bodyClass: doc.body.className,
      pendingTimers: env.clock.pending(),
    };
  };

  /** Runs a page function (settling its promises). @param {(w: any) => any} fn */
  const call = async fn => { const out = fn(w); await env.settle(); return out; };
  /** Sets document.hidden and tells the page. @param {boolean} hidden */
  const setHidden = async hidden => {
    cfg.hidden = hidden;
    doc.dispatchEvent(new w.Event('visibilitychange'));
    await env.settle();
  };
  /** The listeners the page registered on window.api, by name: how many each has. @param {string[]} names */
  const listeners = names => Object.fromEntries(names.map(n => [n, env.fake.listeners(n).length]));
  /** A key press on the document or a target (modifiers as KeyboardEvent init). */
  const key = (/** @type {string} */ k, /** @type {any} */ init = {}, /** @type {string | Element} */ target = doc.body) => {
    const el = typeof target === 'string' ? findInPage(target) : target;
    el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
    return env.settle();
  };
  /** Moves the fake clock and lets the promises settle (several short steps, so a timer chain of promises runs). */
  const tick = async (/** @type {number} */ ms) => {
    let left = ms;
    while (left > 0) {
      const step = Math.min(left, 1000);
      env.clock.tick(step);
      left -= step;
      await env.settle(3);
    }
    await env.settle();
  };

  /** The sidebar's window (opts.sidebarWindow), once detached; null before. */
  const child = () => children[children.length - 1] || null;
  /**
   * A key press in the main window or in the sidebar's window (created in the window it is dispatched in).
   * Returns what the page did to it: whether the event was cancelled.
   * @param {'main' | 'child'} where
   * @param {string} k
   * @param {any} [init]
   * @param {string | Element | null} [target]  a selector looked up in that window, or an element; default its body
   */
  const press = async (where, k, init = {}, target = null) => {
    const win = where === 'child' ? child() : w;
    if (!win) throw new Error('app-page: no sidebar window (opts.sidebarWindow, then page.detach())');
    // A selector in the main window is the page's lookup (main, else the sidebar's window), as the goldens were written.
    const el = typeof target === 'string' ? (where === 'main' ? findInPage(target) : win.document.querySelector(target)) : target || win.document.body;
    if (!el) throw new Error(`app-page: nothing matches ${target} in the ${where} window`);
    const event = new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    if (init._handled) /** @type {any} */ (event)._handled = true;
    el.dispatchEvent(event);
    await env.settle();
    return event.defaultPrevented;
  };
  /** Detaches the sidebar by the strip's button: the real undock moves #sidebar into the second window. */
  const detach = async () => {
    await env.click(findInPage('#sidebar-detach-btn'));
    await env.settle(20);
    if (!child()) throw new Error('app-page: the sidebar did not detach (opts.sidebarWindow?)');
  };

  return {
    env, w, doc, cfg, snap, call, setHidden, listeners, key, tick, state, termLog, terminals: xterm.terminals, loadReport, variant, mode,
    child, press, detach, findInPage, activeElementInPage,
    /** Evaluates code in the page (lexical globals by bare name). */
    eval: (/** @type {string} */ code) => env.eval(code),
    /** A session object as the page's sessionMap holds it. */
    sessionOf: (/** @type {string} */ id) => env.eval(`sessionMap.get(${JSON.stringify(id)})`),
    /** Calls the listeners of an on* subscription of window.api (how many there were). */
    emit: (/** @type {string} */ method, /** @type {any[]} */ ...args) => env.emit(method, ...args),
    close: () => { for (const c of children) { try { c.close(); } catch { /* gone */ } } env.close(); origClose(); },
  };
}

module.exports = { loadAppPage, session, folder, project, manyFolders, iso, NOW, urlFor };
