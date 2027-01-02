// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A session with no conversation yet, started again from a paired device (remote-restart.ts, remote-launch.ts) with what
// it was started with (app/session-launches.ts), which the device is not told whole.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createRemoteApi } = require(paths.file('remote-api'));
const { createSessionLauncher, isRunning } = require(paths.file('remote-launch'));
const { offerRestart } = require(paths.file('src/main/remote-restart'));
const { createSessionLaunches } = require(paths.file('src/main/app/session-launches'));
const { createLaunchHelpers } = require(paths.file('src/main/app/open-terminal-launch'));
const sessionConfig = require(paths.file('public/session-config'));

const PROMPT = 'Fix the cart, my token is in the notes';
const OPTIONS = { runtime: 'codex', codexModel: 'gpt-5', initialPrompt: PROMPT, forkFrom: 'other', projectId: 'shop', planItem: { itemText: 'x' }, scheduleId: 'nightly' };

/** The app around one session, 's1', that started with OPTIONS and wrote nothing. `stops`: what its stop answers, and whether it then ends. */
function world({ running = false, stops = { ok: true }, ends = true, launched = true } = {}) {
  const active = new Map(running ? [['s1', { exited: false }]] : []);
  const rows = new Map();
  const launches = createSessionLaunches();
  const cached = (id) => rows.get(id) ?? null;
  if (launched) launches.remember('s1', OPTIONS, cached, 'inside');
  if (launched) launches.startedIn('s1', '/code/shop');
  const opened = [];
  const waits = [];
  const launchKept = (id) => launches.again(id, cached);
  const launcher = createSessionLauncher({
    openTerminal: async (...args) => (opened.push(args), { ok: true }),
    effectiveSettings: () => ({}),
    sessionConfig,
    getCachedSession: cached,
    activeSessions: active,
    launchKept,
  });
  offerRestart({
    launchKept,
    isRunning: (id) => isRunning(active, id),
    stop: async (id) => {
      // As the app does when its user stops a session: what it was started with goes.
      launches.forget(id);
      if (ends) active.delete(id);
      return stops;
    },
    launch: (spec, trusted) => launcher.launch(spec, trusted),
    wait: async (ms) => waits.push(ms),
  });
  const api = createRemoteApi({ getHandler: () => null });
  const ask = async (method, ...params) => (await api.call(method, params, { device: { id: 'phone', name: 'Phone' } })).result;
  return { ask, opened, launcher, launches, rows, waits, active };
}

test('a device is told where the session ran, its CLI and the options that CLI reads, and never its first prompt', async () => {
  const { ask, rows } = world();
  assert.deepEqual(await ask('get-session-launch', 's1'), { runtime: 'codex', projectPath: '/code/shop', options: { codexModel: 'gpt-5' } });
  assert.equal(await ask('get-session-launch', 'unknown'), null);
  rows.set('s1', { projectPath: '/code/shop' });
  assert.equal(await ask('get-session-launch', 's1'), null, 'it has a conversation by now');
});

test('one started with no options is a Claude session of its folder', async () => {
  const { ask, launches } = world();
  launches.remember('plain', null);
  assert.equal(
    launches.again('plain', () => null),
    null,
    'its folder is not known',
  );
  assert.equal(
    launches.again(7, () => null),
    null,
  );
  launches.startedIn('plain', '/code/site');
  launches.startedIn('nobody', '/code/site');
  assert.deepEqual(await ask('get-session-launch', 'plain'), { runtime: 'claude', projectPath: '/code/site', options: {} });
});

test('one that ended before its first message starts again under its id, with its prompt, and with what was chosen over it', async () => {
  const { launcher, opened } = world();
  assert.deepEqual(await launcher.launch({ mode: 'resume', sessionId: 's1', options: { codexModel: 'gpt-5-mini' } }, { origin: 'phone' }), { sessionId: 's1' });
  const [[id, folder, isNew, options]] = opened;
  assert.deepEqual([id, folder, isNew], ['s1', '/code/shop', false]);
  assert.deepEqual([options.runtime, options.codexModel, options.initialPrompt, options.forkFrom, options.projectId, options.unattended], ['codex', 'gpt-5-mini', PROMPT, 'other', 'shop', true]);
  // Its plan item and its task were recorded by its first start.
  assert.deepEqual([options.planItem, options.scheduleId, options.origin], [undefined, undefined, undefined]);
});

test('it is not forked, nor started twice, nor started when nothing is known of it', async () => {
  const { launcher, opened } = world({ running: true });
  assert.match((await launcher.launch({ mode: 'fork', sessionId: 's1' })).error, /no saved conversation/);
  assert.deepEqual(await launcher.launch({ mode: 'resume', sessionId: 's1' }), { sessionId: 's1', alreadyRunning: true });
  assert.match((await launcher.launch({ mode: 'resume', sessionId: 'unknown' })).error, /no saved conversation/);
  assert.match((await launcher.launch({ mode: 'resume' })).error, /no saved conversation/);
  assert.deepEqual(opened, []);
});

test('one that runs is stopped, waited for and started again with what it had', async () => {
  const { ask, opened, waits } = world({ running: true });
  assert.deepEqual(await ask('start-session-again', 's1'), { sessionId: 's1' });
  assert.deepEqual([opened[0][0], opened[0][3].initialPrompt, waits], ['s1', PROMPT, []]);
  const ended = world();
  assert.deepEqual(await ended.ask('start-session-again', 's1'), { sessionId: 's1' });
});

test('one that does not stop is not started a second time, and the device is told why', async () => {
  const refused = world({ running: true, ends: false, stops: { ok: false, error: 'It is not responding.' } });
  assert.deepEqual(await refused.ask('start-session-again', 's1'), { error: 'It is not responding.' });
  const stuck = world({ running: true, ends: false });
  assert.deepEqual(await stuck.ask('start-session-again', 's1'), { error: 'The session did not stop, so it was not started again.' });
  assert.equal(stuck.waits.length, 20);
  const unknown = world({ running: true, launched: false });
  assert.match((await unknown.ask('start-session-again', 's1')).error, /no longer has what this session was started with/);
  assert.deepEqual([refused.opened, stuck.opened, unknown.opened, unknown.active.size], [[], [], [], 1]);
});

test('the folder is kept with what the window asked for, through a start that gives nothing new', () => {
  const { recordLaunchLink } = createLaunchHelpers(() => ({ projects: { recordSessionLaunch: () => true }, log: { error: () => {} } }));
  const { sessionLaunches } = require(paths.file('src/main/app/session-launches'));
  const start = (asked, projectPath) => recordLaunchLink('again-1', { startFresh: true, isPlainTerminal: false, asked, engine: 'inside', ...(projectPath && { projectPath }) });
  start({ model: 'opus' }, '/code/shop');
  start({ model: 'sonnet' });
  assert.deepEqual(
    sessionLaunches.again('again-1', () => null),
    { projectPath: '/code/shop', options: { model: 'sonnet' } },
  );
});

test('what the app kept of a start is found by its session, as long as it has no transcript', () => {
  const { launchKeptWith } = require(paths.file('src/main/app/restart-wiring'));
  const { sessionLaunches } = require(paths.file('src/main/app/session-launches'));
  sessionLaunches.remember('kept-1', { model: 'opus' });
  sessionLaunches.startedIn('kept-1', '/code/shop');
  const rows = new Map();
  const launchKept = launchKeptWith((id) => rows.get(id) ?? null);
  assert.deepEqual(launchKept('kept-1'), { projectPath: '/code/shop', options: { model: 'opus' } });
  assert.equal(launchKept('never-started'), null);
  rows.set('kept-1', { sessionId: 'kept-1' });
  assert.equal(launchKept('kept-1'), null);
});
