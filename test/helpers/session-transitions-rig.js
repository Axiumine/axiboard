// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions, transcripts and real database that test/session-transitions*.test.js run the change of id against.
const srcPaths = require('../../testing/paths');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const transitions = require(srcPaths.file('session-transitions'));

// --- A live source, its forks, and who owns a new transcript ---
const { addSink } = require(srcPaths.file('broadcast'));

const line = (entry) => JSON.stringify(entry) + '\n';

// The shapes of the transcripts claude 2.1.332 writes (ids and text made up).
// Snapshot rows carry no sessionId; every other row carries the transcript's own.
const modeRows = (id) => [
  { type: 'mode', mode: 'normal', sessionId: id },
  { type: 'permission-mode', permissionMode: 'default', sessionId: id },
  { type: 'atis-latch', sessionId: id },
];
const snapshotRows = () => [1, 2, 3].map((n) => ({ type: 'file-history-snapshot', messageId: `m${n}`, snapshot: {} }));

/** A fork started by the app (--resume <source> --fork-session --session-id <id>): no forkedFrom, no slug. */
const appFork = (id, { user = true } = {}) => [...modeRows(id), ...snapshotRows(), ...(user ? [{ type: 'user', sessionId: id, message: 'hi' }] : [])];

/** /branch inside the CLI: a user row at once, with the immediate source as forkedFrom. */
const branchOf = (id, source) => [
  { type: 'user', sessionId: id, forkedFrom: { sessionId: source }, message: 'hi' },
  { type: 'attachment', sessionId: id, forkedFrom: { sessionId: source } },
];

/** A fork, started by the app, of a session made with /branch: its first user row inherits an older forkedFrom. */
const forkOfBranched = (id, ancestor) => [{ type: 'custom-title', customTitle: 'Branch', sessionId: id }, { type: 'agent-name', agentName: 'a', sessionId: id }, ...modeRows(id), ...snapshotRows(), { type: 'user', sessionId: id, forkedFrom: { sessionId: ancestor }, message: 'hi' }];

/** Sessions in the order given (the map's order decides which is checked first), over one folder. */
function world(entries, ctxExtra = {}) {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-'));
  const folder = '-Users-demo-app';
  fs.mkdirSync(path.join(projectsDir, folder));
  const activeSessions = new Map();
  const sessions = {};
  for (const [name, key, extra] of entries) {
    sessions[name] = { exited: false, isPlainTerminal: false, projectFolder: folder, knownJsonlFiles: new Set(), ...extra };
    activeSessions.set(key, sessions[name]);
  }
  const rekeyed = [];
  const events = [];
  const removeSink = addSink((channel, args) => events.push([channel, ...args]));
  transitions.init({
    PROJECTS_DIR: projectsDir,
    activeSessions,
    log: { info() {}, debug() {}, error() {} },
    rekeyMcpServer() {},
    rekeySessionLaunch: (...args) => rekeyed.push(args),
    ...ctxExtra,
  });
  return {
    sessions,
    activeSessions,
    rekeyed,
    events,
    folder,
    dir: projectsDir,
    write: (id, ...entries) => fs.writeFileSync(path.join(projectsDir, folder, id + '.jsonl'), entries.map(line).join('')),
    detect: () => transitions.detectSessionTransitions(folder),
    keys: () => [...activeSessions.keys()],
    cleanup: () => {
      removeSink();
      fs.rmSync(projectsDir, { recursive: true, force: true });
    },
  };
}

const waitingFork = (forkFrom, known = []) => ({ forkFrom, pendingLaunch: { forkFrom, spawnedAt: 0 }, knownJsonlFiles: new Set(known) });

// --- The app claims a Claude session's id as soon as it knows it ---

/**
 * The app over one Claude project folder, in a temporary directory. Its own
 * code, cut from main.js and run as written: open-terminal, what happens when a
 * session exits, the adoption from herdr-core, the start of the detector, the
 * pass over a changed folder and resolvePendingLaunches. The detector and the
 * harnesses are the real ones; what is around them is a stub, and an error the
 * app would only log is thrown, unless the test collects them. Nothing here
 * claims an id but that code.
 * It uses nothing outside itself, so that the real-database test can run it
 * under Electron too. `root` is the repository root; `db` is the real database, or none.
 */
function startApp(root, db = null) {
  const fs = require('node:fs');
  /** Names main.js has that a launch here never uses: each fails as a missing one did, if it is used. */
  const notDefined = (...names) =>
    Object.fromEntries(
      names.map((name) => [
        name,
        () => {
          throw new ReferenceError(`${name} is not defined`);
        },
      ]),
    );
  const os = require('node:os');
  const path = require('node:path');
  const P = require(path.join(root, 'testing', 'paths.js'));
  const vm = require('node:vm');
  const transitions = require(P.file('session-transitions'));
  const { addSink, emit } = require(P.file('broadcast'));
  const { encodeProjectPath } = require(P.file('encode-project-path'));
  const { getHarness, DEFAULT_HARNESS } = require(P.file('harnesses'));

  const main = require(path.join(root, 'testing', 'main-startup.js')).startupCode(P);
  const cut = (from, to) => {
    const start = main.indexOf(from);
    const end = main.indexOf(to, start);
    if (start < 0 || end < 0) throw new Error(`main.js has nothing from "${from}" to "${to}"`);
    return main.slice(start, end);
  };
  const code = [
    // The session's PTY, the IDE bridge, the engine and the sessions herdr-core kept (app/session-pty-boot.ts).
    cut("// Follow a session's PTY (app/wire-session-pty.ts)", '\n  return {'),
    cut('// ── The IDE bridge (mcp-bridge.ts, ide-bridge-server.ts) ──', '\n  return {'),
    cut("// A session's PTY, in herdr-core or node-pty", '\n  return {'),
    cut('// The sessions herdr-core kept running (app/hc-adopt.ts)', '\n  return {'),
    // The launch's helpers, through the close of open-terminal's register call (app/launch-boot.ts).
    cut("// The helpers open-terminal uses for a session's launch", '\n  return {'),
    cut('registerOpenTerminal(ipcMain', '\n  }));\n') + '\n  }));\n',
    // Session transitions, the projects watcher and the pending launches (app/watch-boot.ts).
    cut('// Session transitions → session-transitions.js', '\n  return {'),
    cut('// --- fs.watch on projects directory ---', '\n  return {'),
    cut('// Pending launches (app/pending-launch.ts)', '\n  return {'),
  ].join('\n');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-claims-'));
  const projectPath = path.join(dir, 'app');
  const projectsDir = path.join(dir, 'projects');
  const folder = encodeProjectPath(projectPath);
  fs.mkdirSync(projectPath);
  fs.mkdirSync(path.join(projectsDir, folder), { recursive: true });

  const activeSessions = new Map();
  const cached = new Map(); // the sessions with a cached row: id → runtime
  const openCodeRows = new Set(); // the sessions OpenCode has recorded (its database is the user's)
  const rekeyed = [];
  const changes = []; // the events that say a session has a new id
  const removeSink = addSink((channel, args) => {
    if (channel === 'session-forked' || channel === 'session-detected') changes.push([channel, ...args]);
  });
  const rekeySessionLaunch = (...args) => {
    rekeyed.push(args);
    db?.rekeySessionLaunch(...args);
  };
  const newPty = () => ({
    onData() {},
    onExit(fn) {
      this.exit = () => fn({ exitCode: 0 });
    },
    relabel() {},
  });
  const handlers = {};
  let spawnFails = false;
  let onError = (...args) => {
    throw new Error(args.map(String).join(' '));
  };
  let folderChanged = null;
  let flush = null;

  const context = vm.createContext({
    ...require(path.join(root, 'testing', 'main-startup.js')).startupImports(P),
    require: (name) => (name.startsWith('./app/') ? require(P.fromMain(name)) : transitions),
    // Read by the command guard's getter (app/open-terminal-launch.ts); called only with the guard on, which it is not here.
    sessionMcpDir: () => {
      throw new ReferenceError('sessionMcpDir is not defined');
    },
    // Read by open-terminal's getter (app/open-terminal.ts); used only for a window's launch with
    // attached folders, WSL, a plain terminal's environment files or Axiboard's tools, which no launch here has; then by the PTY's output.
    ...notDefined('confirmFolderTrust', 'renewFolderTrust', 'windowsToWslPath', 'bypassLoopbackProxy', 'shellEnvWrapperDir', 'sendTerminalBusy', 'isOwnStatusReport', 'applyStatusReport', 'markBusy', 'markIdle', 'progressBusyState', 'MAX_BUFFER_SIZE', 'terminalFanout'),
    BrowserWindow: { fromWebContents: notDefined('BrowserWindow').BrowserWindow },
    shellEnv: { terminalEnvLaunch: notDefined('shellEnv').shellEnv },
    sessionControlReady: { then: notDefined('sessionControlReady').sessionControlReady },
    path,
    os,
    process,
    console,
    fs: {
      ...fs,
      watch: (_dir, _options, listener) => {
        folderChanged = listener;
        return { on() {} };
      },
    },
    setTimeout: (fn) => {
      flush = fn;
      return 1;
    },
    clearTimeout() {},
    log: { info() {}, debug() {}, warn() {}, error: (...args) => onError(...args) },
    ...require(path.join(root, 'testing', 'claude-account-names.js')).claudeAccountNames({ projectsDir }),
    PROJECTS_DIR: projectsDir,
    DEFAULT_HARNESS,
    activeSessions,
    emit,
    encodeProjectPath,
    readHead: require(P.file('jsonl-scan')).readHead,
    ...require(P.file('session-launch')),
    getHarness: (id) => (id === 'opencode' ? { ...getHarness(id), readLaunchSignals: (sid) => (openCodeRows.has(sid) ? { sessionId: sid } : null) } : getHarness(id)),
    claudeHarness: getHarness(DEFAULT_HARNESS),
    harnessEnabled: () => true,
    refreshFolder() {},
    notifyRendererProjectsChanged() {},
    ipcMain: {
      handle: (name, fn) => {
        handlers[name] = fn;
      },
    },
    mainWindow: {},
    sessionsReady: null,
    appIsQuitting: false,
    hcEngine: null,
    sessionBegan: () => {},
    cleanPtyEnv: {},
    pty: {
      spawn() {
        if (spawnFails) throw new Error('no such shell');
        return newPty();
      },
    },
    effectiveShellProfileId: () => 'test',
    resolveShell: () => ({ id: 'test', path: '/bin/zsh' }),
    isWslShell: () => false,
    shellArgs: (_shell, command) => ['-c', command],
    quoteArgvForShell: (_shell, argv) => argv.join(' '),
    envSourcePrefix: () => '',
    loopbackProxyPrefix: () => '',
    // Without Axiboard's tools: session-tools-launch.test.js has them, and opencode-tools.test.js OpenCode's.
    ...require(P.file('session-mcp-config')),
    CLIS_WITH_TOOLS: new Set(),
    giveTools: () => null,
    endTools() {},
    endSessionTools() {},
    opencodeTools: { plan: () => ({ tools: false, script: null }), started: () => null, discard() {}, adopted() {} },
    // Nothing saved: the command guard is off, as by default (session-tools-env.test.js has it on).
    ...require(P.file('launched-settings')),
    effectiveSettings: () => ({}),
    startMcpServer: async () => ({ port: 1, key: 'k' }),
    closeMcpServer() {},
    detachMcpServer() {},
    rekeyMcpServer() {},
    // No IDE bridge here: a session it kept has nothing to pick up (session-tools.test.js and mcp-bridge.test.js have it).
    adoptMcpServer: () => null,
    reconcileMcpServers: async () => {},
    createTerminalActivity: () => ({}),
    startTerminalActivitySweep() {},
    sessionWindows: { takeOwnership() {}, reattach() {} },
    knowledge: { sessionLaunch: () => ({}), sessionEnded() {} },
    projects: { recordSessionLaunch: (id, launch) => db?.setSessionLaunch(id, launch) },
    getMeta: (id) => db?.getMeta(id) || null,
    getCachedSession: (id) => (cached.has(id) ? { sessionId: id, runtime: cached.get(id) } : null),
    copySessionAssignment: () => false,
    moveSessionAssignment() {},
    rekeyPlanLinks() {},
    rekeySessionLaunch,
    dbModule: { rekeyScheduleSession() {}, rekeySessionLaunch },
  });
  context.state = context; // what changes while the app runs is read and written as main.ts's state
  vm.runInContext(
    code,
    Object.assign(context, {
      activity: {
        get scheduling() {
          return context.projects;
        },
      },
    }),
  );
  // What main.js takes from its app/ modules is a const, not a property of the context.
  for (const name of ['resolvePendingLaunches', 'pendingLaunchTags', 'adoptHcSessions']) context[name] = vm.runInContext(name, context);
  context.startProjectsWatcher();

  const app = {
    context,
    activeSessions,
    openCodeRows,
    rekeyed,
    changes,
    projectPath,
    /** Start a session, as the launcher does (a call without an event). */
    open: (id, options = {}, isNew = true) => handlers['open-terminal'](null, id, projectPath, isNew, options),
    resume: (id, runtime = 'claude') => {
      cached.set(id, runtime);
      return app.open(id, {}, false);
    },
    /** Pick up what herdr-core kept running: one set of labels for each session. */
    adopt: (...kept) => app.adoptRecords(kept.map(app.record)),
    record: (labels) => ({ cwd: projectPath, labels: { kind: 'cli', projectPath, ...labels } }),
    /** The same, from whole records. `during[sid]` runs while that session's adoption waits for herdr-core; if it throws, the adoption fails. */
    async adoptRecords(records, during = {}) {
      context.hcEngine = {
        list: async () => records,
        async adopt(record) {
          await Promise.resolve();
          during[record.labels.sid]?.();
          return newPty();
        },
      };
      await context.adoptHcSessions();
      context.hcEngine = null;
    },
    /** From now on, the errors the app logs go in the list returned here. */
    collectErrors() {
      const errors = [];
      onError = (...args) => errors.push(args);
      return errors;
    },
    failToSpawn: (fails) => {
      spawnFails = fails;
    },
    exit: (id) => activeSessions.get(id).pty.exit(),
    write(name, ...entries) {
      const file = path.join(projectsDir, folder, name + '.jsonl');
      fs.writeFileSync(file, entries.map((entry) => JSON.stringify(entry) + '\n').join(''));
      return file;
    },
    /** The folder changed, and the wait after the last change is over. */
    pass() {
      folderChanged('change', path.join(folder, 'some.jsonl'));
      flush();
    },
    claimed: (id) => transitions.isSessionIdClaimed(id),
    close() {
      removeSink();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
  return app;
}

const DESKTOP = path.join(__dirname, '..', '..');

/** S makes a new transcript, N, inside its own CLI: what is in each file. */
const CHANGES_OF_ID = {
  '/branch': { N: branchOf('N', 'S') },
  'an accepted plan': {
    S: [{ type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' }],
    N: [{ type: 'user', slug: 'calm-river', planContent: 'the plan', sessionId: 'N' }],
  },
};

module.exports = { line, modeRows, snapshotRows, appFork, branchOf, forkOfBranched, world, waitingFork, startApp, DESKTOP, CHANGES_OF_ID };
