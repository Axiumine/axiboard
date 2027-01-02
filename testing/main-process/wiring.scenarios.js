// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What main.ts hands to the modules it wires: every dependency it names resolves
// to a value (a name read before its declaration, or one that was renamed, shows
// as undefined), and the small callbacks it writes answer as the modules expect.
// Run by test/main-process-wiring.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
/** @type {Ctx | undefined} */
let shared;
const boot = async () => {
  shared ||= await h.bootMain({ before: () => db().setSetting('global', {}) });
  await shared.flush();
  return shared;
};

/** @returns {call is import('./types').WiredCall} a module that was wired, not a call noted as a list @param {import('./types').WiredCall | unknown[]} call */
const isWiring = (call) => !Array.isArray(call);

/** @typedef {{ onStatus(text: string, state: string): void, onChanged(): void, onError(error: Error): void, onActivity(progress: { read: number, left: number }): void }} IndexerReports */

/** @returns {value is IndexerReports} true for the indexer main made, which tells what it does through these @param {unknown} value */
const isIndexerReports = (value) => h.isRecord(value) && ['onStatus', 'onChanged', 'onError', 'onActivity'].every((name) => typeof value[name] === 'function');

const indexerOf = (/** @type {Ctx} */ ctx) => {
  const indexer = ctx.first('init', 'session-cache').args[0].indexer;
  if (!isIndexerReports(indexer)) throw new Error('the session cache was not given the indexer');
  return indexer;
};

/** @returns {value is () => unknown} a function that takes nothing @param {unknown} value */
const isGetter = (value) => typeof value === 'function' && value.length === 0;

/** The dependencies a module is wired with: an object's own values (getters read) or what a lazy `() => ({...})` answers. What a class made is one dependency, and its fields are its own. */
function dependencies(/** @type {import('./types').WiredCall} */ call) {
  /** @type {[string, unknown][]} */
  const out = [];
  for (const arg of call.args) {
    const bag = isGetter(arg) ? arg() : arg;
    if (!bag || typeof bag === 'function' || !h.isRecord(bag) || Array.isArray(bag) || bag.constructor?.name !== 'Object') continue;
    for (const name of Object.keys(Object.getOwnPropertyDescriptors(bag))) out.push([name, bag[name]]);
  }
  return out;
}

test('every dependency main wires into an ipc or app module has a value', async () => {
  const ctx = await boot();
  const wired = ctx.calls.filter(isWiring).filter((call) => /^(ipc|app)\//.test(call.key) && (call.name === 'register' || /^create/.test(call.name)));
  assert.ok(wired.length > 30, `only ${wired.length} wired modules`);
  /** @type {string[]} */
  const missing = [];
  let read = 0;
  for (const call of wired) {
    for (const [name, value] of dependencies(call)) {
      read += 1;
      if (value === undefined) missing.push(`${call.key}.${name}`);
    }
  }
  assert.ok(read > 300, `only ${read} dependencies read`);
  assert.deepEqual(missing, []);
});

test('a lazy dependency read twice gives the same value, and the front session can be set', async () => {
  const ctx = await boot();
  const sessions = ctx.first('register', 'ipc/sessions').args[1];
  assert.equal(sessions.frontSessionId, null);
  sessions.frontSessionId = 'front-1';
  assert.equal(ctx.first('register', 'ipc/sessions').args[1].frontSessionId, 'front-1');
  sessions.frontSessionId = null;
  assert.equal(sessions.activeSessions, sessions.activeSessions);
  /** @type {typeof import('../../src/main/session-control')} */
  const sessionControl = require(h.src('session-control.ts'));
  assert.equal(sessions.STOP_NOT_CONFIRMED, sessionControl.STOP_NOT_CONFIRMED);
});

test('the projects module is told what a harness and a Claude account are, and where the plans are', async () => {
  const ctx = await boot();
  const options = h.having(ctx.first('init', 'projects').args[0], 'isHarnessId', 'isClaudeAccount', 'claudePlanDirs');
  assert.equal(options.isHarnessId('claude'), true);
  assert.equal(options.isHarnessId('nothing'), false);
  assert.equal(options.isClaudeAccount('default'), true);
  assert.equal(options.isClaudeAccount('nothing'), false);
  assert.deepEqual(options.claudePlanDirs(), [path.join(os.homedir(), '.claude', 'plans')]);
  assert.equal(options.plansDir, path.join(os.homedir(), '.claude', 'plans'));
});

test('the session indexer reports its status and changes to the renderer, and its errors to the log', async () => {
  const ctx = await boot();
  const indexer = indexerOf(ctx);
  ctx.logCalls.length = 0;
  indexer.onStatus('Indexing', 'busy');
  indexer.onChanged();
  indexer.onError(new Error('index broke'));
  const error = h.need(ctx.logCalls.find(([level]) => level === 'error'));
  assert.equal(error[1], '[indexer]');
  assert.equal(h.record(error[2]).message, 'index broke');
  assert.ok(ctx.windows.some((w) => w.webContents.sent.some(([channel]) => channel === 'projects-changed' || channel === 'status-update' || channel === 'sessions-changed')));
});

test('the code graph client is told where to look, what environment to use and who asks', async () => {
  const ctx = await boot();
  /** @type {{ cwd(): string; env(): NodeJS.ProcessEnv; locate(options: { fresh: boolean }): unknown; clientInfo?: object }} */
  const options = h.having(h.need(ctx.fakes.cbm.options), 'cwd', 'env');
  assert.equal(options.cwd(), os.homedir());
  assert.deepEqual(options.clientInfo, { name: 'axiboard', version: '9.9.9' });
  assert.equal(typeof options.env().PATH, 'string');
  // Where the binary is looked for follows the program path chosen in the app's settings, each time it is asked.
  /** @type {import('../../src/main/main-types').KnowledgeModule} */
  const knowledge = require(h.src('knowledge.ts'));
  assert.equal(h.having(h.need(ctx.fakes.cbm.locateOptions), 'configured').configured(), knowledge.globalSettings().binaryPath);
  assert.deepEqual(options.locate({ fresh: true }), { path: '/opt/cbm/bin' });
});

test('the Node Knowledge tab follows the git graph, the brief and the OpenCode service', async () => {
  const ctx = await boot();
  const options = ctx.first('init', 'knowledge').args[0];
  assert.equal(options.cbmDir(), path.join(ctx.electron.app.getPath('userData'), 'cbm'));
  /** @type {string[]} */
  const watched = [];
  /** @type {typeof import('../../src/main/git-graph-service')} */
  const gitGraph = require(h.src('git-graph-service.ts'));
  ctx.stubs['git-graph-service.ensureRepoWatch'] = (/** @type {string} */ dir) => {
    watched.push(dir);
  };
  options.watchRepo('/repo/one');
  assert.deepEqual(watched, ['/repo/one']);
  delete ctx.stubs['git-graph-service.ensureRepoWatch'];
  assert.equal(typeof gitGraph.ensureRepoWatch, 'function');
  /** @type {string[]} */
  const calls = [];
  ctx.stubs['projects.syncProjectBrief'] = (/** @type {string} */ id) => {
    calls.push(id);
  };
  options.syncBrief('p1');
  assert.deepEqual(calls, ['p1']);
  delete ctx.stubs['projects.syncProjectBrief'];
  options.onGraphOff('p1', ['/a'], ['/b']);
  assert.deepEqual(
    ctx.fakes.opencode.calls.find(([name]) => name === 'graphOff'),
    ['graphOff', ['/a'], ['/b']],
  );
});

test('the OpenCode tools are given the harness, the caller check, the settings and the stored text', async () => {
  const ctx = await boot();
  const options = h.need(ctx.fakes.opencode.options);
  assert.equal(options.home, os.homedir());
  assert.equal(typeof h.record(options.harness()).newSessionId, 'function');
  assert.equal(h.record(options.settingsFor('/nowhere')).agentSessions !== undefined, true);
  assert.equal(options.texts.has('no-such-session'), false);
  assert.equal(typeof options.checkCaller, 'function');
});

test('the activity hears of what the indexer read, the tools of the sessions reach it, and a history goes to the downloads', async () => {
  const ctx = await boot();
  const wired = ctx.first('createActivity', 'app/activity-wiring');
  indexerOf(ctx).onActivity({ read: 0, left: 0 });
  assert.equal(wired.args[1].downloads(), ctx.electron.app.getPath('downloads'));
  assert.equal(wired.args[1].appVersion, ctx.electron.app.getVersion());
  assert.equal(h.need(ctx.first('createSessionControl').args[0].app).activity(), wired.result);
});

test('the windows are told when the scheduled tasks changed by themselves', async () => {
  const ctx = await boot();
  const wired = ctx.first('createSchedules', 'app/schedule-wiring');
  const told = () => ctx.windows.flatMap((w) => w.webContents.sent).filter(([channel]) => channel === 'projects-changed').length;
  const before = told();
  wired.args[0].notify();
  assert.equal(told(), before + 1);
});

test('the windows are told that the sessions changed when a side question was asked', async () => {
  const ctx = await boot();
  const [options] = ctx.first('createClaudeHome', 'app/claude-accounts-wiring').args;
  const told = () => ctx.windows.flatMap((w) => w.webContents.sent).filter(([channel, scope]) => channel === 'projects-changed' && scope === 'sessions').length;
  const before = told();
  options.sideQuestionsChanged();
  assert.equal(told(), before + 1);
});

test('the apps outside Axiboard reach the tunnels and the remote access of main', async () => {
  const ctx = await boot();
  const deps = h.record(ctx.first('createExternalApps', 'app/external-apps-wiring').args[0]);
  const call = (/** @type {string} */ name) => {
    const dependency = deps[name];
    if (typeof dependency !== 'function') throw new Error(`no ${name}`);
    return h.record(dependency());
  };
  assert.equal(typeof call('tunnels').routes, 'function');
  assert.equal(typeof call('remoteAccess').enabled, 'boolean');
});

test('once the sessions herdr-core kept running are picked up, the windows read the lists again', async () => {
  let release = () => {};
  /** @type {Promise<void>} */
  const gate = new Promise((resolve) => {
    release = () => resolve();
  });
  const pty = { record: null, detach: true, kill() {}, onData() {}, onExit() {}, write() {}, resize() {} };
  const ctx = await h.bootMain({
    before: (c) => {
      db().setSetting('global', {});
      c.fakes.hc.found = { path: '/opt/hc', version: '1.2.3', source: 'installed' };
      c.fakes.hc.gate = gate;
      c.fakes.hc.records = [{ cwd: '/work/a', labels: { sid: 'kept-1', kind: 'terminal', projectPath: '/work/a' } }];
      c.fakes.hc.engine.adopt = async () => pty;
    },
  });
  await ctx.flush();
  const told = () => ctx.windows.flatMap((w) => w.webContents.sent).filter(([channel]) => channel === 'projects-changed').length;
  const before = told();
  release();
  await ctx.until(() => told() > before, 'the lists to be read again');
  assert.equal(ctx.first('init', 'session-cache').args[0].activeSessions.has('kept-1'), true);
});
