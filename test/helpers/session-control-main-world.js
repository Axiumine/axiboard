// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The whole app for the tools over the real database, under Electron (test/session-control-main*.test.js).
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DESKTOP } = require('./session-control-main-app');

// --- The connected core, over the real database ---

/**
 * The app's code for the tools, with its launches, its stops and what comes
 * from a session's terminal, cut from main.js and run as written. The database,
 * the projects, the session cache, the events, the handlers, the CLIs, the link
 * check and the server are the real ones, in temporary folders. Only the
 * terminals are fakes: `ptys` has them, in order. It uses nothing outside
 * itself, because it runs under Electron.
 */
async function startWholeApp(root, home) {
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const path = require('node:path');
  const P = require(path.join(root, 'testing', 'paths.js'));
  const vm = require('node:vm');
  const load = (name) => require(P.file(name));
  const db = load('db');
  const projects = load('projects');
  const sessionCache = load('session-cache');
  const registry = load('ipc-registry');
  const broadcast = load('broadcast');
  const harnesses = load('harnesses');
  const transcripts = load('transcript-reads').createTranscriptReads();
  const shells = load('shell-profiles');

  const main = require(path.join(root, 'testing', 'main-startup.js')).startupCode(P);
  const cut = (from, to) => {
    const start = main.indexOf(from);
    const end = main.indexOf(to, start);
    if (start < 0 || end < 0) throw new Error(`main.js has nothing from "${from}" to "${to}"`);
    return main.slice(start, end);
  };
  // A call of main.js that registers handlers, from its first line to its close.
  const registerCall = (from, close = '\n});\n') => {
    const start = main.indexOf(from);
    const end = main.indexOf(close, start);
    if (start < 0 || end < 0) throw new Error(`main.js has no call from "${from}"`);
    return main.slice(start, end + close.length);
  };

  // Two projects, each with a folder outside its root, and one folder in none.
  const folders = Object.fromEntries(['app', 'app-api', 'other', 'loose'].map((name) => [name, path.join(home, name)]));
  for (const folder of Object.values(folders)) fs.mkdirSync(folder);
  const now = '2025-01-01T00:00:00Z';
  db.insertProject({ id: 'p1', name: 'App', slug: 'app', root: folders.app, created: now, modified: now });
  db.insertProject({ id: 'p2', name: 'Other', slug: 'other', root: folders.other, created: now, modified: now });
  db.upsertProjectFolder({ projectId: 'p1', path: folders['app-api'], mode: 'in-place' });
  db.insertTrack({ id: 't1', projectId: 'p1', name: 'Api', cwd: folders['app-api'], created: now });

  const activeSessions = new Map();
  const ptys = [];
  const errors = [];
  const quiet = () => {};
  const log = {
    info: quiet,
    warn: quiet,
    debug: quiet,
    error: (...args) => {
      errors.push(args);
    },
  };
  const projectsDir = harnesses.getHarness('claude').sessionsRoot();
  assert.ok(projectsDir.startsWith(home), 'the CLIs look in the temporary home folder');
  fs.mkdirSync(projectsDir, { recursive: true });
  sessionCache.init({ PROJECTS_DIR: projectsDir, activeSessions, log, db });
  const { buildProjectsFromCache } = sessionCache;
  projects.init({ db, log, buildProjectsFromCache });

  const ipcMain = { handle() {}, on() {} };
  registry.install(ipcMain);
  const captured = {};
  const context = vm.createContext({
    ...require(path.join(root, 'testing', 'main-startup.js')).startupImports(P),
    ...require(path.join(root, 'testing', 'main-startup.js')).quietLaterWires(),
    ...require(P.file('src/common/unknown-values')), // The readers of untyped values main.ts imports.
    URL,
    SettingsModel: load('public/settings-model'),
    sidebarWindow: { close() {}, followMainWindow() {}, isSidebarWindow: () => false, openHandler: () => null, adopt() {} },
    windowTheme: { apply() {}, track() {}, options: () => ({}) },
    require: (name) => (name.startsWith('.') ? require(P.fromMain(name)) : require(name)),
    path,
    fs,
    os: require('node:os'),
    process,
    console,
    log,
    ipcMain,
    activeSessions,
    userNotifications: { send: (...sent) => ({ sent }) },
    agentSends: { targets: () => ['devices of Send'] },
    // Read by wireSessionPty's getter on each chunk (app/wire-session-pty.ts); called only for a plain terminal's prompt marks, which no session has here.
    sendTerminalBusy: () => {
      throw new ReferenceError('sendTerminalBusy is not defined');
    },
    app: { getVersion: () => '1.2.3', getPath: () => path.join(home, 'user-data') },
    ...db,
    dbModule: db,
    projects,
    buildProjectsFromCache,
    ...broadcast,
    getHandler: registry.getHandler,
    places: {},
    taskManager: {},
    sessionNotices: { snapshot: () => ({ ready: [] }), lookedAt: (looking) => looking },
    isLooking: () => false,
    listPendingDiffs: () => [],
    ...load('resolve-effective-settings'),
    ...load('cli-state'),
    ...load('session-launch'),
    ...load('session-states'),
    ...load('transcript-reader'),
    transcripts,
    ...load('remote-launch'),
    ...load('encode-project-path'),
    ...load('jsonl-scan'),
    ...load('session-control-tokens'),
    ...load('session-control-mcp'),
    ...load('session-control'),
    ...load('session-mcp-config'),
    ...load('launched-settings'),
    ...load('opencode-tools'),
    ...load('squad-store'),
    ...load('squad-delivery'),
    newMessageId: load('opencode-sessions').newMessageId,
    ...require(path.join(root, 'testing', 'activity-stubs.js')).activityContext(load, quiet),
    createSessionControl(deps) {
      captured.deps = deps;
      return load('session-control').createSessionControl(deps);
    },
    createMcpHttpServer: (deps) => (captured.server = load('session-control-mcp').createMcpHttpServer(deps)),
    getHarness: harnesses.getHarness,
    DEFAULT_HARNESS: harnesses.DEFAULT_HARNESS,
    progressBusyState: harnesses.progressBusyState,
    PROJECTS_DIR: projectsDir,
    MAX_BUFFER_SIZE: 1 << 20,
    ...require(path.join(root, 'testing', 'claude-account-names.js')).claudeAccountNames(),
    isWslShell: shells.isWslShell,
    shellArgs: shells.shellArgs,
    quoteArgvForShell: shells.quoteArgvForShell,
    envSourcePrefix: shells.envSourcePrefix,
    loopbackProxyPrefix: shells.loopbackProxyPrefix,
    resolveShell: () => ({ id: 'test', path: '/bin/zsh' }),
    effectiveShellProfileId: () => 'test',
    claimSessionId: quiet,
    notifyRendererProjectsChanged: quiet,
    closeMcpServer: quiet,
    detachMcpServer: quiet,
    // No IDE bridge: a kept session has no IDE server to pick up.
    adoptMcpServer: () => null,
    // Read by open-terminal's getter (app/open-terminal.ts); used only for a window's launch with attached
    // folders, WSL, a plain terminal's environment files, the IDE server or a proxy left to the environment,
    // which no launch here has: each fails as a missing one did, if it is used.
    ...Object.fromEntries(
      ['confirmFolderTrust', 'windowsToWslPath', 'bypassLoopbackProxy', 'shellEnvWrapperDir', 'startMcpServer'].map((name) => [
        name,
        () => {
          throw new ReferenceError(`${name} is not defined`);
        },
      ]),
    ),
    BrowserWindow: {
      fromWebContents: () => {
        throw new ReferenceError('BrowserWindow is not defined');
      },
    },
    // A session another one starts renews the trust of its project's folders; these have none.
    renewFolderTrust: async () => {},
    shellEnv: {
      terminalEnvLaunch: () => {
        throw new ReferenceError('shellEnv is not defined');
      },
    },
    createTerminalActivity: () => ({ feedData: () => null }),
    startTerminalActivitySweep: quiet,
    terminalFanout: { feed: quiet },
    sessionWindows: { takeOwnership: quiet, reattach: quiet, windowFor: () => null },
    knowledge: { sessionLaunch: () => ({}), sessionEnded: quiet },
    createProjectWorktree: async (...args) => ({ error: 'This app makes no worktrees.', args }),
    claudeTrust: load('claude-trust'),
    sessionsReady: Promise.resolve(),
    mainWindow: {},
    appIsQuitting: false,
    hcEngine: null,
    sessionBegan: () => {},
    cleanPtyEnv: {},
    pty: {
      spawn(file, args, options) {
        const terminal = {
          file,
          args,
          options,
          kills: 0,
          onData(fn) {
            terminal.write = fn;
          },
          onExit(fn) {
            terminal.exit = () => fn({ exitCode: 0, signal: 1 });
          },
          kill() {
            terminal.kills += 1;
          },
        };
        ptys.push(terminal);
        return terminal;
      },
    },
  });
  context.state = context; // what changes while the app runs is read and written as main.ts's state
  context.make = context; // and the factories main.ts hands to the session tools are these globals
  context.host = context; // and what app/session-boot.ts is handed is all of them
  vm.runInContext(
    [
      // As globals of the app, where a test reads them and puts a spy.
      cut('const { disabledHarnessIds, harnessEnabled, effectiveSettings } = createSettingsReads(', '\n').replace(/^const /, 'var '),
      // stop-session and launch-session, in ipc/sessions.ts: main.js's cut registers them.
      registerCall('registerSessionsIpc(ipcMain, {'),
      // The session's PTY, the IDE bridge, the engine and the sessions herdr-core kept (app/session-pty-boot.ts).
      cut("// Follow a session's PTY (app/wire-session-pty.ts)", '\n  return {'),
      cut('// ── The IDE bridge (mcp-bridge.ts, ide-bridge-server.ts) ──', '\n  return {'),
      cut("// A session's PTY, in herdr-core or node-pty", '\n  return {'),
      cut('// The sessions herdr-core kept running (app/hc-adopt.ts)', '\n  return {'),
      // The launch's helpers, through the close of open-terminal's register call (app/launch-boot.ts).
      cut("// The helpers open-terminal uses for a session's launch", '\n  return {'),
      cut('registerOpenTerminal(ipcMain', '\n  }));\n') + '\n  }));\n',
      // The launcher and Axiboard's tools for sessions (app/session-boot.ts).
      cut('function agentStartCheck(', 'export function bootLauncher('),
      cut('const sessionLauncher = createSessionLauncher({', '\n  return {'),
      cut('function sessionMcpDir() {', 'function bootSessionTools(').replace(/\nexport $/, '\n'),
      cut("// --- Axiboard's tools for sessions (app/session-control-wiring.ts) ---", '\n  return {'),
      cut('/** At the quit: the sessions', '\n  return {'),
    ].join('\n'),
    context,
  );

  const read = (name) => vm.runInContext(name, context);
  const app = {
    db,
    projects,
    folders,
    activeSessions,
    ptys,
    errors,
    context,
    read,
    log,
    buildProjectsFromCache,
    deps: captured.deps,
    control: read('sessionControl'),
    tokens: read('sessionTools.tokens'),
    server: captured.server,
    emit: broadcast.emit,
    sessionStates: () => load('session-states').sessionStates(activeSessions),
    /** Open a session as the user does, and give it a token. */
    async open(id, folder = folders.app, options = {}) {
      const result = await registry.getHandler('open-terminal').fn({ sender: null }, id, folder, true, { mcpEmulation: false, unattended: true, ...options });
      assert.equal(result.ok, true, result.error);
      return app.tokens.issue(id);
    },
    /** A session's title says it works, or that it is done. */
    work: (id) => {
      app.ptyOf(id).write('\x1b]0;⠂ Working\x07');
    },
    rest: (id) => {
      app.ptyOf(id).write('\x1b]0;✳ Done\x07');
    },
    ptyOf: (id) => activeSessions.get(id).pty,
    transcripts,
    /** A session's row in the index, with a transcript unless `messages` is null. */
    index(sessionId, folder, messages, row = {}) {
      const sessionFile = path.join(home, `${sessionId}.jsonl`);
      if (messages) {
        fs.writeFileSync(
          sessionFile,
          messages
            .map(
              ([role, content], i) =>
                JSON.stringify({
                  type: role,
                  sessionId,
                  uuid: `${sessionId}-${i}`,
                  message: { role, content, ...(role === 'assistant' && { id: `m${i}` }) },
                }) + '\n',
            )
            .join(''),
        );
      }
      db.upsertCachedSessions([
        {
          sessionId,
          folder: path.basename(folder),
          projectPath: folder,
          summary: `Summary of ${sessionId}`,
          firstPrompt: 'Hello',
          created: now,
          modified: now,
          messageCount: 1,
          runtime: 'claude',
          sessionFile,
          ...row,
        },
      ]);
    },
    async use(token, name, args = {}, { signal } = {}) {
      const response = await fetch(app.server.url(), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args } }),
        signal,
      });
      if (response.status !== 200) return { status: response.status };
      const { result } = await response.json();
      const text = result.content[0].text;
      return result.isError ? { error: text } : { value: JSON.parse(text) };
    },
    async start() {
      await read('sessionTools.server.start()');
      assert.notEqual(app.server.url(), '', String(errors));
    },
    async close() {
      transcripts.close();
      await app.server.stop();
      db.closeDb();
    },
  };
  return app;
}

/** Run `body` under Electron with the whole app, in a temporary home and data folder: how the process ended. */
function spawnWholeApp(body) {
  // Its real path: a launch refuses folders that go through a link.
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-control-')));
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', HOME: home, USERPROFILE: home, AXIBOARD_DATA_DIR: path.join(dir, 'data') };
  // CLAUDE_CONFIG_DIR too: Claude Code's config must be the temporary home's.
  for (const name of ['CODEX_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CONFIG_HOME', 'OPENCODE_DB', 'CLAUDE_CONFIG_DIR']) delete env[name];
  try {
    return spawnSync(
      require('electron'),
      [
        '-e',
        `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const path = require('node:path');
      const plain = value => JSON.parse(JSON.stringify(value));
      const NOT_OPEN = 'This session is not open in Axiboard. Open it there to use these tools.';
      const TOOLS_OFF = "Axiboard's tools are turned off for this folder.";
      const FAILED = 'Axiboard could not complete this call.';
      ${startWholeApp}
      (async () => {
        const app = await startWholeApp(${JSON.stringify(DESKTOP)}, ${JSON.stringify(home)});
        const { db, deps, folders } = app;
        try {
          ${body}
        } finally { await app.close(); }
        process.stdout.write('finished');
      })().catch((err) => { console.error(err); process.exitCode = 1; });
    `,
      ],
      { cwd: DESKTOP, env, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { spawnWholeApp };
