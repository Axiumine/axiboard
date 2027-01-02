// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start of the app in the world of test/helpers/session-tools-world.js.

/**
 * The `start` of createWorld's world, which starts the app. Like createWorld, it
 * uses nothing outside itself and what it is given, because it runs under Electron.
 */
function createStart({ assert, fs, os, path, vm, inspect, root, home, P, load, db, projects, sessionCache, broadcast, harnesses, shells, shellEnv, bridge, knowledge, hc, buildPtyEnv, bypassLoopbackProxy, fakeCore, code, at, folders, projectsDir, fakeCli, within, until, running, world }) {
  /**
   * Start the app. `engine` is 'inside', 'hc' or 'missing' (herdr-core is not
   * there). `onCall` is the fake core's. `inherited` is in the environment the
   * app starts with. `hold` keeps the sessions herdr-core kept from being listed
   * until app.release(). `ready: false` does not wait for the start. `platform`
   * is what the app's own code sees, and not its modules.
   */
  async function start({ engine = 'inside', onCall = () => false, inherited = {}, shell = '/bin/sh', hold = false, ready = true, platform = process.platform } = {}) {
    const handlers = {};
    const listeners = {};
    const removers = [];
    const released = Promise.withResolvers();
    if (!hold) released.resolve();
    let whenReady = null;
    let folderChanged = null;
    let flush = null;
    const quiet = () => {};
    const log = {};
    const app = {
      handlers,
      hooks: {},
      activeSessions: new Map(),
      events: [],
      logged: [],
      errors: [],
      results: [],
      started: [], // what each terminal was started with
      inputs: [], // what each CLI's arguments were made from
      sent: [], // what only the main window gets: the replay of a session that is reattached
      release: released.resolve,
    };
    for (const level of ['info', 'warn', 'debug', 'error']) {
      log[level] = (...args) => {
        app.logged.push(args.map((arg) => (typeof arg === 'string' ? arg : inspect(arg, { depth: 5 }))).join(' '));
        if (level === 'error') app.errors.push(args.map(String).join(' '));
      };
    }

    // The label changes stay in herdr-core, as the terminals do.
    const core = fakeCore({
      terminals: world.terminals,
      firstChannel: 5 + world.terminals.length,
      onCall(msg, tools) {
        if (msg.method === 'terminal.run') app.started.push({ file: msg.params.argv[0], args: msg.params.argv.slice(1), cwd: msg.params.cwd, env: msg.params.env, labels: msg.params.labels });
        if (onCall(msg, tools)) return true;
        if (msg.method === 'terminal.label') {
          // One that has gone (a test cleared the list) is not found, as in herdr-core: nothing to change.
          const terminal = world.terminals.find((t) => t.address === msg.params.terminal);
          if (!terminal) {
            tools.fail('not_found', `no terminal ${msg.params.terminal}`);
            return true;
          }
          for (const [key, value] of Object.entries(msg.params.labels)) {
            if (value === '') delete terminal.labels[key];
            else terminal.labels[key] = value;
          }
        }
        return false;
      },
    });
    app.core = core;

    function insidePty(file, args, options) {
      const terminal = {
        file,
        args,
        options,
        pid: 1,
        kills: 0,
        data: quiet,
        onData(fn) {
          terminal.data = fn;
        },
        onExit(fn) {
          terminal.exit = (info = { exitCode: 0, signal: undefined }) => fn(info);
        },
        kill() {
          terminal.kills += 1;
        },
      };
      return terminal;
    }

    const getHarness = (id) => {
      const harness = harnesses.getHarness(id);
      return {
        ...harness,
        binary: fakeCli,
        buildLaunchArgs(input) {
          app.inputs.push(structuredClone(input));
          app.hooks.args?.();
          return harness.buildLaunchArgs(input);
        },
      };
    };

    sessionCache.init({ PROJECTS_DIR: projectsDir, activeSessions: app.activeSessions, log, db });
    projects.init({ db, log, buildProjectsFromCache: sessionCache.buildProjectsFromCache });
    removers.push(
      broadcast.addSink((...event) => {
        app.events.push(event);
        app.onEvent?.(...event);
      }),
    );
    const context = vm.createContext({
      ...require(path.join(root, 'testing', 'main-startup.js')).startupImports(P),
      ...require(path.join(root, 'testing', 'main-startup.js')).quietLaterWires(),
      ...require(P.file('src/common/unknown-values')), // The readers of untyped values main.ts imports.
      URL,
      bypassLoopbackProxy,
      SettingsModel: require(P.file('public/settings-model.js')),
      sidebarWindow: { close() {}, followMainWindow() {}, isSidebarWindow: () => false, openHandler: () => null, adopt() {} },
      windowTheme: { apply() {}, track() {}, options: () => ({}) },
      require: (name) => (name.startsWith('.') ? require(P.fromMain(name)) : require(name)),
      path,
      os,
      process: Object.create(process, { platform: { value: platform } }),
      console: { log: quiet, error: quiet },
      log,
      // Read by wireSessionPty's getter on each chunk (app/wire-session-pty.ts); called only for a plain terminal's prompt marks, which no session has here.
      sendTerminalBusy: () => {
        throw new ReferenceError('sendTerminalBusy is not defined');
      },
      fs: {
        ...fs,
        watch: (_dir, _options, listener) => {
          folderChanged = listener;
          return { on: quiet, close: quiet };
        },
      },
      setTimeout: (fn, ms) => {
        if (ms === 500) flush = fn;
        return { unref: quiet };
      },
      clearTimeout: quiet,
      ipcMain: {
        handle: (name, fn) => {
          handlers[name] = fn;
        },
        on: quiet,
      },
      getHandler: (name) => ({ fn: handlers[name] }),
      places: {},
      agentSends: {},
      sessionNotices: { snapshot: () => ({ ready: [] }), lookedAt: (looking) => looking },
      isLooking: () => false,
      listPendingDiffs: () => [],
      app: {
        getVersion: () => '1.2.3',
        getPath: (name) => at(name === 'userData' ? 'user data' : name),
        whenReady: () => ({
          then: (fn) => {
            whenReady = fn;
          },
        }),
        on: (name, fn) => {
          listeners[name] = fn;
        },
        quit: () => app.beginQuit(),
      },
      ...db,
      dbModule: db,
      buildProjectsFromCache: sessionCache.buildProjectsFromCache,
      projects: {
        ...projects,
        envFilesFor: async (...args) => {
          await app.hooks.envFiles?.();
          return projects.envFilesFor(...args);
        },
      },
      ...broadcast,
      addSink: (sink) => {
        removers.push(broadcast.addSink(sink));
      },
      ...load('resolve-effective-settings'),
      ...load('cli-state'),
      ...load('session-launch'),
      ...load('session-states'),
      ...load('transcript-reader'),
      ...load('remote-launch'),
      ...load('encode-project-path'),
      ...load('jsonl-scan'),
      ...load('session-control-tokens'),
      ...load('session-control-mcp'),
      ...load('session-control'),
      ...load('session-mcp-config'),
      ...load('launched-settings'),
      ...load('opencode-tools'),
      createMcpHttpServer: (deps) => (app.server = load('session-control-mcp').createMcpHttpServer(deps)),
      ...load('squad-store'),
      ...load('squad-delivery'),
      newMessageId: load('opencode-sessions').newMessageId,
      transcripts: {},
      ...require(path.join(root, 'testing', 'activity-stubs.js')).activityContext(load, quiet),
      getHarness,
      claudeHarness: getHarness('claude'),
      DEFAULT_HARNESS: harnesses.DEFAULT_HARNESS,
      progressBusyState: harnesses.progressBusyState,
      ...require(path.join(root, 'testing', 'claude-account-names.js')).claudeAccountNames({ home, projectsDir }),
      PROJECTS_DIR: projectsDir,
      MAX_BUFFER_SIZE: 1 << 20,
      activeSessions: app.activeSessions,
      // The shells
      ...shells,
      resolveShell: () => ({ id: 'test', path: shell }),
      effectiveShellProfileId: () => 'test',
      quoteArgvForShell: (...args) => {
        app.hooks.command?.();
        return shells.quoteArgvForShell(...args);
      },
      shellEnv,
      shellEnvWrapperDir: () => shellEnv.ensureWrappers(at('shell-env')),
      cleanPtyEnv: buildPtyEnv({ HOME: home, ZDOTDIR: home, PATH: '/usr/bin:/bin', LANG: 'C', ...inherited }),
      // The IDE servers and the code graph
      ...bridge,
      async startMcpServer(...args) {
        app.hooks.ideFails?.();
        const server = await bridge.startMcpServer(...args);
        await app.hooks.ide?.();
        return server;
      },
      shutdownAllMcp: bridge.shutdownAll,
      // A start of the app has its own mcp-bridge state; the bridge is the world's.
      initIdeBridge: (setup) => {
        bridge.resetForTests();
        // The IDE servers of each world start at ports of their own, below the ones the system gives to whoever asks for
        // any one: a port a session let go is then not handed to another world, where the tests would find it open.
        return bridge.initIdeBridge({ ...setup, dataDir: at('ide bridge'), spawnBridge: world.spawnIdeBridge, basePort: () => 1_024 + (process.pid % 1_400) * 20 });
      },
      knowledge: {
        sessionLaunch(...args) {
          app.hooks.graph?.();
          return knowledge.sessionLaunch(...args);
        },
        sessionEnded: (projectId) => app.hooks.ended?.(projectId),
        startWatching: quiet,
        stopWatching: quiet,
      },
      // Claude Code's answers for a folder, in the temporary home's config
      claudeTrust: load('claude-trust'),
      // The terminals
      pty: {
        spawn(file, args, options) {
          app.started.push(structuredClone({ file, args, cwd: options.cwd, env: options.env }));
          return insidePty(file, args, options);
        },
      },
      hcEngine: null,
      sessionBegan: () => {},
      terminalEngineStatus: null,
      hcSessionName: () => 'test',
      locateHc: () => (engine === 'hc' ? { path: at('no-such-program'), version: '0', source: 'test' } : null),
      async createHcEngine() {
        app.engine = await hc.createHcEngine({ connect: core.connect, log });
        await released.promise;
        return app.engine;
      },
      createTerminalActivity: () => ({ feedData: () => null }),
      startTerminalActivitySweep: quiet,
      terminalFanout: { feed: quiet },
      // The windows, and what has nothing to do with a launch
      mainWindow: null,
      BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
      confirmFolderTrust: async () => {
        await app.hooks.trust?.();
      },
      renewFolderTrust: async () => {},
      createWindow() {
        context.mainWindow = {
          isDestroyed: () => false,
          on: (name, fn) => {
            listeners[`window ${name}`] = fn;
          },
          webContents: { id: 1, isDestroyed: () => false, send: (...args) => app.sent.push(args) },
        };
        context.mainWindow.on('closed', () =>
          context.mainWindowClosed({
            ...context,
            stoppedSessions: vm.runInContext('stoppedSessions', context),
            setMainWindow: (win) => {
              context.mainWindow = win;
            },
          }),
        );
      },
      sessionWindows: load('session-windows').createSessionWindows({
        getMainWindow: () => context.mainWindow,
        activeSessions: app.activeSessions,
        emit: broadcast.emit,
        log,
        createPageWindow: quiet,
        bringForward: quiet,
        sessionNotices: { clientClosed: quiet },
      }),
      toolWindows: new Map(),
      projectWindows: new Map(),
      compareWindows: [],
      fileWindows: [],
      changesWindows: new Map(),
      viewerFileWindows: [],
      webWindows: new Map(),
      commandsWindows: new Map(),
      freezeOpenWindows: quiet,
      showWindow: quiet,
      notifyRendererProjectsChanged: quiet,
      harnessEnabled: () => true,
      refreshFolder: quiet,
      protocol: { handle: quiet },
      PREVIEW_SCHEME: 'preview',
      handlePreviewAssetRequest: quiet,
      webPage: { setupWebPages: quiet },
      electronSession: {},
      shell: {},
      clipboard: {},
      Menu: {},
      buildMenu: quiet,
      openLaunchFiles: quiet,
      initializeHiddenProjectTimestamps: quiet,
      startHarnessWatchers: quiet,
      ...require(P.file('src/main/app/steps.ts')),
      watchPages: quiet,
      scheduleClock: { start: quiet, stop: quiet },
      mergeQueue: { start: quiet, stop: quiet },
      importLegacySchedules: quiet,
      sweepCodeGraphsLater: quiet,
      remoteAccessSettings: () => ({ enabled: false }),
      searchFtsRecreated: false,
      appUpdates: { start: quiet },
      factory: { start: quiet, stop: quiet },
      stopsWithTheApp: (session) => !session.exited && !session.pty?.detach,
      unsavedClose: { mayQuit: () => true, hold: quiet },
      appIsQuitting: false,
      remoteTunnels: { stop: quiet },
      voice: { speech: { dispose: quiet }, listening: { start: quiet, dispose: quiet }, leaving: { begin: quiet } },
      remoteServer: {
        stop() {
          app.hooks.quitting?.();
        },
      },
      cbmClient: { stop: quiet },
      lspManager: { stopAll: quiet },
      taskManager: { shutdown: quiet },
      installerRunner: { stopAll: quiet },
      stopUsage: quiet,
      sessionsReady: Promise.resolve(),
      processMonitor: {
        stopTree: async (_pid, stop) => {
          await stop();
          return { ok: true };
        },
      },
    });
    context.state = context; // what changes while the app runs is read and written as main.ts's state
    context.make = context; // and the factories main.ts hands to the session tools are these globals
    context.host = context.steps = context.background = context; // and what app/lifecycle-boot.ts hands its lists of steps
    // What the window's close does (app/main-window.ts), cut from the file and run as written: the module
    // required here would be measured as tsx compiles it, over what the app's own scenarios measure of it.
    const closing = P.code('src/main/app/main-window.ts');
    vm.runInContext(closing.slice(closing.indexOf('function stopWindowSessions'), closing.indexOf('function holdOnClose')), context);
    vm.runInContext(code, context);
    const read = (name) => vm.runInContext(name, context);
    // What main.js takes from its app/ modules is a const, not a property of the context.
    for (const name of ['resolvePendingLaunches', 'sessionTools', 'maintenance']) context[name] = read(name);
    const { spawnSessionPty } = context;
    context.spawnSessionPty = (...args) => {
      app.hooks.spawn?.(...args);
      const terminal = spawnSessionPty(...args);
      // As hc-engine.js sends them: those without a value are left out.
      if (engine !== 'hc') app.started.at(-1).labels = world.plain(args[3]);
      return terminal;
    };

    /** A session has its terminal in herdr-core, when it runs there. */
    async function launched(id) {
      const terminal = app.activeSessions.get(id)?.pty;
      if (app.engine && terminal) await until(() => terminal.channel !== null || terminal._exited, `${id} is started or failed`);
    }

    Object.assign(app, {
      context,
      read,
      tokens: read('sessionTools.tokens'),
      /** Start a session as the window does. */
      async open(id, { folder = folders.app, isNew = true, ...options } = {}) {
        const result = await within(handlers['open-terminal']({ sender: null }, id, folder, isNew, options), `the launch of ${id}`);
        app.results.push(result);
        await launched(id);
        return result;
      },
      /** The same, and what its CLI gets. */
      async cli(id, options) {
        const result = await app.open(id, options);
        assert.equal(result.ok, true, result.error);
        return world.runCli(app.started.at(-1));
      },
      /** Start a session as a phone does. Resolves its id. */
      async phone(spec) {
        const result = await within(handlers['launch-session'](null, { projectPath: folders.app, ...spec }), 'the launch from a phone');
        app.results.push(result);
        assert.equal(result.error, undefined);
        await launched(result.sessionId);
        return result.sessionId;
      },
      sessionOf: (id) => app.activeSessions.get(id),
      ptyOf: (id) => app.activeSessions.get(id).pty,
      /** A session's program ends. */
      async exit(id) {
        const terminal = app.ptyOf(id);
        if (!terminal.address) {
          terminal.exit();
          return;
        }
        await app.endTerminal(terminal.address);
      },
      async endTerminal(address) {
        world.terminals.splice(
          world.terminals.findIndex((terminal) => terminal.address === address),
          1,
        );
        const session = [...app.activeSessions.values()].find(({ pty }) => pty.address === address);
        core.end(address, { reason: 'exited', exit_code: 0, signal: null });
        if (session) await until(() => session.exited, 'the session ends');
      },
      /** The project folder changed, and the wait after the last change is over. */
      look(folder) {
        folderChanged('change', path.join(folder, 'x.jsonl'));
        flush();
      },
      /** A session's id changes: `how` writes what Claude does then. */
      changeId(id, newId, how = world.branch) {
        app.look(how(newId, id));
        assert.equal(app.activeSessions.has(newId) && !app.activeSessions.has(id), true, `${id} → ${newId}`);
      },
      closeWindow() {
        listeners['window closed']();
      },
      /** As Electron does it: the window is closed, then the app hears that none is left. `between` comes between them. */
      closeLastWindow(between = () => {}) {
        listeners['window closed']();
        between();
        listeners['window-all-closed']();
      },
      quits: 0, // how often a quit began
      /** A quit begins: what the app does before anything else of it. */
      beginQuit() {
        app.quits += 1;
        listeners['before-quit']({ preventDefault() {} });
      },
      reopenWindow() {
        context.createWindow();
      },
      /** What the app shows, returns, writes in its log, or gives to herdr-core as a name. Not what only the CLI gets. */
      shown: () =>
        inspect([app.events, app.logged, app.results, app.inputs, app.started.map(({ file, args, cwd, labels }) => [file, args, cwd, labels]), world.terminals, [...db.getAllMeta()], load('session-states').sessionStates(app.activeSessions), sessionCache.buildProjectsFromCache(true)], {
          depth: 12,
          maxArrayLength: null,
          maxStringLength: null,
        }),
      /** What leaves the main process, for the windows, the phones, the CLIs and the log. Not the labels or the database. */
      shared: () =>
        inspect([app.events, app.logged, app.results, app.sent, app.inputs, app.started.map(({ file, args, cwd, env }) => [file, args, cwd, env]), load('session-states').sessionStates(app.activeSessions), sessionCache.buildProjectsFromCache(true), projects.buildProjectTree(true)], {
          depth: 12,
          maxArrayLength: null,
          maxStringLength: null,
        }),
      async quit() {
        app.beginQuit();
        await app.crash();
      },
      /** The app is gone, without a word. What runs in herdr-core goes on. */
      async crash() {
        running.delete(app);
        released.resolve();
        await within(app.read('sessionControlReady'), 'the end of the start');
        app.engine?.close();
        for (const remove of removers.splice(0)) remove();
        await within(app.server.stop(), 'the server stops');
        bridge.shutdownAll();
      },
    });
    running.add(app);
    whenReady();
    if (ready) await within(read('sessionControlReady'), 'the server starts');
    return app;
  }

  return start;
}

module.exports = { createStart };
