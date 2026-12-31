// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app under Electron, with all its real parts, in which test/session-tools*.test.js and the tests of a
// session's launch and exit run their scenarios, in a home and a data folder of its own. The code is main.js's
// own, cut from the file and run as written, over the real database, projects, settings, launcher, core, MCP
// server, IDE servers, detector of id changes, session windows, code graph service, harnesses, shells and
// herdr-core engine. The only fakes are the terminals, the herdr-core program (the fake core of
// hc-engine.test.js), the windows, what has nothing to do with a launch, and the CLIs: a small script, always
// called by its full path, so that no real CLI can ever start.
const { createStart } = require('./session-tools-start');
const { spawnEnv } = require('../../testing/spawn-env');
const { test: plainTest } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DESKTOP = path.join(__dirname, '..', '..');
const onPosix = { skip: process.platform === 'win32' && 'it needs /bin/sh' };
// What a scenario of session-tools.test.js calls by name: the lines of its script that bring each module's exports in.
const requireByName = (file) => `const { ${Object.keys(require(file)).join(', ')} } = require(${JSON.stringify(file)});`;
const PARTS = ['session-tools-cases.js', 'session-tools-steps.js'].map((file) => requireByName(path.join(__dirname, file))).join('\n');

const hcTest = fs.readFileSync(path.join(__dirname, '..', '..', 'testing', 'hc-fake-core.js'), 'utf8');
const fakeCoreCode = hcTest.slice(hcTest.indexOf('function fakeCore('), hcTest.indexOf('const quiet = '));
if (!fakeCoreCode) throw new Error('testing/hc-fake-core.js has the fake core');

/**
 * Everything that stays when the app closes, and `start`, which starts it. It
 * uses nothing outside itself, because it runs under Electron.
 */
function createWorld(root, base, coreCode) {
  const assert = require('node:assert/strict');
  const { spawnSync } = require('node:child_process');
  const { once } = require('node:events');
  const fs = require('node:fs');
  const http = require('node:http');
  const net = require('node:net');
  const os = require('node:os');
  const path = require('node:path');
  const P = require(path.join(root, 'testing', 'paths.js'));
  const { PassThrough } = require('node:stream');
  const { inspect } = require('node:util');
  const vm = require('node:vm');
  const load = (name) => require(P.file(name));
  const home = os.homedir();
  assert.ok(home.startsWith(base), 'a home folder of its own');
  const db = load('db');
  assert.ok(db.DATA_DIR.startsWith(base), 'a data folder of its own');
  const projects = load('projects');
  const sessionCache = load('session-cache');
  const broadcast = load('broadcast');
  const harnesses = load('harnesses');
  const shells = load('shell-profiles');
  const shellEnv = load('shell-env');
  const bridge = load('mcp-bridge');
  const { createIdeBridge } = load('ide-bridge-server');
  const knowledge = load('knowledge');
  const hc = load('hc-engine');
  const { buildPtyEnv, bypassLoopbackProxy } = load('pty-env');
  const fakeCore = new Function('PassThrough', 'frameBytes', 'KIND', `${coreCode}; return fakeCore;`)(PassThrough, hc.frameBytes, hc.KIND);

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
  const code = [
    // As globals of the app, where a test reads them and puts a spy.
    cut('const { disabledHarnessIds, harnessEnabled, effectiveSettings } = createSettingsReads(', '\n').replace(/^const /, 'var '),
    // stop-session and launch-session, in ipc/sessions.ts: main.js's cut registers them.
    registerCall('registerSessionsIpc(ipcMain, {'),
    // The session's PTY, the IDE bridge, the engine and the sessions herdr-core kept (app/session-pty-boot.ts).
    cut("// Follow a session's PTY (app/wire-session-pty.ts)", '\n  return {'),
    cut('// ── The IDE bridge (mcp-bridge.ts, ide-bridge-server.ts) ──', '\n  return {'),
    cut("// A session's PTY, in herdr-core or node-pty", '\n  return {'),
    cut('/**\n   * Start herdr-core unless', '\n  return {'),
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
    // Session transitions, the projects watcher and the pending launches (app/watch-boot.ts).
    cut('// Session transitions → session-transitions.js', '\n  return {'),
    cut('// --- fs.watch on projects directory ---', '\n  return {'),
    cut('// Pending launches (app/pending-launch.ts)', '\n  return {'),
    cut('function startTerminals() {', 'function importLegacySchedules() {'),
    cut('function openingSteps(', 'function bootReady('),
    cut('app.whenReady().then(() => runStartup(', '\n}\n'),
    cut("app.on('window-all-closed'", '\n}\n'),
  ].join('\n');

  // --- What stays between one start and the next ---

  const at = (...parts) => path.join(base, ...parts);
  const folders = Object.fromEntries(['app', 'app-api', 'other'].map((name) => [name, at(name)]));
  for (const folder of Object.values(folders)) fs.mkdirSync(folder);
  const now = '2025-01-01T00:00:00Z';
  db.insertProject({ id: 'p1', name: 'App', slug: 'app', root: folders.app, created: now, modified: now });
  db.upsertProjectFolder({ projectId: 'p1', path: folders['app-api'], mode: 'in-place' });
  const projectsDir = harnesses.getHarness('claude').sessionsRoot();
  fs.mkdirSync(projectsDir, { recursive: true });

  // In place of every CLI: it says what it got, and ends.
  const fakeCli = at('fake-cli');
  fs.writeFileSync(
    fakeCli,
    `#!/bin/sh
printf 'FAKE CLI\\0%s\\0%s\\0' "$(env | grep -i '^AXIBOARD_MCP_TOKEN')" "$#"
printf '%s\\0' "$@"
`,
    { mode: 0o755 },
  );

  const CBM = '/opt/cbm/codebase-memory-mcp';
  knowledge.init({
    db,
    projects,
    log: { warn() {} },
    client: { refresh: () => ({ ok: true, path: CBM }) },
    // OpenCode has CBM in its own configuration here, so its sessions start as without the graph (opencode-tools.test.js has it).
    locator: { SERVER_NAME: 'codebase-memory-mcp', registeredServer: () => null, codexRegistered: () => false, opencodeRegistered: () => true },
    cbmDir: () => at('user data', 'cbm'),
  });

  const LIMIT = 4000;
  const within = (promise, what) => {
    let timer = null;
    const late = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`not in time: ${what}`)), LIMIT);
    });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  };
  const turn = () =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });
  const until = async (condition, what) => {
    const deadline = Date.now() + LIMIT;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error(`not in time: ${what}`);
      await turn();
    }
  };

  const running = new Set(); // the starts of the app that are not over
  const world = {
    db,
    projects,
    folders,
    home,
    at,
    fs,
    path,
    CBM,
    fakeCli,
    until,
    within,
    turn,
    bridge,
    spawnSync,
    harnesses,
    shells,
    plain: (value) => JSON.parse(JSON.stringify(value)),
    mcpDir: at('user data', 'session-mcp'),
    ideDir: path.join(home, '.claude', 'ide'),
    terminals: [], // herdr-core's, which outlive the app
    /** For `onCall`: a text and a message as herdr-core sends them, and an answer to a call with any result. */
    textFrame: (text) => hc.frameBytes(0, hc.KIND.DATA, Buffer.from(text)),
    frame: (message) => world.textFrame(JSON.stringify(message)),
    reply: (core, msg, result) => core.toEngine.write(world.frame({ jsonrpc: '2.0', id: msg.id, result })),
    /** The files for Claude, temporary ones too. */
    files: () => (fs.existsSync(world.mcpDir) ? fs.readdirSync(world.mcpDir).sort() : []),
    fileToken: (name) => /Bearer ([\w-]+)/.exec(fs.readFileSync(path.join(world.mcpDir, name), 'utf8'))[1],
    hashOf: (id) => db.getMeta(id)?.controlTokenHash ?? null,
    hashes: () => [...db.getAllMeta().values()].filter((row) => row.controlTokenHash).length,
    locks: () => (fs.existsSync(world.ideDir) ? fs.readdirSync(world.ideDir) : []),
    /** The lock files once the IDE bridge has done what it was asked (it is another process in the app). */
    async settledLocks(expected) {
      await until(() => JSON.stringify([...world.locks()].sort()) === JSON.stringify([...expected].sort()), `the lock files ${JSON.stringify(expected)}`).catch(() => {});
      return world.locks();
    },
    /** The IDE bridge, which outlives the app as herdr-core does: here, in this process. */
    ideBridge: null,
    spawnIdeBridge() {
      world.ideBridge = createIdeBridge({ dataDir: at('ide bridge'), ideDir: world.ideDir, version: '1.2.3', log: { info() {}, error() {} }, exit() {}, checkEveryMs: 60_000 });
      void world.ideBridge.start();
    },
    /** What a connection to a local port comes to: 'open', or the error. */
    async knock(port) {
      const socket = net.connect(port, '127.0.0.1');
      try {
        return await within(
          once(socket, 'connect').then(
            () => 'open',
            (err) => err.code,
          ),
          'the connection',
        );
      } finally {
        socket.destroy();
      }
    },
    setGraph: (on) => db.setSetting('knowledge:p1', { enabled: on, toolProfile: 'scout' }),
    /** The index has this session: it can be resumed and forked. */
    index(sessionId, runtime = 'claude', folder = folders.app) {
      db.upsertCachedSessions([
        {
          sessionId,
          folder: `${runtime}-${path.basename(folder)}`,
          projectPath: folder,
          summary: 'A session',
          firstPrompt: 'Hello',
          created: now,
          modified: now,
          messageCount: 1,
          runtime,
          sessionFile: at(`${sessionId}.jsonl`),
        },
      ]);
    },
    /** Claude writes a transcript. Returns its folder's name. */
    write(id, entry, folder = folders.app) {
      const dir = path.join(projectsDir, load('encode-project-path').encodeProjectPath(folder));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${id}.jsonl`), `${JSON.stringify({ sessionId: id, ...entry })}\n`);
      return path.basename(dir);
    },
    /** A transcript whose first message comes from another session, as after /branch. */
    branch: (newId, source) => world.write(newId, { type: 'user', forkedFrom: { sessionId: source }, message: 'hi' }),
    /** A session's plan is accepted, and the work goes on in a new transcript. */
    acceptPlan(newId, source) {
      world.write(source, { type: 'assistant', slug: 'a-plan', message: { content: [{ type: 'tool_use', name: 'ExitPlanMode' }] } });
      return world.write(newId, { type: 'user', slug: 'a-plan', planContent: '# The plan', message: 'hi' });
    },
    /** Every file under the test's folder that has this text in it. */
    filesWith(text) {
      return fs
        .readdirSync(base, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && fs.readFileSync(path.join(entry.parentPath, entry.name), 'latin1').includes(text))
        .map((entry) => entry.name)
        .sort();
    },
    /** The names in an environment that start like the variable of a token, in any case. */
    tokenVars: (env) => Object.keys(env).filter((name) => /^axiboard_mcp_token/i.test(name)),
    /** What a CLI gets: the shell that the terminal was started with runs its command. */
    runCli({ file, args, cwd, env }) {
      const run = spawnSync(file, args, { cwd, env, input: '', encoding: 'utf8', timeout: 10_000, killSignal: 'SIGKILL' });
      const said = run.stdout?.split('FAKE CLI\0')[1];
      if (!said) return { failed: `${run.error || ''}${run.stderr}` };
      const [vars, count, ...rest] = said.split('\0');
      const tokenVars = Object.fromEntries(
        vars
          .split('\n')
          .filter(Boolean)
          .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
      );
      return { token: Object.values(tokenVars)[0] ?? 'unset', tokenVars, args: rest.slice(0, Number(count)) };
    },
    /** The MCP servers a CLI finds in what it got, as it would read them: { name: its settings }. */
    serversOf(cli) {
      const file = cli.args[cli.args.indexOf('--mcp-config') + 1];
      if (cli.args.includes('--mcp-config')) return JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers;
      const servers = {};
      for (const [i, arg] of cli.args.entries()) {
        const [, name, key, value] = (cli.args[i - 1] === '-c' && /^mcp_servers\.([\w-]+)\.(\w+)=(.*)$/s.exec(arg)) || [];
        if (!name) continue;
        servers[name] ??= {};
        servers[name][key] = JSON.parse(value);
      }
      return servers;
    },
    /** A request with what a CLI got, as it would send it: what came back, or the HTTP status. */
    async ask(cli, method, params) {
      const { axiboard: axiboard } = world.serversOf(cli);
      const authorization = axiboard.headers?.Authorization ?? `Bearer ${cli.tokenVars[axiboard.bearer_token_env_var] ?? 'none'}`;
      // Always on a new connection: one to a server that has stopped would be of no use.
      const request = http.request(axiboard.url, {
        method: 'POST',
        agent: false,
        signal: AbortSignal.timeout(LIMIT),
        headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      });
      request.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
      const [response] = await once(request, 'response');
      const text = (await response.setEncoding('utf8').toArray()).join('');
      return response.statusCode === 200 ? JSON.parse(text).result : response.statusCode;
    },
    /** A tool's answer, or its error, or the HTTP status. */
    async use(cli, name, args = {}) {
      const result = await world.ask(cli, 'tools/call', { name, arguments: args });
      if (typeof result === 'number') return result;
      return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
    },
    /**
     * Gives the tools server its port, which the app keeps from one start to the next. A port that the system gave
     * to the app could go to another test while the app is down: the app would then move, and clear every token
     * hash. So it is below the ports the system gives to whoever asks for any one (from 32768 on Linux, from 49152
     * on macOS), and the process id keeps apart the worlds that run side by side.
     */
    async takePort() {
      for (let step = 0; step < 20; step += 1) {
        const port = 10_000 + ((process.pid + step * 1_009) % 20_000);
        const server = net.createServer();
        server.listen(port, '127.0.0.1');
        if (
          await once(server, 'listening').then(
            () => true,
            () => false,
          )
        ) {
          await once(server.close(), 'close');
          db.setSetting('agentSessions:port', port);
          return;
        }
      }
      throw new Error('no port is free for the tools server');
    },
    async close() {
      for (const app of [...running]) await app.crash();
      bridge.shutdownAll();
      await world.ideBridge?.shutdown(false);
      db.closeDb();
    },
  };

  world.start = createStart({
    assert,
    fs,
    os,
    path,
    vm,
    inspect,
    root,
    home,
    P,
    load,
    db,
    projects,
    sessionCache,
    broadcast,
    harnesses,
    shells,
    shellEnv,
    bridge,
    knowledge,
    hc,
    buildPtyEnv,
    bypassLoopbackProxy,
    fakeCore,
    code,
    at,
    folders,
    projectsDir,
    fakeCli,
    within,
    until,
    running,
    world,
  });
  return world;
}

/** Run `scenario(world)` under Electron, in temporary home and data folders. It can use only `world`, `assert` and Node. */
function inApp(name, scenario, { limit = 45_000 } = {}) {
  void plainTest(name, { ...onPosix, timeout: limit + 10_000 }, () => {
    // Its real path, as the CLIs see their folders.
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'session-tools-')));
    const home = path.join(base, 'home');
    fs.mkdirSync(home);
    fs.mkdirSync(path.join(base, 'user data')); // with a space, as on macOS
    const env = spawnEnv({
      PATH: '/usr/bin:/bin',
      HOME: home,
      USERPROFILE: home,
      TMPDIR: base,
      ELECTRON_RUN_AS_NODE: '1',
      AXIBOARD_DATA_DIR: path.join(base, 'data'),
    });
    try {
      const result = spawnSync(
        require('electron'),
        [
          '-e',
          `
        const assert = require('node:assert/strict');
        ${PARTS}
        ${createStart}
        ${createWorld}
        (async () => {
          const world = createWorld(${JSON.stringify(DESKTOP)}, ${JSON.stringify(base)}, ${JSON.stringify(fakeCoreCode)});
          try {
            await world.takePort();
            await (${scenario})(world);
          } finally { await world.close(); }
        })().then(() => require('node:fs').writeSync(1, 'finished'), (err) => {
          console.error(err);
          process.exitCode = 1;
        }).finally(() => process.exit()); // also when a failure left something open
      `,
        ],
        { cwd: DESKTOP, env, encoding: 'utf8', timeout: limit, killSignal: 'SIGKILL', maxBuffer: 1 << 26 },
      );
      assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
      assert.match(result.stdout, /finished$/, 'it ran to the end');
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
}

module.exports = { inApp };
