// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What main.ts's boot replaces, because it would write a log file, spawn a
// program, listen on a port or reach the network. Each fake keeps what it was
// asked in `ctx.fakes.<name>`, and answers as a quiet one would; a test changes
// the answer before it asks.
const { EventEmitter } = require('events');
const { lenient } = require('./electron-fake');

/** The electron-log module: every line is in ctx.logCalls as [level, ...args]. */
function fakeLog(ctx) {
  const line = (level) => (...args) => { ctx.logCalls.push([level, ...args]); };
  const base = { error: line('error'), warn: line('warn'), info: line('info'), debug: line('debug'), transports: { file: { level: '' }, console: { level: '' } } };
  return lenient(base, ctx.calls, 'log');
}

function fakeCbm() {
  const cbm = { calls: [], stopped: 0 };
  cbm.client = {
    call: async (...args) => { cbm.calls.push(['call', ...args]); throw new Error('the code graph program is not here'); },
    prompt: async () => ({}),
    request: async () => ({}),
    refresh: async () => ({}),
    reset: () => {},
    stop: () => { cbm.stopped += 1; },
    status: () => ({ running: false }),
    on: () => {},
    off: () => {},
  };
  // What main asks for the binary: never the real locator, which would run the program of this computer.
  cbm.locate = () => ({ path: '/opt/cbm/bin' });
  return cbm;
}

function fakeHc() {
  const hc = { found: null, created: [], error: null, located: [], closed: 0, records: [], mayBe: [], spawned: [], connected: true, reconnects: 0, listError: null };
  hc.engine = {
    mayBeRunning: () => hc.mayBe,
    close: () => { hc.closed += 1; },
    list: async () => (hc.listError ? Promise.reject(hc.listError) : hc.records),
    adopt: async (record) => ({ record, detach: true, kill() {} }),
    isConnected: () => hc.connected,
    reconnectIfLost: () => { hc.reconnects += 1; },
    spawn: (...args) => { hc.spawned.push(args); return { hc: true }; },
  };
  return hc;
}

function fakeRemoteServer() {
  const server = { starts: [], stops: 0, events: [], running: false, error: undefined, clients: [], results: [] };
  server.make = (options) => {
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
      stop: async () => { server.stops += 1; server.running = false; },
      eventSink: (channel, args) => { server.events.push([channel, ...args]); },
    };
  };
  return server;
}

function fakeControlServer() {
  const server = { starts: [], stops: 0, port: 4310, startError: null, urlValue: 'http://127.0.0.1:4310/mcp' };
  server.make = (options) => {
    server.options = options;
    return {
      start: async (port) => {
        server.starts.push(port);
        if (server.gate) await server.gate;
        if (server.startError) throw server.startError;
        return server.forcePort ?? (port || server.port);
      },
      stop: async () => { server.stops += 1; },
      url: () => server.urlValue,
    };
  };
  return server;
}

function fakeOpencode() {
  const tools = { calls: [], states: new Map() };
  const rec = (name, answer) => (...args) => { tools.calls.push([name, ...args]); return typeof answer === 'function' ? answer(...args) : answer; };
  tools.make = (options) => {
    tools.options = options;
    return {
      graphOff: rec('graphOff'), settingsChanged: rec('settingsChanged'), hasTools: rec('hasTools', () => tools.has === true),
      state: rec('state', async (id) => tools.states.get(id) || 'idle'), prompt: rec('prompt', async () => ({})),
      findPrompt: rec('findPrompt', async () => null), stopEnded: rec('stopEnded', async () => {}), removeOldLaunches: rec('removeOldLaunches'),
      close: rec('close'), exited: rec('exited'), rekey: rec('rekey'),
    };
  };
  return tools;
}

function fakeBridge() {
  const bridge = { calls: [], initError: null, reconcileError: null, diffs: [] };
  const rec = (name, answer) => (...args) => { bridge.calls.push([name, ...args]); return typeof answer === 'function' ? answer(...args) : answer; };
  bridge.module = {
    startMcpServer: rec('startMcpServer'), closeMcpServer: rec('closeMcpServer'), detachMcpServer: rec('detachMcpServer'),
    adoptMcpServer: rec('adoptMcpServer'), rekeyMcpServer: rec('rekeyMcpServer'), shutdownAll: rec('shutdownAll'),
    resolvePendingDiff: rec('resolvePendingDiff', () => true), listPendingDiffs: rec('listPendingDiffs', () => bridge.diffs),
    reconcileMcpServers: rec('reconcileMcpServers', async () => { if (bridge.reconcileError) throw bridge.reconcileError; }),
    initIdeBridge: rec('initIdeBridge', async () => { if (bridge.initError) throw bridge.initError; }),
    DEFAULT_IDE_BASE_PORT: 31000,
  };
  return bridge;
}

/** The fakes of one boot: `leaf` replaces what main requires by name, `patches` what it requires by path (src/main/<key>). */
function createFakes(ctx) {
  const fakes = { cbm: fakeCbm(), hc: fakeHc(), remote: fakeRemoteServer(), control: fakeControlServer(), opencode: fakeOpencode(), bridge: fakeBridge() };
  fakes.updater = Object.assign(new EventEmitter(), { checks: 0, isUpdaterActive: () => true, checkForUpdates() { fakes.updater.checks += 1; return Promise.resolve(); } });
  fakes.pty = { spawned: [], spawn: (...args) => { fakes.pty.spawned.push(args); return {}; } };
  const realChildProcess = require('child_process');
  const spawn = (command, args, options) => {
    const child = Object.assign(new EventEmitter(), { unref() { child.unrefd = true; } });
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
    'electron-reloader': () => { throw new Error('not in a test'); },
    child_process: childProcess,
  };
  const patches = {
    'cbm-locator': (real) => ({ ...real, createCbmLocate: (options) => { fakes.cbm.locateOptions = options; return (...args) => fakes.cbm.locate(...args); } }),
    'cbm-client': (real) => ({ ...real, createCbmClient: (options) => { fakes.cbm.options = options; return fakes.cbm.client; } }),
    'hc-engine': (real) => ({
      ...real,
      locateHc: (options) => { fakes.hc.located.push(options); return fakes.hc.found; },
      createHcEngine: async (options) => {
        fakes.hc.created.push(options);
        if (fakes.hc.gate) await fakes.hc.gate;
        if (fakes.hc.error) throw fakes.hc.error;
        return fakes.hc.engine;
      },
    }),
    'remote-server': (real) => ({ ...real, createRemoteServer: fakes.remote.make }),
    'session-control-mcp': (real) => ({ ...real, createMcpHttpServer: fakes.control.make }),
    'opencode-tools': (real) => ({ ...real, createOpencodeTools: fakes.opencode.make }),
    'mcp-bridge': (real) => ({ ...real, ...fakes.bridge.module }),
  };
  return { fakes, leaf, patches };
}

module.exports = { createFakes };
