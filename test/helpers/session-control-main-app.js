// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The server of the tools and the code main.js connects it with, for test/session-control-main*.test.js.
const srcPaths = require('../../testing/paths');
const { after, test: plainTest } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');

const { addSink } = require(srcPaths.file('broadcast'));
const { createControlTokens } = require(srcPaths.file('session-control-tokens'));
const { createMcpHttpServer } = require(srcPaths.file('session-control-mcp'));

// Every wait has a limit, so a test whose app hangs fails by itself. The
// servers it opened are closed when it ends, however it ends, and not by the
// code under test, which may be what hangs. A test that ran out of time may go
// on after that: once they are all over, nothing can open a server.
const LIMIT = 60_000;
const opened = new Set();
const { createServer } = http;

http.createServer = (...args) => {
  const server = createServer(...args);
  opened.add(server);
  return server;
};

function closeServers() {
  for (const server of opened) {
    server.close();
    server.closeAllConnections?.(); // a net server has none
  }
  opened.clear();
}

after(() => {
  closeServers();
  http.createServer = () => {
    throw new Error('The tests are over.');
  };
});

const test = (name, fn) =>
  plainTest(name, (t) => {
    t.after(closeServers);
    return fn(t);
  });

/** The HTTP server opened last: the one of the tools, once the app has started it. */
const lastServer = () => [...opened].findLast((server) => server instanceof http.Server);

/** A promise that rejects when it takes too long. */
function within(promise, what) {
  let timer = null;
  const late = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`not in time: ${what}`)), LIMIT);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

const DESKTOP = path.join(__dirname, '..', '..');
const main = require('../../testing/main-startup').startupCode(srcPaths);

function cut(from, to) {
  const start = main.indexOf(from);
  const end = main.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`main.js has nothing from "${from}" to "${to}"`);
  return main.slice(start, end);
}

// --- When the server starts and stops ---

const PORT = 'agentSessions:port';
const soon = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** What stays when the app closes: its settings and the hashes of the tokens. */
function createStore(savedPort) {
  return { settings: new Map(savedPort === undefined ? [] : [[PORT, savedPort]]), hashes: new Map() };
}

/**
 * The app's code for the tools, for when Electron is ready and for before it
 * quits, over `store`. The tokens and the server are the real ones, unless
 * `makeServer` gives another, and the core only records its events. `steps` is
 * what happens, in order. `fails` has functions that run first, to throw:
 * readPort, deleteHashes and savePort.
 */
function loadApp(t, { store = createStore(), makeServer = createMcpHttpServer, fails = {} } = {}) {
  const steps = [];
  const errors = [];
  const events = [];
  const listeners = {};
  const engine = Promise.withResolvers(); // over when the sessions herdr-core kept are known
  let whenReady = null;
  let server = null;
  let unkept = [];
  const app = { steps, errors, events, engine, store, settled: [], atWindow: null, atEngineStart: () => {}, closeAnyway: false };
  app.opencode = { removedOld: 0, closed: 0 }; // what opencode-tools.js is told

  const db = {
    DATA_DIR: '/Users/demo/.axiboard-test', // nothing is written there: no message is sent
    getMeta: () => null,
    setControlTokenHash: (id, hash) => {
      store.hashes.set(id, hash);
    },
    // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a test's in-memory table looked up by the SHA-256 of a token, which nobody can time
    sessionIdForTokenHash: (hash) => [...store.hashes].find(([, saved]) => saved === hash)?.[0] ?? null,
    clearControlTokenHashes() {
      fails.deleteHashes?.();
      steps.push('hashes deleted');
      store.hashes.clear();
    },
  };
  const nothing = () => {};
  const context = vm.createContext({
    ...require('../../testing/main-startup').startupImports(srcPaths),
    ...require('../../testing/main-startup').quietLaterWires(),
    ...require(srcPaths.file('src/common/unknown-values')), // The readers of untyped values main.ts imports.
    URL,
    SettingsModel: require(srcPaths.file('public/settings-model.js')),
    sidebarWindow: { close() {}, followMainWindow() {}, isSidebarWindow: () => false, openHandler: () => null, adopt() {} },
    windowTheme: { apply() {}, track() {}, options: () => ({}) },
    // The app's start calls app/start-theme.ts.
    require: (name) => require(name.startsWith('./app/') ? srcPaths.fromMain(name) : name),
    process,
    path,
    console: { log: nothing, error: nothing },
    log: {
      info: nothing,
      warn: nothing,
      debug: nothing,
      error: (...args) => {
        errors.push(args);
      },
    },
    app: {
      getVersion: () => '1.2.3',
      getPath: (name) => `/Users/demo/${name}`,
      whenReady: () => ({
        then: (fn) => {
          whenReady = fn;
        },
      }),
      on: (name, fn) => {
        listeners[name] = fn;
      },
    },
    addSink: (sink) => {
      t.after(addSink(sink));
    },
    getSetting: (key) => {
      if (key === PORT) fails.readPort?.();
      return store.settings.get(key) ?? null;
    },
    setSetting(key, value) {
      fails.savePort?.();
      steps.push(['saved', key, value]);
      store.settings.set(key, value);
    },
    sessionsReady: Promise.resolve(),

    // The tools
    createControlTokens,
    createMcpHttpServer(deps) {
      server = makeServer(deps);
      return {
        url: () => server.url(),
        start(port) {
          steps.push(['start', port]);
          return server.start(port);
        },
        stop() {
          steps.push('stop');
          return server.stop();
        },
      };
    },
    createSessionControl: () => ({
      shared: { live: { currentId: (id) => id } },
      onLiveEvent: (...args) => {
        events.push(args);
      },
      checkCaller: (id) => ({ ok: true, callerId: id }),
      call: async (callerId) => ({ ok: true, value: callerId }),
      tools: () => [],
    }),
    // OpenCode's tools: opencode-tools.test.js has them.
    os: require('node:os'),
    emit: nothing,
    createRpcHandler: () => nothing,
    createOpencodeTools: () => ({
      removeOldLaunches() {
        app.opencode.removedOld += 1;
      },
      close() {
        app.opencode.closed += 1;
      },
      rekey: nothing,
    }),
    // The squads' messages: the real modules, which touch nothing until a message is sent.
    ...require(srcPaths.file('squad-store')),
    ...require(srcPaths.file('squad-delivery')),
    newMessageId: require(srcPaths.file('opencode-sessions')).newMessageId,
    lastMessages: nothing,
    sessionLauncher: {},
    dbModule: db,
    // The agent profiles: none, and nothing of a start or a quit asks for one.
    ...require('../../testing/no-agents').noAgents(),
    sessionStates: () => [],
    activeSessions: new Map(),
    buildProjectsFromCache: () => [],
    getCachedSession: nothing,
    readViewerEntriesSince: nothing,
    getHarness: nothing,
    getHandler: nothing,
    places: {},
    agentSends: {},
    claudeAccounts: {},
    effectiveSettings: nothing,
    disabledHarnessIds: () => new Set(),
    ipcMain: { handle: nothing },
    sessionNotices: { lookedAt: (looking) => looking },
    isLooking: () => false,
    listPendingDiffs: () => [],
    sessionWindows: { windowFor: () => null },

    // When Electron is ready
    protocol: { handle: nothing },
    PREVIEW_SCHEME: 'preview',
    handlePreviewAssetRequest: nothing,
    webPage: { setupWebPages: nothing },
    electronSession: {},
    shell: {},
    clipboard: {},
    Menu: {},
    buildMenu: nothing,
    openLaunchFiles: nothing,
    initializeHiddenProjectTimestamps: nothing,
    ...require(srcPaths.file('src/main/app/steps.ts')),
    startTerminalEngine() {
      steps.push('engine');
      app.atEngineStart();
      return engine.promise;
    },
    createWindow() {
      steps.push('window');
      app.atWindow = vm.runInContext('sessionControlReady', context);
    },
    startProjectsWatcher: nothing,
    startHarnessWatchers: nothing,
    dialog: {},
    watchPages: nothing,
    windowOfPage: nothing,
    scheduleClock: { start: nothing, stop: nothing },
    importLegacySchedules: nothing,
    sweepCodeGraphsLater: nothing,
    stopSessions: nothing,
    projects: { resolveScheduleContext: nothing, isInside: nothing, buildProjectTree: nothing, planTools: () => ({}), migrateAllPlans: nothing },
    setTimeout: () => ({ unref: nothing }),
    remoteAccessSettings: () => ({ enabled: false }),
    startRemoteAccess: nothing,
    searchFtsRecreated: false,
    populateCacheViaWorker: nothing,
    appUpdates: { start: nothing },
    factory: { start: nothing, stop: nothing },
    mergeQueue: { start: nothing, stop: nothing },
    maintenance: { start: nothing },
    stopsWithTheApp: (session) => !session.exited && !session.pty?.detach,
    BrowserWindow: {},

    // Before it quits
    unsavedClose: {
      mayQuit(event) {
        const may = !unkept.length || app.closeAnyway;
        if (!may) {
          event.preventDefault();
        }
        return may;
      },
    },
    mainWindow: null,
    appIsQuitting: false,
    freezeOpenWindows: nothing,
    remoteTunnels: { stop: nothing },
    voice: { speech: { dispose: nothing }, listening: { start: nothing, dispose: nothing }, leaving: { begin: nothing } },
    remoteServer: {
      stop() {
        steps.push('remote access stops');
      },
    },
    knowledge: { startWatching: nothing, stopWatching: nothing },
    cbmClient: { stop: nothing },
    lspManager: { stopAll: nothing },
    shutdownAllMcp: nothing,
    taskManager: { shutdown: nothing },
    installerRunner: { stopAll: nothing },
    stopUsage: nothing,
    startIdeBridge: nothing,
    reconcileMcpServers: async () => {},
    stopProjectsWatcher: nothing,
    hcEngine: null,
    launchHelpers: {
      settleLaunches: (kept) => {
        app.settled.push(kept);
      },
    }, // the launches of sessions with no process left go (session-launches.ts, settle)
  });
  context.state = context; // what changes while the app runs is read and written as main.ts's state
  context.make = context; // and the factories main.ts hands to the session tools are these globals
  context.host = context.steps = context.background = context; // and what app/lifecycle-boot.ts hands its lists of steps
  vm.runInContext(
    [
      // Axiboard's tools for sessions (app/session-boot.ts), then the start and the quit (app/lifecycle-boot.ts).
      cut('function sessionMcpDir() {', 'function bootSessionTools(').replace(/\nexport $/, '\n'),
      cut("// --- Axiboard's tools for sessions (app/session-control-wiring.ts) ---", '\n  return {'),
      cut('/** At the quit: the sessions', '\n  return {'),
      cut('function startTerminals() {', 'function importLegacySchedules() {'),
      cut('function openingSteps(', 'function bootReady('),
      cut('app.whenReady().then(() => runStartup(', '\n}\n'),
      cut("app.on('before-quit'", '\n}\n'),
    ].join('\n'),
    context,
  );

  const read = (name) => vm.runInContext(name, context);
  context.sessionTools = read('sessionTools'); // a const of the lines run, which the start's steps read from their host
  return Object.assign(app, {
    context,
    tokens: read('sessionTools.tokens'),
    url: () => server.url(),
    promise: () => read('sessionControlReady'),
    ready: () => within(app.promise(), 'sessionControlReady'),
    becomeReady: () => whenReady(),
    /** The app starts with nothing to wait for; resolves once the server has started, or cannot. */
    async launch() {
      whenReady();
      engine.resolve();
      await app.ready();
      return app;
    },
    /** The user quits. With unsaved text that cannot be kept, they are asked first. Returns whether it was cancelled. */
    quit({ unsaved = false } = {}) {
      unkept = unsaved ? ['/Users/demo/app/notes.md'] : [];
      let cancelled = false;
      const returned = listeners['before-quit']({
        preventDefault: () => {
          cancelled = true;
        },
      });
      assert.equal(returned, undefined, 'it waits for nothing');
      return cancelled;
    },
    /** The HTTP status and who the server says is calling. */
    async callWith(token) {
      const response = await fetch(app.url(), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_sessions' } }),
        signal: AbortSignal.timeout(LIMIT),
      });
      return [response.status, response.status === 200 ? JSON.parse((await response.json()).result.content[0].text) : null];
    },
  });
}

module.exports = { LIMIT, opened, lastServer, test, within, DESKTOP, main, cut, PORT, soon, createStore, loadApp };
