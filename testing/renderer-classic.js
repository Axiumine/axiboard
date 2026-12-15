// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The renderer's TypeScript modules that replaced classic scripts of the
// pages (R17: tiles, grid, split, task runner), as a classic script again, for
// the tests that ran those scripts in a vm context or a jsdom window. It is
// testing/terminal-classic.js for any module under src/renderer: run in a
// context, it defines the module exports named in `names` as globals of that
// context, as the classic script's top-level declarations were, then calls the
// exports named in `install` (functions that publish the page globals on
// `window`, as islands-index.js does). The modules read the page's globals by
// their bare names when called, so the context's globals (and stubs) are the
// ones they find.
//
// `legacyScript('tile-layout-model.js')` is the script that stands for a
// deleted classic script: what a test ran with vm.runInContext(read(name)).
const path = require('node:path');
const { buildWithShims } = require('./module-shims');

const RENDERER = path.resolve(__dirname, '../src/renderer');

/**
 * The deleted classic scripts and what stands for each: the modules (paths
 * under src/renderer, without extension) and the exports it declared as
 * globals. `install` names the exports that publish the rest on `window` (run
 * only when the context has a window).
 * `globals` names exports called with the context's global object, in any
 * context (with or without a window): they define what a name list cannot, such
 * as a global made when first read.
 * @type {Record<string, { modules: string[], names: string[], install?: string[], globals?: string[] }>}
 */
const LEGACY = {
  // R22a: the app shell (app.js; src/renderer/app/shell). installAppShell publishes its state and functions on window
  // and runs what the script ran at its top level on the page's first DOMContentLoaded listener. First, as in
  // islands/index.tsx (right after the store bridge).
  'app.js': {
    modules: ['app/shell/install'],
    names: [],
    install: ['installAppShell'],
  },
  'tile-layout-model.js': {
    modules: ['views/tiles/tile-layout-model'],
    names: [
      'TILE_RATIO_LIMITS', 'TILE_CARDS', 'TILE_MAX_DEPTH', 'TILE_EPSILON', 'TILE_DROP_SIDES', 'TILE_LAYOUTS_KEY',
      'tileIsSplit', 'tileIsCards', 'tileClampRatio', 'tileCopy', 'tileHasSession', 'tileHasCards', 'tileSplitKind',
      'tileReplaceLeaf', 'splitTile', 'dockBesideCards', 'removeTile', 'placeTile', 'tileDropSide', 'tileDropRect',
      'replaceTileId', 'rekeyTileTree', 'graftTile', 'setTileRatio', 'tileRects', 'tileNeighbor', 'tileIds',
      'pruneTiles', 'parseTileTree', 'parseTileDock', 'createTileStore',
    ],
    install: ['installTileLayoutModel'],
  },
  'session-split.js': {
    modules: ['views/split/session-split'],
    names: [
      'SESSION_LAUNCH_SPECS_KEY', 'SESSION_LAUNCH_SPECS_MAX', 'LAUNCH_SPEC_ONE_OFF', 'isLaunchSpecObject',
      'launchSpecTarget', 'readLaunchSpecs', 'writeLaunchSpecs', 'cleanLaunchSpec', 'rememberLaunchSpec',
      'rekeyLaunchSpec', 'splitSpecFor', 'splitSourceSession', 'defaultSplitPlace', 'splitTargetFor',
      'normalizeSplitKind', 'splitSession', 'splitFormOverrides', 'splitSessionWithConfiguration',
      'splitKindItems', 'splitMenuItems',
    ],
    // splitSession and splitSessionWithConfiguration are accessors over the table the module's calls go through.
    globals: ['defineSessionSplitGlobals'],
    install: ['installSessionSplit'],
  },
  'tile-view.js': {
    modules: ['views/tiles/tile-tree', 'views/tiles/TilePane', 'views/tiles/tile-view'],
    names: [
      'TILE_GAP', 'TILE_DOTS_MS', 'TILE_EDGE', 'tileSvg', 'TILE_ICONS', 'tileState', 'tileStore', 'isTileId', 'tileCurrentId',
      'mountTileTree', 'tileHasLeaf', 'tileViewBlocked', 'tileViewOnScreen', 'tileSessionOf', 'tileSessionName', 'tileButton',
      'runTileAction', 'tileSplitKindItems', 'tilePaneMenuItems', 'tilePaneFor', 'createTilePane', 'disposeTilePane',
      'fillTilePane', 'claimTilePaneTerminal', 'paintTilePane', 'tilePaneStatus', 'tilePaneButtons', 'popOutTilePane', 'paintTilePaneState',
      'paintTilePanes', 'paintTilePaneHeader', 'resumeTilePane', 'releaseTilePane', 'unmountTileView', 'tileLayoutFor',
      'drawTileLayout', 'saveTileRatio', 'refreshTileView', 'syncTileLayout', 'focusTilePane', 'toggleTileZoom',
      'tileSiblingIds', 'tileFocusAfter', 'tileKeysInLayout', 'keepTileKeysAway', 'takeOutOfSplit', 'removeFromSplit',
      'newTileLayoutId', 'tileTargetRect', 'tileRectOf', 'placeTileSplit', 'placeTileDrop', 'tileDropTargetAt',
      'TILE_KEY_DIRECTIONS', 'isTileFocusKey', 'moveTileFocus', 'onTileKeydown', 'installTileHeaderButtons',
      'tileHeaderSession', 'refreshTileHeaderButtons', 'tileHeaderSessionAway', 'popOutFromHeader', 'rekeyTile',
      'onTileProcessExited',
    ],
    // The names the module calls through `own` are accessors over it, so a test's stub reaches those calls.
    globals: ['defineTileViewGlobals'],
    // tileStoreInstance (a `let`) is a page variable installTileView defines, bound to the module's.
    install: ['installTileView'],
  },
  'grid-view.js': {
    modules: ['views/grid/grid-view'],
    names: [
      'wrapInGridCard', 'unwrapGridCards', 'focusGridCard', 'showGridView', 'updateGridColumns', 'initGridObservers',
      'hideGridView', 'toggleGridView', 'sessionNavRows', 'getOrderedOpenSessionIds', 'navigateSession',
      'navigateGrid', 'isLineJumpKey', 'isTextEditingTarget', 'isSessionNavKey', 'handleSessionNavKey',
    ],
    // The names the module calls through `own` are accessors over it, so a test's stub reaches those calls.
    globals: ['defineGridViewGlobals'],
    install: ['installGridView'],
  },
  'task-runner.js': {
    modules: ['views/task-runner/task-runner'],
    names: [
      'taskViewKey', 'findProject', 'hydrateProjectTasks', 'runningTaskCount', 'createProjectTaskButton', 'updateTaskButton',
      'updateProjectTaskButtons', 'closeTaskPopover', 'taskStateText', 'renderTaskPopover', 'showTaskPopover',
      'dismissTaskPopover', 'createTaskLogView', 'fitTaskLog', 'updateTaskHeader', 'showTaskLog', 'leaveTaskLogView',
      'runProjectTask', 'restartProjectTask', 'applyTaskRun', 'restoreActiveTaskView', 'taskLogViews', 'tasksByPath',
    ],
    // activeTaskView and openTaskPopover are page variables: installTaskRunner defines them.
    install: ['installTaskRunner'],
  },
  'session-overview-model.js': {
    modules: ['views/overview/session-overview-model'],
    names: [
      'OVERVIEW_PREFS_KEY', 'OVERVIEW_PROJECT_PREFS_KEY', 'OVERVIEW_LAYOUTS', 'OVERVIEW_LIMITS', 'OVERVIEW_DAY_MS',
      'overviewDefaults', 'overviewClamp', 'normalizeOverviewPrefs', 'loadOverviewPrefs', 'saveOverviewPrefs',
      'overviewFiltersActive', 'periodOf', 'passesPeriod', 'liveStateOf', 'overviewCliOf', 'orderCards', 'buildOverview',
      'overviewPlaces', 'layoutGeometry', 'pageSlice', 'createOverviewLifecycle',
    ],
    // OVERVIEW_CLIS, _CLI_LABELS, _SORTS, _GROUPS, _PERIODS, _PERIOD_BUCKETS, _STATUS_BUCKETS, _DEFAULTS and _ALL_KEY are
    // made from SessionViewModel when first read.
    globals: ['defineOverviewLazyGlobals'],
    install: ['installSessionOverviewModel'],
  },
  'session-overview-dock.js': {
    modules: ['views/overview/dock'],
    names: [
      'ovDock', 'isOverviewDockId', 'overviewDockValue', 'overviewDock', 'isOverviewDocked', 'saveOverviewDock',
      'dockInOverview', 'undockFromOverview', 'placeInOverviewDock', 'splitOverviewDockPane', 'overviewDockMenuItems',
      'overviewSplitMenuItems', 'mountOverviewDock', 'unmountOverviewDock', 'pruneOverviewDock', 'drawOverviewDock',
      'paintOverviewDock', 'paintOverviewDockPanes', 'overviewDockLeaf', 'fillOverviewDockPane', 'releaseOverviewDockPane',
      'saveOverviewDockRatio', 'overviewDockPaneOf', 'overviewDockZoomedId', 'toggleOverviewDockZoom',
      'onOverviewDockKeydown', 'rekeyOverviewDock',
    ],
    // The window.api listeners (re-keys, busy state) are registered by the install, with a window.
    install: ['installOverviewDock'],
  },
  'session-overview-panel.js': {
    modules: ['views/overview/panel'],
    // Every name it declared is defined by defineOverviewPanelGlobals (overviewSearch as an accessor) in any context,
    // and published by installOverviewPanel (with its DOMContentLoaded listener) when the context has a window.
    names: [],
    globals: ['defineOverviewPanelGlobals'],
    install: ['installOverviewPanel'],
  },
  'session-overview.js': {
    modules: ['views/overview/overview'],
    // Every name it declared is defined by defineOverviewGlobals (the `let`s others read and assign as accessors bound to
    // the module's variables) in any context, and published by installSessionOverview (with its DOMContentLoaded
    // listener) when the context has a window.
    names: [],
    globals: ['defineOverviewGlobals'],
    install: ['installSessionOverview'],
  },
  // R18b: the closed cards, the group headers' + and ⋯, the hand tool and a project's Sessions tab. Each module's
  // define…Globals defines every name its script declared, in any context; install… publishes them on window
  // (sessions-tab with its DOMContentLoaded listener: the bar and the drag listeners).
  'session-overview-closed.js': {
    modules: ['views/overview/closed'], names: [], globals: ['defineOverviewClosedGlobals'], install: ['installOverviewClosed'],
  },
  'session-overview-groups.js': {
    modules: ['views/overview/groups'], names: [], globals: ['defineOverviewGroupsGlobals'], install: ['installOverviewGroups'],
  },
  'session-overview-pan.js': {
    modules: ['views/overview/pan'], names: [], globals: ['defineOverviewPanGlobals'], install: ['installOverviewPan'],
  },
  'sessions-tab.js': {
    modules: ['views/sessions-tab/sessions-tab'], names: [], globals: ['defineSessionsTabGlobals'], install: ['installSessionsTab'],
  },
  // R21: the Sessions tab's pure modules (what it lists and in which order; what a search shows), now under views/sidebar.
  // SESSION_STATUS_FILTERS and SESSION_PIN_FILTERS are made from SessionViewModel when first read.
  'session-list.js': {
    modules: ['views/sidebar/session-list'],
    names: [
      'SESSION_ORDERS', 'SESSION_LIST_DEFAULTS', 'FLAT_SESSIONS_KEY', 'SESSION_LIST_STORAGE_KEYS', 'sessionListChoices',
      'validSessionListChoice', 'loadSessionListPrefs', 'saveSessionListPrefs', 'sessionFiltersActive', 'filterSessionsByPrefs',
      'compareByOrder', 'sortSessionsByOrder', 'orderRenderItems', 'truncateRenderItems', 'sessionFolderLabel', 'flatSessionsFolder',
    ],
    globals: ['defineSessionListLazyGlobals'],
  },
  'search-results.js': {
    modules: ['views/sidebar/search-results'],
    names: ['sessionTitleMatches', 'searchMatchesWithTitles', 'filterFoldersForSearch', 'projectSearchResults', 'runningAmong', 'uniqueSessions'],
  },
  // R21: the Sessions tab's list (the model, the buttons' actions, the ⋯ menu); the React tree is not part of it.
  'sidebar.js': {
    modules: ['views/sidebar/sessions/model', 'views/sidebar/sessions/actions', 'views/sidebar/sessions/menu'],
    names: [
      'isSessionRunning', 'slugId', 'folderId', 'processProjectSessions', 'archiveFolderSessions', 'hideWorktree', 'starIconSvg',
      'sessionStarColor', 'toggleSessionStar', 'sessionMoreMenuItems',
    ],
  },
  // R19: a session in a window of its own (session-window.js: SESSION_WINDOW, the reply holding during a replay, the relays
  // to the main window...) and the main window's side (session-window-host.js: popOutSession, the placeholder, Bring back...).
  // Their installs register the window.api listeners and the DOMContentLoaded replacements, with a window.
  'session-window.js': {
    modules: ['views/session-window/session-window'], names: [], globals: ['defineSessionWindowGlobals'], install: ['installSessionWindow'],
  },
  'session-window-host.js': {
    modules: ['views/session-window/host'], names: [], globals: ['defineSessionWindowHostGlobals'], install: ['installSessionWindowHost'],
  },
};

/** @type {Map<string, string>} */
const built = new Map();

/**
 * What these bundles reach at load in a bare vm context (as testing/forward-globals.js's buildClassic gives them):
 * the real page modules behind the stand-ins bring react-dom/server, which wants MessageChannel and TextEncoder.
 */
const FORWARD_POLYFILLS = `if (typeof MessageChannel === 'undefined') globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { postMessage() {} }; } };
if (typeof TextEncoder === 'undefined') globalThis.TextEncoder = class { encode(text) { return Uint8Array.from(unescape(encodeURIComponent(String(text))), (c) => c.charCodeAt(0)); } };
`;

/**
 * The plugins of a test bundle of `modules`: R23d's per-module page global imports first, then R23e's page modules.
 * @param {string[]} modules
 */
function testPlugins(modules) {
  const { forwardGlobalsPlugin } = require('./forward-globals');
  return [pageGlobalImportsPlugin(modules), forwardGlobalsPlugin({ keep: modules })];
}

// R23: the converted modules import what they read as page globals before
// (`declare function showSession…` became `import { showSession } from …`).
// testing/page-global-imports.json lists, per module (path under src/renderer),
// the names it imports that were page globals. In a test bundle, such an import
// (even of a module the bundle holds) reads the context's
// global of that name, as the bare name did: a function is called at call time
// (missing, the call does nothing and gives undefined, as the typeof guards
// did, and so does a member of a missing object: ICONS.terminal(14)), a value is
// the global's when the module runs. A name listed as `name=`
// is the real module's when the context has no such global (a constant with a
// fallback); listed as `name()`, the import is the getter of what was the
// page variable `name` (task-runner's activeTaskView()); `name() other` reads
// the page variable `other` (`platformIsMac() isMac`); `name(=) other`, the
// setter of the page variable `other` (`setOverviewSearch(=) overviewSearch`);
// `name(wrap) other`, the owner's hook around the page global `other`
// (`wrapShowSession(wrap) showSession`): the wrapped function replaces it.
// `name(object)`, an owner's accessor of the functions an island or an install made (`settingsMain()`,
// `commandsMain()`, `overviewPanel()`): it gives an object whose members are the page's globals of their names
// (a missing one is undefined, as a window without that island). `name{} prefix`, an exported object whose member
// `x` is the page global `prefixX` (`currentPanel{} currentPanel`: its `sessionId` is `currentPanelSessionId`).
// A namespace import (`import * as SessionConfig`) listed by its
// local name stands for the page global object of that name. Tests keep stubbing those
// globals: they stand for the imported modules (what vi.mock does in vitest).
// app/shell/state.ts gets a double that reads and writes the context's globals
// (app.activeSessionId is the global activeSessionId, sessionMap() the global
// sessionMap, el('terminalsEl') the global terminalsEl, openSessions the global
// openSessions, projectWindow() PROJECT_WINDOW). Every other import is the real
// module, as before.
/** @type {Record<string, string[]>} */
const PAGE_GLOBAL_IMPORTS = require('./page-global-imports.json');
const STATE_MODULE = path.join(RENDERER, 'app/shell/state.ts');

/** @param {string} base a path without extension, or a file */
function resolveFile(base) {
  const fs = require('node:fs');
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    try { if (fs.statSync(candidate).isFile()) return candidate; } catch { /* next */ }
  }
  return null;
}

/**
 * The value names `importerFile` imports from `target` (default and namespace imports as 'default' and '*').
 * @param {string} importerFile
 * @param {string} target
 */
function importedNames(importerFile, target) {
  const fs = require('node:fs');
  const source = fs.readFileSync(importerFile, 'utf8');
  /** @type {Set<string>} */
  const names = new Set();
  for (const m of source.matchAll(/^import\s+(?!type\s)([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm)) {
    if (resolveFile(path.resolve(path.dirname(importerFile), m[2])) !== target) continue;
    const clause = m[1].trim();
    const braces = clause.match(/\{([\s\S]*)}/);
    if (braces) {
      for (const part of braces[1].split(',')) {
        const spec = part.trim();
        if (!spec || spec.startsWith('type ')) continue;
        const [imported, local] = spec.split(/\s+as\s+/);
        names.add(`${imported.trim()}:${(local || imported).trim()}`);
      }
    }
    const head = clause.replace(/\{[\s\S]*}/, '').replace(/,\s*$/, '').trim();
    if (head.startsWith('* as ')) names.add(`*:${head.slice(5).trim()}`);
    else if (head) names.add('default');
  }
  return names;
}

/**
 * The value names `file` exports (its `export * from` followed).
 * @param {string} file
 * @param {Set<string>} [seen]
 * @returns {string[]}
 */
function exportNames(file, seen = new Set()) {
  if (seen.has(file)) return [];
  seen.add(file);
  const fs = require('node:fs');
  const source = fs.readFileSync(file, 'utf8');
  /** @type {Set<string>} */
  const names = new Set();
  for (const m of source.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of source.matchAll(/^export\s+(?!type\s)\{([^}]*)}/gm)) {
    for (const part of m[1].split(',')) {
      const spec = part.trim();
      if (!spec || spec.startsWith('type ')) continue;
      const [, exported] = [spec, (spec.split(/\s+as\s+/)[1] || spec).trim()];
      names.add(exported);
    }
  }
  for (const m of source.matchAll(/^export\s+\*\s+from\s+['"]([^'"]+)['"]/gm)) {
    const next = resolveFile(path.resolve(path.dirname(file), m[1]));
    if (next) for (const name of exportNames(next, seen)) names.add(name);
  }
  return [...names];
}

// What a forwarded name is, in the bundle (see PAGE_GLOBAL_IMPORTS).
const FORWARD_HELPERS = `const g = globalThis;
// A page global by its bare name, as the classic scripts found it: a property of the global object or a lexical
// global (a test page's \`let cachedProjects\`), read and written in the context's global scope (indirect eval).
function read(name) {
  if (typeof name !== 'string') return undefined;
  return (0, eval)('typeof ' + name + " === 'undefined' ? undefined : " + name);
}
function write(name, value) {
  g.__axPageGlobalValue = value;
  try { (0, eval)(name + ' = __axPageGlobalValue'); } finally { delete g.__axPageGlobalValue; }
}
function path(get) {
  return new Proxy(function () {}, {
    apply(_t, self, args) { const f = get(); return typeof f === 'function' ? Reflect.apply(f, self, args) : undefined; },
    get(_t, key) {
      const o = get();
      if (o != null) { const v = o[key]; return typeof v === 'function' && typeof o === 'object' ? v.bind(o) : v; }
      return path(() => { const p = get(); return p == null ? undefined : p[key]; });
    },
  });
}
function fwd(name) {
  const v = read(name);
  if (v !== undefined && typeof v !== 'function') return v;
  return path(() => read(name));
}
function objectOf(prefix) {
  const global = key => (typeof key !== 'string' ? key : prefix ? prefix + key[0].toUpperCase() + key.slice(1) : key);
  return new Proxy({}, {
    get(_t, key) { return read(global(key)); },
    has(_t, key) { return read(global(key)) !== undefined; },
  });
}
function live(name) {
  return new Proxy({}, {
    get(_t, key) { const o = read(name); const v = o[key]; return typeof v === 'function' ? v.bind(o) : v; },
    set(_t, key, value) { read(name)[key] = value; return true; },
    has(_t, key) { return key in read(name); },
  });
}
`;

/** app/shell/state.ts's exports that read the context's globals (the rest are the real module's). */
const STATE_DOUBLE = {
  app: 'new Proxy({}, { get: (_t, key) => read(key), set: (_t, key, value) => { write(key, value); return true; } })',
  sessionMap: "() => read('sessionMap')",
  el: 'name => read(name)',
  projectWindow: "() => read('PROJECT_WINDOW') ?? null",
  sessionWindow: "() => read('SESSION_WINDOW') ?? null",
  openSessions: "live('openSessions')",
  pendingSessions: "live('pendingSessions')",
  searchExcluded: "live('searchExcluded')",
  attentionSessions: "live('attentionSessions')",
  responseReadySessions: "live('responseReadySessions')",
  sessionBusyState: "live('sessionBusyState')",
  sessionSubagentState: "live('sessionSubagentState')",
  sessionEventTimes: "live('sessionEventTimes')",
  ideLostSessions: "live('ideLostSessions')",
};

/**
 * A module's entries in PAGE_GLOBAL_IMPORTS, as names (`name`, `name=`, `name()`; `name() global` lists `name()`).
 * @param {string} rel
 */
function listedNames(rel) {
  return new Set((PAGE_GLOBAL_IMPORTS[rel] || []).map((/** @type {string} */ entry) => entry.split(' ')[0]));
}

/**
 * The getters whose page variable has another name (`platformIsMac() isMac`).
 * @param {string} rel
 */
function getterGlobals(rel) {
  return new Map((PAGE_GLOBAL_IMPORTS[rel] || [])
    .filter((/** @type {string} */ entry) => entry.includes('() '))
    .map((/** @type {string} */ entry) => [entry.split('() ')[0], entry.split('() ')[1]]));
}

/**
 * The esbuild plugin that makes those imports read the context's globals.
 * @param {string[]} modules the bundle's own modules (paths under src/renderer, without extension)
 */
function pageGlobalImportsPlugin(modules) {
  void modules;
  return {
    name: 'page-global-imports',
    /** @param {any} build */
    setup(build) {
      build.onResolve({ filter: /^ax-real:/ }, (/** @type {any} */ args) => ({ path: args.path.slice('ax-real:'.length) }));
      build.onResolve({ filter: /^\./ }, (/** @type {any} */ args) => {
        if (args.namespace !== 'file' || !args.importer) return undefined;
        const rel = path.relative(RENDERER, args.importer).split(path.sep).join('/');
        if (!PAGE_GLOBAL_IMPORTS[rel]) return undefined;
        const target = resolveFile(path.resolve(path.dirname(args.importer), args.path));
        // Even a module of the bundle: the listed names were looked up on the page, not called directly.
        if (!target) return undefined;
        const listed = listedNames(rel);
        const names = [...importedNames(args.importer, target)];
        const forwarded = names.filter(n => {
          const [imported, local] = n.split(':');
          if (imported === '*') return listed.has(local) || listed.has(`${local}=`);
          return listed.has(imported) || listed.has(`${imported}=`) || listed.has(`${imported}()`) || listed.has(`${imported}(=)`) || listed.has(`${imported}(wrap)`) || listed.has(`${imported}(object)`) || listed.has(`${imported}{}`)
            || (target === STATE_MODULE && imported in STATE_DOUBLE);
        });
        if (!forwarded.length) return undefined;
        return { path: `${target}?for=${rel}`, namespace: 'page-global-import', pluginData: { target, rel, names } };
      });
      build.onLoad({ filter: /.*/, namespace: 'page-global-import' }, (/** @type {any} */ args) => {
        const { target, rel, names } = args.pluginData;
        const listed = listedNames(rel);
        const getterOf = getterGlobals(rel);
        const wrapOf = new Map((PAGE_GLOBAL_IMPORTS[rel] || [])
          .filter((/** @type {string} */ entry) => entry.includes('(wrap) '))
          .map((/** @type {string} */ entry) => [entry.split('(wrap) ')[0], entry.split('(wrap) ')[1]]));
        const objectPrefixOf = new Map((PAGE_GLOBAL_IMPORTS[rel] || [])
          .filter((/** @type {string} */ entry) => entry.includes('{} '))
          .map((/** @type {string} */ entry) => [entry.split('{} ')[0], entry.split('{} ')[1]]));
        const setterOf = new Map((PAGE_GLOBAL_IMPORTS[rel] || [])
          .filter((/** @type {string} */ entry) => entry.includes('(=) '))
          .map((/** @type {string} */ entry) => [entry.split('(=) ')[0], entry.split('(=) ')[1]]));
        const real = JSON.stringify(`ax-real:${target}`);
        const lines = [FORWARD_HELPERS];
        /** @type {Set<string>} */
        const done = new Set();
        const once = (/** @type {string} */ name, /** @type {string} */ line) => { if (!done.has(name)) { done.add(name); lines.push(line); } };
        for (const entry of /** @type {string[]} */ (names)) {
          if (entry === 'default') { once('default', `export { default } from ${real};`); continue; }
          const [name, local] = entry.split(':');
          if (name === '*') {
            // A namespace that was a page global object (window.SessionConfig): each export is the global's member.
            if (!listed.has(local) && !listed.has(`${local}=`)) { lines.push(`export * from ${real};`); continue; }
            for (const member of exportNames(target)) {
              once(member, `export const ${member} = (() => { const o = read(${JSON.stringify(local)}); const v = o == null ? undefined : o[${JSON.stringify(member)}]; return v !== undefined && typeof v !== 'function' ? v : new Proxy(function () {}, { apply(_t, self, args) { const ns = read(${JSON.stringify(local)}); const f = ns == null ? undefined : ns[${JSON.stringify(member)}]; return typeof f === 'function' ? Reflect.apply(f, self, args) : undefined; } }); })();`);
            }
            continue;
          }
          if (target === STATE_MODULE && name in STATE_DOUBLE) once(name, `export const ${name} = ${STATE_DOUBLE[/** @type {keyof typeof STATE_DOUBLE} */ (name)]};`);
          else if (listed.has(name)) once(name, `export const ${name} = fwd(${JSON.stringify(name)});`);
          // Marked `name(wrap) global`: the owner's hook around the page global `global` (wrapShowSession): in the
          // test's world it does what the classic script did, it replaces the global with the wrapped one.
          else if (listed.has(`${name}(wrap)`)) once(name, `export const ${name} = wrap => write(${JSON.stringify(wrapOf.get(name) || name)}, wrap(read(${JSON.stringify(wrapOf.get(name) || name)})));`);
          // Marked `name(object)`: the owner's accessor of what an island published: the page's functions by name.
          else if (listed.has(`${name}(object)`)) once(name, `export const ${name} = () => objectOf();`);
          // Marked `name{} prefix`: an object whose members are the page globals `prefix` + the member's name.
          else if (listed.has(`${name}{}`)) once(name, `export const ${name} = objectOf(${JSON.stringify(objectPrefixOf.get(name) || name)});`);
          // Marked `name(=) global`: the module's setter of the page variable `global` (setOverviewSearch).
          else if (listed.has(`${name}(=)`)) once(name, `export const ${name} = value => write(${JSON.stringify(setterOf.get(name) || name)}, value);`);
          // Marked `name()`: the module's getter of what was the page variable `name` (export function activeTaskView()).
          else if (listed.has(`${name}()`)) once(name, `export const ${name} = () => read(${JSON.stringify(getterOf.get(name) || name)});`);
          else if (listed.has(`${name}=`)) {
            // Marked `name=`: the context's global when it has one, else the real module's.
            lines.push(`import { ${name} as __real_${name} } from ${real};`);
            once(name, `export const ${name} = read(${JSON.stringify(name)}) !== undefined ? fwd(${JSON.stringify(name)}) : __real_${name};`);
          } else once(name, `export { ${name} } from ${real};`);
        }
        return { contents: lines.join('\n'), loader: 'js', resolveDir: path.dirname(target) };
      });
    },
  };
}

/**
 * esbuild's options for the IIFE that sets `globalName` to the exports of `modules`.
 * @param {string[]} modules
 * @param {string} globalName
 */
function bundleOptions(modules, globalName) {
  return {
    stdin: {
      contents: [
        ...modules.map(m => `export * from './${m}';`),
        // R23g: the publishers of the modules' page globals (testing/page-names), each module's under its own name.
        ...modules.map((m, i) => [i, require('./page-names').mirrorOf(m)]).filter(([, mirror]) => mirror)
          .map(([i, mirror]) => `export * as __axPageNames${i} from ${JSON.stringify(path.relative(RENDERER, /** @type {string} */ (mirror)).split(path.sep).join('/'))};`),
      ].join('\n'),
      resolveDir: RENDERER,
      loader: /** @type {'ts'} */ ('ts'),
      sourcefile: 'renderer-classic.ts',
    },
    bundle: true,
    format: /** @type {'iife'} */ ('iife'),
    globalName,
    platform: /** @type {'browser'} */ ('browser'),
    target: 'es2022',
    jsx: /** @type {'automatic'} */ ('automatic'),
    write: false,
    logLevel: /** @type {'silent'} */ ('silent'),
  };
}

/**
 * Build `options` (esbuild options, JSON) with the page global imports' plugin, in a child Node process (buildSync
 * cannot run plugins). `own` are the bundle's own modules (paths under src/renderer, without extension): their
 * imports between them stay real. Other harnesses that bundle renderer modules (testing/transcript-classic.js) use it.
 * @param {Record<string, unknown>} options
 * @param {string[]} own
 * @returns {string}
 */
function buildWithPageGlobals(options, own) {
  const { execFileSync } = require('node:child_process');
  return FORWARD_POLYFILLS + execFileSync(process.execPath, [__filename, '--build-json', JSON.stringify({ options, own })], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * The IIFE that sets `globalName` to the exports of `modules` (built once per list). With page global imports to
 * forward (an esbuild plugin, which buildSync cannot run), it is built in a child Node process.
 * @param {string[]} modules
 * @param {string} globalName
 */
function modulesScript(modules, globalName) {
  const shims = shellShimsFor(modules);
  const key = `${globalName}:${modules.join(',')}:${shims.join(',')}`;
  const cached = built.get(key);
  if (cached) return cached;
  // R23c: a bundle of shell modules alone gets shims for the rest of the shell (testing/module-shims.js).
  // R23d and R23e: any other bundle whose modules import what were page globals reaches them through the test
  // page's globals, as it did by bare name: per importing module, the names of testing/page-global-imports.json
  // (pageGlobalImportsPlugin), and the page modules of testing/forward-globals.js for the other importers
  // (forwardGlobalsPlugin). Both plugins run in one build, in a child process (esbuild plugins are async).
  /** @type {string} */
  let text;
  if (shims.length) {
    const { write: _write, ...options } = bundleOptions(modules, globalName);
    void _write;
    text = buildWithShims(/** @type {Record<string, unknown>} */ (options), shims);
  } else {
    const result = require('esbuild').buildSync({ ...bundleOptions(modules, globalName), metafile: true });
    const inputs = Object.keys(/** @type {import('esbuild').Metafile} */ (result.metafile).inputs).map(input => path.resolve(process.cwd(), input));
    const listed = Object.keys(PAGE_GLOBAL_IMPORTS).some(rel => inputs.includes(path.join(RENDERER, rel)));
    const { needsForwarding } = require('./forward-globals');
    if (listed || needsForwarding(inputs, '/', modules)) {
      const { execFileSync } = require('node:child_process');
      text = FORWARD_POLYFILLS + execFileSync(process.execPath, [__filename, '--bundle', JSON.stringify(modules), globalName], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
    } else {
      text = /** @type {{ text: string }[]} */ (result.outputFiles)[0].text;
    }
  }
  built.set(key, text);
  return text;
}

/**
 * R23c: what the app shell's modules import that the page gave them by name before (the shell's state, the other
 * shell modules, the terminals, the views). A test that runs one or a few shell modules on their own (not
 * app/shell/install, the whole shell) gives those as its context's globals: in its bundle they are shims that read
 * them by name (testing/module-shims.js). The helpers the shell imported before (reveal, page-lookups, mount, the
 * keymap, the scheduler, replaceable) stay real.
 */
const SHELL_SHIMS = [
  'app/shell/state', 'app/shell/activity', 'app/shell/core', 'app/shell/ipc',
  'app/shell/sidebar-controls', 'app/shell/running', 'app/shell/projects', 'app/shell/open-session', 'app/shell/tabs',
  'app/shell/init', 'app/shell/status-bar', 'app/nav/nav-back',
  'terminal/platform', 'terminal/terminal-manager', 'terminal/terminal-themes', 'ui/icons', 'ui/utils',
  'views/dialogs/session-launch', 'views/files/file-panel', 'views/files/files-view', 'views/grid/grid-view',
  'views/overview/overview', 'views/overview/panel', 'views/plans/controller', 'views/project-page/project-window',
  'views/project-page/reveal', 'views/project-page/routing', 'views/projects/list-render',
  'views/schedules/schedules-model', 'views/session-window/session-window', 'views/sidebar/search-results',
  'views/sidebar/session-list', 'views/sidebar/sessions/model', 'views/sidebar/sessions/render',
  'views/split/session-split', 'views/stopped-session/stopped-session', 'views/task-runner/task-runner',
  'views/viewer/viewer-panel',
  'views/projects/helpers-island', 'views/settings/SettingsPanel', 'views/task-manager/island', 'views/project-flows/island',
  'views/commands/CommandPalette', 'views/prompt-improver/PromptImproverMain', 'views/stats/island',
];

/**
 * The shims of a bundle of `modules`: SHELL_SHIMS but the modules themselves, when every one is a shell module run on its own.
 * @param {string[]} modules
 * @returns {string[]}
 */
function shellShimsFor(modules) {
  const alone = modules.length > 0 && modules.every(m => m.startsWith('app/shell/') && m !== 'app/shell/install');
  return alone ? SHELL_SHIMS.filter(m => !modules.includes(m)) : [];
}

/**
 * The classic script.
 * @param {{ modules: string[], names?: string[], install?: string[], globals?: string[] }} opts
 * @returns {string}
 */
function rendererScript({ modules, names = [], install = [], globals = [] }) {
  const globalName = '__axRendererModules';
  // react-dom/server (the project page's modules reach it through the project helpers) wants this at load; a bare vm context or jsdom window has none, and only streams use it.
  return `if (typeof MessageChannel === 'undefined') globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { postMessage() {} }; } };
${modulesScript(modules, globalName)}
;(() => {
  const modules = ${globalName};
  for (const name of ${JSON.stringify(names)}) {
    if (!(name in modules)) throw new Error('renderer-classic: no export ' + name);
    globalThis[name] = modules[name];
  }
  // R23g: a module's page globals come from its publisher in testing/page-names (README.md there).
  const publishers = Object.keys(modules).filter(key => key.startsWith('__axPageNames')).map(key => modules[key]);
  const publisher = (name) => publishers.find(names => typeof names[name] === 'function')?.[name];
  for (const name of ${JSON.stringify(globals)}) (typeof modules[name] === 'function' ? modules[name] : publisher(name))(globalThis);
  if (typeof window !== 'undefined') for (const name of ${JSON.stringify(install)}) {
    // A module whose install only published names has none any more: its publisher stands for it.
    if (typeof modules[name] === 'function') modules[name]();
    publisher(name)?.(globalThis);
  }
})();
`;
}

/**
 * The script that stands for the deleted classic script `name` (e.g. 'tile-layout-model.js').
 * @param {string} name
 * @returns {string}
 */
function legacyScript(name) {
  const spec = LEGACY[name];
  if (!spec) throw new Error(`renderer-classic: ${name} is not a converted classic script`);
  return rendererScript(spec);
}

/**
 * Every converted classic script of index.html at once, installed as
 * islands-index.js installs them (their globals on `window`), in the order of
 * LEGACY: for a test that loads the whole page (loadLegacy's beforeScripts).
 * @returns {string}
 */
function convertedScript() {
  const specs = Object.values(LEGACY);
  return rendererScript({
    modules: specs.flatMap(spec => spec.modules),
    install: specs.flatMap(spec => spec.install || []),
    globals: specs.flatMap(spec => spec.globals || []),
  });
}

/**
 * The same script, built in a child Node process: for vitest's jsdom
 * environment, where esbuild cannot run (its TextEncoder is jsdom's).
 * @param {string} name
 * @returns {string}
 */
function legacyScriptViaNode(name) {
  const { execFileSync } = require('node:child_process');
  return execFileSync(process.execPath, [__filename, name], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

module.exports = { rendererScript, legacyScript, legacyScriptViaNode, convertedScript, buildWithPageGlobals, LEGACY };

// node testing/renderer-classic.js tile-layout-model.js prints the script; --bundle <modules json> <globalName> prints
// the modules' IIFE and --build-json <{ options, own }> any build (both with the page global imports' plugin).
if (require.main === module) {
  if (process.argv[2] === '--build-json') {
    const { options, own } = JSON.parse(process.argv[3]);
    require('esbuild')
      .build({ ...options, write: false, plugins: testPlugins(own) })
      .then((/** @type {any} */ result) => process.stdout.write(result.outputFiles[0].text))
      .catch((/** @type {any} */ error) => { process.stderr.write(String(error && error.stack || error)); process.exit(1); });
  } else if (process.argv[2] === '--bundle') {
    const modules = JSON.parse(process.argv[3]);
    require('esbuild')
      .build({ ...bundleOptions(modules, process.argv[4]), plugins: testPlugins(modules) })
      .then((/** @type {any} */ result) => process.stdout.write(result.outputFiles[0].text))
      .catch((/** @type {any} */ error) => { process.stderr.write(String(error && error.stack || error)); process.exit(1); });
  } else {
    process.stdout.write(legacyScript(process.argv[2]));
  }
}
