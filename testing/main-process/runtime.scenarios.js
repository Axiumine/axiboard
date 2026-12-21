// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's running parts: remote access and its retry, the IDE bridge, the
// terminal engine, a session's PTY, and the sweeps over terminals and subagents.
// Run by test/main-process-runtime.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const h = require('./boot');

const db = () => require(h.src('db.ts'));
const state = { running: false, throws: false };
const failWith = (error) => { throw error; };
const stubs = {
  'subagent-activity.subagentsRunning': () => (state.throws ? failWith(new Error('unreadable')) : state.running),
  'db.getCachedSessionInfo': (id) => (id === 'cached' ? { sessionId: 'cached', folder: '-x', runtime: 'claude' } : h.real('db').getCachedSessionInfo(id)),
};
const fresh = (extra = {}, more = {}) => h.bootMain({ stubs: { ...stubs, ...extra }, ...more, before: (ctx) => { db().setSetting('global', {}); db().deleteSetting('remoteAccess'); more.before?.(ctx); } });
const sessionsOf = (ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const timer = (ctx, match) => ctx.timers.findLast((t) => !t.cleared && (typeof match === 'function' ? match(t) : t.ms === match));
const hcFound = { path: '/opt/hc', version: '1.2.3', source: 'installed' };
const remoteOf = (ctx) => ctx.first('register', 'ipc/remote').args[1]();

test('remote access reports its state, and the switch starts or stops everything it has', async () => {
  const ctx = await fresh();
  const remote = remoteOf(ctx);
  assert.deepEqual(remote.remoteAccessSettings(), { enabled: false, port: 47210 });
  const tunnels = ctx.first('createRemoteTunnels').result;
  const calls = [];
  tunnels.start = () => calls.push('tunnels-start');
  tunnels.stop = () => calls.push('tunnels-stop');
  const on = await remote.setRemoteAccessEnabled(true);
  assert.deepEqual([on.enabled, on.port, on.running, on.paired, on.clients], [true, 47210, true, 0, []]);
  assert.deepEqual(calls, ['tunnels-start']);
  assert.deepEqual(db().getSetting('remoteAccess'), { enabled: true, port: 47210 });
  const off = await remote.setRemoteAccessEnabled(false);
  assert.deepEqual([off.enabled, off.running], [false, false]);
  assert.deepEqual(calls, ['tunnels-start', 'tunnels-stop']);
  assert.equal(ctx.fakes.remote.stops, 1);
  db().setSetting('remoteAccess', { enabled: true, port: 'junk' });
  assert.equal(remote.remoteAccessSettings().port, 47210);
  db().setSetting('remoteAccess', { enabled: true, port: 48000 });
  assert.equal(remote.remoteAccessSettings().port, 48000);
  const status = ctx.fakes.remote.options.onStatus({ running: false, error: 'x' });
  assert.equal(status, undefined);
  const event = ctx.fakes.remote.events.findLast(([channel]) => channel === 'remote-access-status')[1];
  assert.deepEqual([event.running, event.error, event.clients, event.port], [false, 'x', [], 48000]);
});

test('the port of a default install is 47200, and a dev or test data folder uses 47210', async () => {
  const ctx = await fresh({}, { env: { AXIBOARD_DATA_DIR: '' } });
  assert.equal(remoteOf(ctx).remoteAccessSettings().port, 47200);
  assert.equal(ctx.first('init', 'git-graph-avatars').args[0].dataDir, path.join(os.homedir(), '.axiboard', 'git-graph-avatars'));
  const own = await fresh();
  assert.equal(own.first('init', 'git-graph-avatars').args[0].dataDir, path.join(process.env.AXIBOARD_DATA_DIR, 'git-graph-avatars'));
});

test('a port another copy holds is tried again every five seconds while the switch is on', async () => {
  const ctx = await fresh();
  const { setRemoteAccessEnabled } = remoteOf(ctx);
  const busy = { running: false, error: 'listen EADDRINUSE: address already in use :::47210' };
  ctx.fakes.remote.results.push(busy, busy, { running: true });
  await setRemoteAccessEnabled(true);
  const retry = timer(ctx, 5000);
  assert.equal(retry.unref, true);
  retry.fn();
  await ctx.flush();
  assert.equal(ctx.fakes.remote.starts.length, 2);
  const again = timer(ctx, 5000);
  assert.notEqual(again, retry);
  again.fn();
  await ctx.flush();
  assert.equal(ctx.fakes.remote.starts.length, 3);
  assert.equal(ctx.fakes.remote.running, true);
  const none = await fresh();
  none.fakes.remote.results.push(busy);
  const settings = remoteOf(none);
  db().setSetting('remoteAccess', { enabled: false, port: 47210 });
  await settings.remoteAccessSettings();
  await none.first('register', 'ipc/remote').args[1]().setRemoteAccessEnabled(true);
  const pending = timer(none, 5000);
  db().setSetting('remoteAccess', { enabled: false, port: 47210 });
  pending.fn();
  await none.flush();
  assert.equal(none.fakes.remote.starts.length, 1);
  none.fakes.remote.results.push({ running: false, error: 'permission denied' });
  none.timers.forEach((t) => { t.cleared = true; });
  await none.first('register', 'ipc/remote').args[1]().setRemoteAccessEnabled(true);
  assert.equal(timer(none, 5000), undefined);
});

test('the phone tunnels are given the secret box, the network, the port and a place for their config', async () => {
  const ctx = await fresh();
  const options = ctx.first('createRemoteTunnels').args[0];
  // The box is the app's own: its mode is the build's (sealing here would ask a real keychain on a Mac).
  assert.equal(options.secrets(), options.secrets());
  assert.ok(['system', 'tool'].includes(options.secrets().mode));
  assert.equal(options.port(), 47210);
  assert.equal(options.configDir, path.join(ctx.electron.app.getPath('userData'), 'tunnels'));
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (...args) => { asked.push(args); return { status: 200 }; };
  try {
    assert.deepEqual(await options.fetch('https://example.test/api', { method: 'GET' }), { status: 200 });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(asked, [['https://example.test/api', { method: 'GET' }]]);
  ctx.fakes.remote.events.length = 0;
  options.onChange();
  assert.equal(ctx.fakes.remote.events.at(-1)[0], 'remote-access-status');
  assert.equal(options.spawn, require('child_process').spawn);
  options.spawn('cloudflared', ['tunnel']);
  assert.deepEqual(ctx.spawned.at(-1).args, ['tunnel']);
  assert.equal(typeof ctx.fakes.remote.options.accessKey(), 'string');
  assert.equal(typeof ctx.fakes.remote.options.routes(), 'object');
});

test('a working session keeps the computer awake while remote access runs', async () => {
  const ctx = await fresh();
  const started = [];
  const stopped = [];
  ctx.electron.powerSaveBlocker.start = (kind) => { started.push(kind); return 12; };
  ctx.electron.powerSaveBlocker.stop = (id) => { stopped.push(id); };
  const { emit } = require(h.src('broadcast.ts'));
  sessionsOf(ctx).set('busy', { exited: false, _cliBusy: true, pty: {} });
  emit('cli-busy-state', 'busy', true);
  assert.deepEqual(started, []);
  ctx.fakes.remote.running = true;
  emit('remote-access-status', {});
  assert.deepEqual(started, ['prevent-app-suspension']);
  emit('unrelated');
  sessionsOf(ctx).get('busy')._cliBusy = false;
  emit('process-exited', 'busy');
  assert.deepEqual(stopped, [12]);
  sessionsOf(ctx).clear();
});

test('the IDE bridge is started with the app version, a port from the settings and a log', async () => {
  const ctx = await fresh();
  const call = ctx.fakes.bridge.calls.find(([name]) => name === 'initIdeBridge');
  const options = call[1];
  assert.deepEqual([options.dataDir, options.version], [db().DATA_DIR, '9.9.9']);
  assert.equal(options.basePort(), 31000);
  for (const [value, expected] of [[2000, 2000], [1023, 31000], [65536, 31000], ['4000', 31000], [1.5, 31000], [65535, 65535], [1024, 1024]]) {
    db().setSetting('global', { ideBasePort: value });
    assert.equal(options.basePort(), expected, String(value));
  }
  db().deleteSetting('global');
  assert.equal(options.basePort(), 31000);
  options.log.debug('d');
  options.log.info('i');
  options.log.warn('w');
  options.log.error('e', new Error('boom'));
  assert.deepEqual(ctx.logCalls.slice(-4).map(([level, text]) => `${level}:${text}`), ['debug:d', 'info:i', 'warn:w', 'error:e']);
});

test('the IDE bridge program is started apart from the app, and a failure to start it is logged', async () => {
  const ctx = await fresh();
  const { spawnBridge } = ctx.fakes.bridge.calls.find(([name]) => name === 'initIdeBridge')[1];
  spawnBridge();
  const [run] = ctx.spawned;
  assert.equal(run.command, process.execPath);
  assert.deepEqual(run.args.slice(1), ['--data-dir', db().DATA_DIR, '--ide-dir', path.join(os.homedir(), '.claude', 'ide'), '--version', '9.9.9']);
  assert.match(run.args[0], /ide-bridge\.js$/);
  assert.deepEqual([run.options.detached, run.options.stdio, run.options.env.ELECTRON_RUN_AS_NODE], [true, 'ignore', '1']);
  assert.equal(run.child.unrefd, true);
  run.child.emit('error', new Error('spawn ENOENT'));
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'error' && text === '[ide-bridge] could not start the bridge'));
  ctx.logCalls.length = 0;
  ctx.fakes.spawnError = new Error('no exec');
  spawnBridge();
  assert.equal(ctx.logCalls[0][1], '[ide-bridge] could not start the bridge');
  ctx.fakes.spawnError = null;
});

test('a bridge that will not connect or reconcile is logged, and the start goes on', async () => {
  const ctx = await fresh({}, { before: (c) => { c.fakes.bridge.initError = new Error('no socket'); c.fakes.bridge.reconcileError = new Error('out of sync'); } });
  await ctx.until(() => ctx.logCalls.some(([, text]) => text === '[ide-bridge] could not reconcile'), 'the reconcile error');
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'error' && text === '[ide-bridge] could not connect'));
  const quiet = await fresh();
  await quiet.flush();
  assert.ok(quiet.fakes.bridge.calls.some(([name]) => name === 'reconcileMcpServers'));
  const failedEngine = await fresh({ 'hc-engine.locateHc': () => { throw new Error('locate broke'); } });
  await failedEngine.flush();
  assert.equal(failedEngine.fakes.bridge.calls.some(([name]) => name === 'reconcileMcpServers'), false);
});

test('sessions run in herdr-core when it is there, and inside the app when it is off, missing or broken', async () => {
  const statusOf = (ctx) => ctx.first('register', 'ipc/terminals').args[1].terminalEngineStatus;
  const off = await fresh({}, { before: (c) => { db().setSetting('global', { terminalEngine: 'inside' }); c.fakes.hc.found = hcFound; } });
  assert.deepEqual(statusOf(off), { engine: 'inside', reason: 'Turned off in settings' });
  const missing = await fresh();
  assert.deepEqual(statusOf(missing), { engine: 'inside', reason: 'herdr-core is not installed' });
  assert.ok(missing.logCalls.some(([, text]) => text === '[hc] herdr-core not found; sessions run inside Axiboard'));
  const broken = await fresh({}, { before: (c) => { c.fakes.hc.found = hcFound; c.fakes.hc.error = new Error('boom'); } });
  assert.deepEqual(statusOf(broken), { engine: 'inside', reason: 'herdr-core could not start: boom' });
  const open = broken.first('register', 'app/open-terminal').args[1]();
  open.spawnSessionPty('/bin/sh', ['-c', 'x'], { cwd: '/' }, { sid: 'a' });
  assert.deepEqual(broken.fakes.pty.spawned, [['/bin/sh', ['-c', 'x'], { cwd: '/' }]]);
  assert.equal(open.launchedSessionError({ launch: {} }), null);
  const ok = await fresh({}, { before: (c) => { c.fakes.hc.found = hcFound; c.fakes.hc.mayBe = [{ labels: { launchId: 'l1' } }]; } });
  const hcName = require(h.src('hc-engine.ts')).hcSessionName(process.env.AXIBOARD_DATA_DIR);
  assert.deepEqual(statusOf(ok), { engine: 'hc', version: '1.2.3', source: 'installed', path: '/opt/hc', session: hcName });
  assert.equal(ok.fakes.hc.created[0].env.HC_SESSION, hcName);
  assert.equal(ok.fakes.hc.created[0].binary, '/opt/hc');
  const okOpen = ok.first('register', 'app/open-terminal').args[1]();
  assert.deepEqual(okOpen.spawnSessionPty('/bin/sh', [], { cwd: '/', env: {}, cols: 80, rows: 24 }, { sid: 'b' }, 'tok'), { hc: true });
  assert.equal(ok.fakes.hc.spawned[0][2].privateToken, 'tok');
  assert.equal(okOpen.launchedSessionError(null), null);
  assert.equal(okOpen.launchedSessionError({ launch: {} }), null);
  ok.fakes.hc.connected = false;
  assert.equal(ok.fakes.hc.reconnects, 0, 'a core that answers is left alone');
  assert.match(okOpen.launchedSessionError({ launch: {} }), /reconnecting to herdr-core/);
  assert.equal(ok.fakes.hc.reconnects, 1, 'a refused launch asks for the connection again');
  const unlisted = await fresh({}, { before: (c) => { c.fakes.hc.found = hcFound; c.fakes.hc.listError = new Error('cannot list'); } });
  await unlisted.until(() => unlisted.logCalls.some(([, text]) => text === '[hc] could not list kept sessions'), 'the list error');
  assert.equal(statusOf(unlisted).engine, 'hc');
});

test('a session PTY is wired to its events and a terminal busy state is reported to the windows', async () => {
  const ctx = await fresh();
  const { wireSessionPty, startTerminalActivitySweep } = ctx.first('register', 'app/open-terminal').args[1]();
  assert.equal(typeof startTerminalActivitySweep, 'function');
  const handlers = {};
  const pty = { onData: (cb) => { handlers.data = cb; }, onExit: (cb) => { handlers.exit = cb; }, write() {}, kill() {}, resize() {} };
  const session = { pty, exited: false, outputBuffer: [], outputBufferSize: 0, isPlainTerminal: true, activity: null };
  wireSessionPty('wired', session, null);
  assert.equal(typeof handlers.data, 'function');
  assert.equal(typeof handlers.exit, 'function');
  const { sendTerminalBusy } = ctx.first('createWireSessionPty').args[0].data();
  const events = ctx.fakes.remote.events;
  events.length = 0;
  const live = { activity: { state: () => ({ phase: 'x' }) } };
  sendTerminalBusy(live, 'term-1', true);
  assert.equal(live._cliBusy, true);
  assert.deepEqual(events.at(-1), ['cli-busy-state', 'term-1', true]);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'debug' && text === '[terminal-activity] session=term-1 → BUSY {"phase":"x"}'));
  sendTerminalBusy(live, 'term-1', false);
  assert.ok(ctx.logCalls.some(([, text]) => text.endsWith('→ IDLE {"phase":"x"}')));
});

test('one sweep watches every terminal, and stops itself when the last one is gone', async () => {
  const ctx = await fresh();
  const start = ctx.first('register', 'app/open-terminal').args[1]().startTerminalActivitySweep;
  const before = ctx.timers.length;
  start();
  start();
  assert.equal(ctx.timers.length, before + 1);
  const sweep = ctx.timers.at(-1);
  assert.deepEqual([sweep.ms, sweep.repeat, sweep.unref], [500, true, true]);
  const sessions = sessionsOf(ctx);
  const events = ctx.fakes.remote.events;
  events.length = 0;
  const activity = (over) => ({ needsPoll: () => false, feedProcess: () => null, tick: () => null, state: () => ({}), ...over });
  const calls = [];
  sessions.set('polled', { exited: false, pty: { process: 'node' }, activity: activity({ needsPoll: () => true, feedProcess: (name) => { calls.push(name); return true; } }) });
  sessions.set('ticked', { exited: false, pty: { get process() { throw new Error('exited'); } }, activity: activity({ needsPoll: () => true, feedProcess: (name) => { calls.push(name); return null; }, tick: () => false }) });
  sessions.set('quiet', { exited: false, pty: {}, activity: activity() });
  sessions.set('plain', { exited: false, pty: {}, activity: null });
  sessions.set('over', { exited: true, pty: {}, activity: activity({ tick: () => true }) });
  sweep.fn();
  assert.deepEqual(calls, ['node', null]);
  assert.deepEqual(events.filter(([channel]) => channel === 'cli-busy-state'), [['cli-busy-state', 'polled', true], ['cli-busy-state', 'ticked', false]]);
  assert.equal(sweep.cleared, false);
  sessions.clear();
  sweep.fn();
  assert.equal(sweep.cleared, true);
  start();
  assert.equal(ctx.timers.length, before + 2);
});

test('a change in the subagents of a Claude session is told to the windows, once', async () => {
  const ctx = await fresh();
  const sweep = timer(ctx, (t) => t.repeat && t.ms === 3000);
  assert.equal(sweep.unref, true);
  const sessions = sessionsOf(ctx);
  const events = ctx.fakes.remote.events;
  events.length = 0;
  const claude = { exited: false, realSessionId: 'cached', pty: {} };
  sessions.set('temp', claude);
  sessions.set('cached', claude);
  sessions.set('terminal', { exited: false, isPlainTerminal: true, pty: {} });
  sessions.set('codex', { exited: false, runtime: 'codex', pty: {} });
  sessions.set('finished', { exited: true, runtime: 'claude', pty: {} });
  sessions.set('no-row', { exited: false, runtime: 'claude', pty: {} });
  state.running = true;
  sweep.fn();
  sweep.fn();
  assert.deepEqual(events.filter(([channel]) => channel === 'cli-subagent-state'), [['cli-subagent-state', 'cached', true]]);
  state.running = false;
  sweep.fn();
  state.throws = true;
  claude._subagentsBusy = true;
  sweep.fn();
  state.throws = false;
  assert.deepEqual(events.filter(([channel]) => channel === 'cli-subagent-state').map(([, , running]) => running), [true, false, false]);
  assert.equal(claude._subagentsBusy, false);
  assert.ok(ctx.logCalls.some(([, text]) => text === '[subagents] session=cached → WORKING'));
  assert.ok(ctx.logCalls.some(([, text]) => text === '[subagents] session=cached → DONE'));
  sessions.clear();
});
