// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What main.ts's boot replaces, because it would write a log file, spawn a
// program, listen on a port or reach the network. Each fake keeps what it was
// asked in `ctx.fakes.<name>`, and answers as a quiet one would; a test changes
// the answer before it asks.
const { EventEmitter } = require('events');
const { lenient } = require('./electron-fake');

/**
 * The electron-log module: every line is in ctx.logCalls as [level, ...args].
 * @param {import('./types').FakeHost} ctx
 */
function fakeLog(ctx) {
  const line =
    (/** @type {string} */ level) =>
    (/** @type {unknown[]} */ ...args) => {
      ctx.logCalls.push([level, ...args]);
    };
  // Not an ES module: without this the fake would answer `__esModule` as it answers any name, and main.ts's default import would find nothing.
  const base = { __esModule: false, error: line('error'), warn: line('warn'), info: line('info'), debug: line('debug'), transports: { file: { level: '' }, console: { level: '' } } };
  return lenient(base, ctx.calls, 'log');
}

function fakeCbm() {
  /** @type {import('./types').FakeCbm} */
  const cbm = {
    calls: [],
    stopped: 0,
    client: {
      call: async (...args) => {
        cbm.calls.push(['call', ...args]);
        throw new Error('the code graph program is not here');
      },
      prompt: async () => ({}),
      request: async () => ({}),
      refresh: async () => ({}),
      reset: () => {},
      stop: () => {
        cbm.stopped += 1;
      },
      status: () => ({ running: false }),
      on: () => {},
      off: () => {},
    },
    // What main asks for the binary: never the real locator, which would run the program of this computer.
    locate: () => ({ path: '/opt/cbm/bin' }),
  };
  return cbm;
}

function fakeHc() {
  /** @type {import('./types').FakeHc} */
  const hc = {
    found: null,
    created: [],
    error: null,
    located: [],
    closed: 0,
    records: [],
    mayBe: [],
    spawned: [],
    connected: true,
    reconnects: 0,
    listError: null,
    engine: {
      mayBeRunning: () => hc.mayBe,
      close: () => {
        hc.closed += 1;
      },
      list: async () => (hc.listError ? Promise.reject(hc.listError) : hc.records),
      adopt: async (record) => ({ record, detach: true, kill() {} }),
      isConnected: () => hc.connected,
      reconnectIfLost: () => {
        hc.reconnects += 1;
      },
      spawn: (...args) => {
        hc.spawned.push(args);
        return { hc: true };
      },
    },
  };
  return hc;
}

function fakeRemoteServer() {
  /** @type {import('./types').FakeRemote} */
  const server = {
    starts: [],
    stops: 0,
    events: [],
    running: false,
    error: undefined,
    clients: [],
    results: [],
    make: (options) => {
      server.options = options;
      return {
        status: () => ({ running: server.running, error: server.error, clients: server.clients }),
        start: async (port) => {
          server.starts.push(port);
          const result = server.results.shift() || { running: true };
          server.running = Boolean(result.running);
          server.error = result.error;
          return result;
        },
        stop: async () => {
          server.stops += 1;
          server.running = false;
        },
        eventSink: (channel, args) => {
          server.events.push([channel, ...args]);
        },
      };
    },
  };
  return server;
}

function fakeControlServer() {
  /** @type {import('./types').FakeControl} */
  const server = {
    starts: [],
    stops: 0,
    port: 4310,
    startError: null,
    urlValue: 'http://127.0.0.1:4310/mcp',
    make: (options) => {
      server.options = options;
      return {
        start: async (port) => {
          server.starts.push(port);
          if (server.gate) await server.gate;
          if (server.startError) throw server.startError;
          return server.forcePort ?? (port || server.port);
        },
        stop: async () => {
          server.stops += 1;
        },
        url: () => server.urlValue,
      };
    },
  };
  return server;
}

/**
 * A method that records its call in `calls` under `name`, and answers `answer` (called with the arguments when it is a function).
 * @param {unknown[][]} calls
 */
function recording(calls) {
  return (/** @type {string} */ name, /** @type {unknown} */ answer = undefined) =>
    (/** @type {unknown[]} */ ...args) => {
      calls.push([name, ...args]);
      return typeof answer === 'function' ? Reflect.apply(answer, undefined, args) : answer;
    };
}

function fakeOpencode() {
  /** @type {import('./types').FakeOpencode} */
  const tools = {
    calls: [],
    states: new Map(),
    make: (options) => {
      tools.options = options;
      return {
        graphOff: rec('graphOff'),
        settingsChanged: rec('settingsChanged'),
        hasTools: rec('hasTools', () => tools.has === true),
        state: rec('state', async (/** @type {string} */ id) => tools.states.get(id) || 'idle'),
        prompt: rec('prompt', async () => ({})),
        findPrompt: rec('findPrompt', async () => null),
        stopEnded: rec('stopEnded', async () => {}),
        removeOldLaunches: rec('removeOldLaunches'),
        close: rec('close'),
        exited: rec('exited'),
        rekey: rec('rekey'),
      };
    },
  };
  const rec = recording(tools.calls);
  return tools;
}

function fakeBridge() {
  /** @type {import('./types').FakeBridge} */
  const bridge = { calls: [], initError: null, reconcileError: null, diffs: [], module: {} };
  const rec = recording(bridge.calls);
  bridge.module = {
    startMcpServer: rec('startMcpServer'),
    closeMcpServer: rec('closeMcpServer'),
    detachMcpServer: rec('detachMcpServer'),
    adoptMcpServer: rec('adoptMcpServer'),
    rekeyMcpServer: rec('rekeyMcpServer'),
    shutdownAll: rec('shutdownAll'),
    resolvePendingDiff: rec('resolvePendingDiff', () => true),
    listPendingDiffs: rec('listPendingDiffs', () => bridge.diffs),
    reconcileMcpServers: rec('reconcileMcpServers', async () => {
      if (bridge.reconcileError) throw bridge.reconcileError;
    }),
    initIdeBridge: rec('initIdeBridge', async () => {
      if (bridge.initError) throw bridge.initError;
    }),
    DEFAULT_IDE_BASE_PORT: 31000,
  };
  return bridge;
}

/** The updater of one boot: what main asks it is counted. */
function fakeUpdater() {
  /** @type {import('./types').FakeUpdater} */
  const updater = Object.assign(new EventEmitter(), {
    checks: 0,
    isUpdaterActive: () => true,
    checkForUpdates() {
      updater.checks += 1;
      return Promise.resolve();
    },
  });
  return updater;
}

/** The node-pty of one boot: what it was asked to start is kept. */
function fakePty() {
  /** @type {import('./types').FakePty} */
  const pty = {
    spawned: [],
    spawn: (...args) => {
      pty.spawned.push(args);
      return {};
    },
  };
  return pty;
}

/**
 * The fakes of one boot: `leaf` replaces what main requires by name, `patches` what it requires by path (src/main/<key>).
 * @param {import('./types').FakeHost} ctx
 */
function createFakes(ctx) {
  /** @type {import('./types').Fakes} */
  const fakes = { cbm: fakeCbm(), hc: fakeHc(), remote: fakeRemoteServer(), control: fakeControlServer(), opencode: fakeOpencode(), bridge: fakeBridge(), updater: fakeUpdater(), pty: fakePty() };
  const realChildProcess = require('child_process');
  const spawn = (/** @type {string} */ command, /** @type {readonly string[]} */ args, /** @type {import('child_process').SpawnOptions} */ options) => {
    /** @type {import('./types').FakeChild} */
    const child = Object.assign(new EventEmitter(), {
      unref() {
        child.unrefd = true;
      },
    });
    if (fakes.spawnError) throw fakes.spawnError;
    ctx.spawned.push({ command, args, options, child });
    return child;
  };
  const childProcess = new Proxy(realChildProcess, { get: (target, name) => (name === 'spawn' ? spawn : Reflect.get(target, name)) });
  const leaf = {
    electron: ctx.electron,
    'electron-log': fakeLog(ctx),
    'node-pty': fakes.pty,
    'electron-updater': { autoUpdater: fakes.updater },
    'electron-reloader': () => {
      throw new Error('not in a test');
    },
    child_process: childProcess,
  };
  /** @type {Record<string, import('./types').Patch>} */
  const patches = {
    'cbm-locator': (real) => ({
      ...real,
      createCbmLocate: (/** @type {NonNullable<import('./types').FakeCbm['locateOptions']>} */ options) => {
        fakes.cbm.locateOptions = options;
        return (/** @type {unknown[]} */ ...args) => fakes.cbm.locate(...args);
      },
    }),
    'cbm-client': (real) => ({
      ...real,
      createCbmClient: (/** @type {NonNullable<import('./types').FakeCbm['options']>} */ options) => {
        fakes.cbm.options = options;
        return fakes.cbm.client;
      },
    }),
    'hc-engine': (real) => ({
      ...real,
      locateHc: (/** @type {unknown} */ options) => {
        fakes.hc.located.push(options);
        return fakes.hc.found;
      },
      createHcEngine: async (/** @type {import('./types').FakeHc['created'][number]} */ options) => {
        fakes.hc.created.push(options);
        if (fakes.hc.gate) await fakes.hc.gate;
        if (fakes.hc.error) throw fakes.hc.error;
        return fakes.hc.engine;
      },
    }),
    // The pids of the fakes are nobody's, or somebody else's: no real program is lowered.
    'low-priority': (real) => ({ ...real, sessionBegan: () => {} }),
    'remote-server': (real) => ({ ...real, createRemoteServer: fakes.remote.make }),
    'session-control-mcp': (real) => ({ ...real, createMcpHttpServer: fakes.control.make }),
    'opencode-tools': (real) => ({ ...real, createOpencodeTools: fakes.opencode.make }),
    'mcp-bridge': (real) => ({ ...real, ...fakes.bridge.module }),
  };
  return { fakes, leaf, patches };
}

module.exports = { createFakes };
