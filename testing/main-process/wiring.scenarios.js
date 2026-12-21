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

const db = () => require(h.src('db.ts'));
let shared;
const boot = async () => {
  shared ||= await h.bootMain({ before: () => db().setSetting('global', {}) });
  await shared.flush();
  return shared;
};

/** The dependencies a module is wired with: an object's own values (getters read) or what a lazy `() => ({...})` answers. */
function dependencies(call) {
  const out = [];
  for (const arg of call.args) {
    const bag = typeof arg === 'function' && arg.length === 0 ? arg() : arg;
    if (!bag || typeof bag !== 'object' || Array.isArray(bag)) continue;
    for (const name of Object.keys(Object.getOwnPropertyDescriptors(bag))) out.push([name, bag[name]]);
  }
  return out;
}

test('every dependency main wires into an ipc or app module has a value', async () => {
  const ctx = await boot();
  const wired = ctx.calls.filter((call) => /^(ipc|app)\//.test(call.key) && (call.name === 'register' || /^create/.test(call.name)));
  assert.ok(wired.length > 30, `only ${wired.length} wired modules`);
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
  assert.equal(sessions.STOP_NOT_CONFIRMED, require(h.src('session-control.ts')).STOP_NOT_CONFIRMED);
});

test('the projects module is told what a harness and a Claude account are, and where the plans are', async () => {
  const ctx = await boot();
  const options = ctx.first('init', 'projects').args[0];
  assert.equal(options.isHarnessId('claude'), true);
  assert.equal(options.isHarnessId('nothing'), false);
  assert.equal(options.isClaudeAccount('default'), true);
  assert.equal(options.isClaudeAccount('nothing'), false);
  assert.deepEqual(options.claudePlanDirs(), [path.join(os.homedir(), '.claude', 'plans')]);
  assert.equal(options.plansDir, path.join(os.homedir(), '.claude', 'plans'));
});

test('the session indexer reports its status and changes to the renderer, and its errors to the log', async () => {
  const ctx = await boot();
  const { indexer } = ctx.first('init', 'session-cache').args[0];
  ctx.logCalls.length = 0;
  indexer.onStatus('Indexing', 'busy');
  indexer.onChanged();
  indexer.onError(new Error('index broke'));
  const error = ctx.logCalls.find(([level]) => level === 'error');
  assert.equal(error[1], '[indexer]');
  assert.equal(error[2].message, 'index broke');
  assert.ok(ctx.windows.some((w) => w.webContents.sent.some(([channel]) => channel === 'projects-changed' || channel === 'status-update' || channel === 'sessions-changed')));
});

test('the code graph client is told where to look, what environment to use and who asks', async () => {
  const ctx = await boot();
  const options = ctx.fakes.cbm.options;
  assert.equal(options.cwd(), os.homedir());
  assert.deepEqual(options.clientInfo, { name: 'axiboard', version: '9.9.9' });
  assert.equal(typeof options.env().PATH, 'string');
  // Where the binary is looked for follows the program path chosen in the app's settings, each time it is asked.
  assert.equal(ctx.fakes.cbm.locateOptions.configured(), require(h.src('knowledge.ts')).globalSettings().binaryPath);
  assert.deepEqual(options.locate({ fresh: true }), { path: '/opt/cbm/bin' });
});

test('the Node Knowledge tab follows the git graph, the brief and the OpenCode service', async () => {
  const ctx = await boot();
  const options = ctx.first('init', 'knowledge').args[0];
  assert.equal(options.cbmDir(), path.join(ctx.electron.app.getPath('userData'), 'cbm'));
  const watched = [];
  const gitGraph = require(h.src('git-graph-service.ts'));
  ctx.stubs['git-graph-service.ensureRepoWatch'] = (dir) => { watched.push(dir); };
  options.watchRepo('/repo/one');
  assert.deepEqual(watched, ['/repo/one']);
  delete ctx.stubs['git-graph-service.ensureRepoWatch'];
  assert.equal(typeof gitGraph.ensureRepoWatch, 'function');
  const calls = [];
  ctx.stubs['projects.syncProjectBrief'] = (id) => { calls.push(id); };
  options.syncBrief('p1');
  assert.deepEqual(calls, ['p1']);
  delete ctx.stubs['projects.syncProjectBrief'];
  options.onGraphOff('p1', ['/a'], ['/b']);
  assert.deepEqual(ctx.fakes.opencode.calls.find(([name]) => name === 'graphOff'), ['graphOff', ['/a'], ['/b']]);
});

test('the OpenCode tools are given the harness, the caller check, the settings and the stored text', async () => {
  const ctx = await boot();
  const options = ctx.fakes.opencode.options;
  assert.equal(options.home, os.homedir());
  assert.equal(typeof options.harness().newSessionId, 'function');
  assert.equal(options.settingsFor('/nowhere').agentSessions !== undefined, true);
  assert.equal(options.texts.has('no-such-session'), false);
  assert.equal(typeof options.checkCaller, 'function');
});

test('the activity hears of what the indexer read, the tools of the sessions reach it, and a history goes to the downloads', async () => {
  const ctx = await boot();
  const wired = ctx.first('createActivity', 'app/activity-wiring');
  const { indexer } = ctx.first('init', 'session-cache').args[0];
  indexer.onActivity({ read: 0, left: 0 });
  assert.equal(wired.args[1].downloads(), ctx.electron.app.getPath('downloads'));
  assert.equal(wired.args[1].appVersion, ctx.electron.app.getVersion());
  assert.equal(ctx.first('createSessionControl').args[0].app.activity(), wired.result);
});
