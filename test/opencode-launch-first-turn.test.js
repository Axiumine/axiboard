// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-launch.ts: the first turn of a session, which the app prepares while the launch script starts the service.
const srcPaths = require('../testing/paths');
const { prepareOpencodeLaunch, onPosix, setUp, runScript } = require('../testing/opencode-launch-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const launch = require(srcPaths.file('opencode-launch'));

// --- 9. What the app does meanwhile ---

/** A file system with only what prepareOpencodeLaunch touches. */
function fakeFiles(files = {}) {
  const writes = [];
  return {
    files, writes,
    readFileSync(file) {
      if (!(file in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return files[file];
    },
    writeFileSync(file, text, options) {
      if (options?.flag === 'wx' && file in files) throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
      writes.push([file, options?.mode]);
      files[file] = text;
    },
  };
}

function fakeTimers() {
  let now = 0;
  const pending = new Set();
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  return {
    now: () => now,
    setTimeout(fn, ms) { const timer = { at: now + ms, fn }; pending.add(timer); return timer; },
    clearTimeout(timer) { pending.delete(timer); },
    /** Let what can run now run, then move the clock on, running every timer due on the way, in order. */
    async advance(ms) {
      await flush();
      const end = now + ms;
      for (;;) {
        const [next] = [...pending].filter(timer => timer.at <= end).sort((a, b) => a.at - b.at);
        if (!next) break;
        pending.delete(next);
        now = next.at;
        next.fn();
        await flush();
      }
      now = end;
      await flush();
    },
    flush,
  };
}

/** What connect(stateHome) gives prepareOpencodeLaunch, recording each step in `steps`. */
function fakeLink(steps, {
  support = 'yes', discovered = true, isReady = true, created = true, put = true, slow = {},
  chosen = ({ model, variant }) => ({ ok: true, model: model ?? 'p/default', variant }), now = 'idle', modelSet = true,
  graph = async () => 'added',
} = {}) {
  const later = async (what) => { if (slow[what]) await slow[what](); };
  return {
    service: {
      async discover() { steps.push('discover'); return discovered ? { ok: true, id: 'svc' } : { ok: false, reason: 'missing' }; },
      async supportsClientMcp() { steps.push('route'); return support; },
    },
    sessions: {
      async create(input) { steps.push(['POST', input]); await later('create'); return created ? { ok: true } : { ok: false, error: 'refused' }; },
      async setInstructions(id, folder, text) { steps.push(['PUT', id, folder, text]); await later('put'); return put ? { ok: true } : { ok: false, error: 'refused' }; },
      async choose(input) {
        const asked = { ...input };
        delete asked.waitMs;
        delete asked.signal;
        steps.push(['choose', asked]);
        return chosen(input);
      },
      async state(id, folder) { steps.push(['state', id, folder]); await later('state'); return now; },
      async setModel(id, folder, choice) { steps.push(['model', id, folder, choice]); return modelSet ? { ok: true } : { ok: false, error: 'not set' }; },
    },
    attach(folder) { steps.push(['attach', folder]); return `${folder}-real`; },
    async ready(folder) { steps.push(['ready?', folder]); await later('ready'); return isReady; },
    instructions: folder => `Instructions for ${folder}`,
    tooOld() { steps.push('too old'); },
    // The code graph's server for the folder (opencode-graph.js ensure), or null when the folder must not be named.
    graph(folder) { steps.push(['graph', folder]); return graph(folder); },
  };
}

const LAUNCH_FOLDER = '/Users/demo/data/opencode-launch/abc';
const STATE = `${LAUNCH_FOLDER}/state`;
const READY = `${LAUNCH_FOLDER}/ready`;

function prepare({ files = { [STATE]: '/Users/demo/.local/state\nrecent\n' }, link = {}, input = {}, timers = fakeTimers() } = {}) {
  const steps = [];
  const fsFake = fakeFiles(files);
  // When each file was written, on the fake clock.
  const writtenAt = [];
  const write = fsFake.writeFileSync;
  fsFake.writeFileSync = (...args) => { writtenAt.push(timers.now()); return write(...args); };
  const connected = [];
  const result = prepareOpencodeLaunch({
    launchFolder: LAUNCH_FOLDER, openCodeId: 'ses_a', directory: '/Users/demo/app', isNew: true,
    tools: true, deadlineMs: 2500, ...input,
  }, {
    fs: fsFake, timers, realpath: folder => `${folder}-real`,
    connect(stateHome) { connected.push(stateHome); steps.push('connect'); return fakeLink(steps, link); },
  });
  return { result, steps, fs: fsFake, timers, connected, writtenAt };
}

test('the order of a first turn: connection, one POST for a new session, the instructions, then ready', async () => {
  const run = prepare();
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.connected, ['/Users/demo/.local/state']);
  assert.deepEqual(run.steps, [
    'connect', 'discover', 'route', ['attach', '/Users/demo/app'], ['ready?', '/Users/demo/app-real'],
    ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: undefined, variant: undefined }],
    ['PUT', 'ses_a', '/Users/demo/app-real', 'Instructions for /Users/demo/app-real'],
  ]);
  assert.deepEqual(run.fs.writes, [[READY, 0o600]]);
});

test('a resumed session is not created: the instructions are written again, then ready', async () => {
  const run = prepare({ input: { isNew: false } });
  assert.deepEqual(await run.result, { ok: true });
  assert.equal(run.steps.some(step => step[0] === 'POST'), false);
  assert.deepEqual(run.steps.at(-1)[0], 'PUT');
  assert.deepEqual(run.fs.writes, [[READY, 0o600]]);
});

test('the model and the effort go in the one POST; without the tools there is no connection and no instructions', async () => {
  // Their names were checked with the service before the start (opencode-tools.js checkChoice).
  const run = prepare({ input: { tools: false, model: 'p/m', variant: 'high', isChecked: true, checkedIn: '/Users/demo/.local/state', deadlineMs: 9500 } });
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.steps, ['connect', 'discover', ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: 'p/m', variant: 'high' }]]);
});

test('names that could not be checked before the start are checked before the session is created, and an effort alone gets its model', async () => {
  const run = prepare({ input: { tools: false, model: 'p/m', variant: 'high', deadlineMs: 9500 } });
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.steps, ['connect', 'discover',
    ['choose', { id: 'ses_a', directory: '/Users/demo/app-real', isNew: true, model: 'p/m', variant: 'high' }],
    ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: 'p/m', variant: 'high' }]]);
  const alone = prepare({ input: { variant: 'high', deadlineMs: 9500 } });
  assert.deepEqual(await alone.result, { ok: true });
  assert.deepEqual(alone.steps.find(step => step[0] === 'POST')[1], { id: 'ses_a', directory: '/Users/demo/app-real', model: 'p/default', variant: 'high' });
  assert.ok(alone.steps.findIndex(step => step[0] === 'choose') > alone.steps.findIndex(step => step[0] === 'ready?'), 'after the tools are ready');
  // Neither: nothing is asked about the model, and a resumed session keeps its own.
  for (const isNew of [true, false]) {
    const plain = prepare({ input: { isNew } });
    assert.deepEqual(await plain.result, { ok: true });
    assert.deepEqual(plain.steps.filter(step => ['choose', 'state', 'model'].includes(step[0])), [], `new: ${isNew}`);
  }
});

test('a wrong name gives the sentence for its caller, and nothing is created or changed', async () => {
  const refusal = 'OpenCode has no model named "p/nope" for this folder. Available: p/m.';
  for (const isNew of [true, false]) {
    const run = prepare({ input: { isNew, model: 'p/nope', deadlineMs: 9500 }, link: { chosen: () => ({ ok: false, error: 'the model is not in the list', refusal }) } });
    assert.deepEqual(await run.result, { ok: false, error: 'the model is not in the list', refusal }, `new: ${isNew}`);
    assert.equal(run.steps.some(step => ['POST', 'model', 'PUT'].includes(step[0])), false);
    assert.deepEqual(run.fs.writes, [], 'no ready');
  }
  const unlisted = prepare({ input: { model: 'p/m', deadlineMs: 9500 }, link: { chosen: () => ({ ok: false, error: 'the service did not list its models' }) } });
  assert.deepEqual(await unlisted.result, { ok: false, error: 'the service did not list its models' }, 'no sentence when no name was wrong');
});

test('a resumed session gets its model before OpenCode opens it, and only while it is idle', async () => {
  const run = prepare({ input: { isNew: false, variant: 'deep', deadlineMs: 9500 } });
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.steps.slice(-4), [
    ['choose', { id: 'ses_a', directory: '/Users/demo/app-real', isNew: false, model: undefined, variant: 'deep' }],
    ['state', 'ses_a', '/Users/demo/app-real'],
    ['model', 'ses_a', '/Users/demo/app-real', { model: 'p/default', variant: 'deep' }],
    ['PUT', 'ses_a', '/Users/demo/app-real', 'Instructions for /Users/demo/app-real'],
  ]);
  assert.deepEqual(run.fs.writes, [[READY, 0o600]]);
  // Checked before the start: set as it was checked.
  const checked = prepare({ input: { isNew: false, tools: false, model: 'p/m', variant: 'high', isChecked: true, checkedIn: '/Users/demo/.local/state', deadlineMs: 9500 } });
  assert.deepEqual(await checked.result, { ok: true });
  assert.deepEqual(checked.steps, ['connect', 'discover', ['state', 'ses_a', '/Users/demo/app-real'], ['model', 'ses_a', '/Users/demo/app-real', { model: 'p/m', variant: 'high' }]]);
  // At work, waiting for the user, or not known: it is not changed, and OpenCode does not open it.
  for (const now of ['working', 'waiting', 'unknown']) {
    const busy = prepare({ input: { isNew: false, model: 'p/m', deadlineMs: 9500 }, link: { now } });
    const result = await busy.result;
    assert.equal(result.ok, false, now);
    assert.equal(result.refusal, undefined, now);
    assert.equal(busy.steps.some(step => step[0] === 'model'), false, now);
    assert.deepEqual(busy.fs.writes, [], now);
  }
  const unset = prepare({ input: { isNew: false, model: 'p/m', deadlineMs: 9500 }, link: { modelSet: false } });
  assert.deepEqual(await unset.result, { ok: false, error: 'not set' });
  assert.deepEqual(unset.fs.writes, []);
});

test('the code graph is asked for as soon as the folder is known, with the tools or without them, and a new session is not created for it alone', async () => {
  const withTools = prepare({ input: { graph: true } });
  assert.deepEqual(await withTools.result, { ok: true });
  assert.deepEqual(withTools.steps, [
    'connect', 'discover', 'route', ['attach', '/Users/demo/app'], ['graph', '/Users/demo/app-real'], ['ready?', '/Users/demo/app-real'],
    ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: undefined, variant: undefined }],
    ['PUT', 'ses_a', '/Users/demo/app-real', 'Instructions for /Users/demo/app-real'],
  ]);
  assert.deepEqual(withTools.fs.writes, [[READY, 0o600]]);

  // The tools off for the folder (agentSessions), the graph on: OpenCode creates its session itself, as without the script.
  for (const isNew of [true, false]) {
    const alone = prepare({ input: { tools: false, graph: true, isNew } });
    assert.deepEqual(await alone.result, { ok: true });
    assert.deepEqual(alone.steps, ['connect', 'discover', ['graph', '/Users/demo/app-real']], `new: ${isNew}`);
    assert.deepEqual(alone.fs.writes, [[READY, 0o600]]);
  }
  // With a model too: the graph first, then the model's own steps.
  const model = prepare({ input: { tools: false, graph: true, model: 'p/m', isChecked: true, checkedIn: '/Users/demo/.local/state', deadlineMs: 9500 } });
  assert.deepEqual(await model.result, { ok: true });
  assert.deepEqual(model.steps, ['connect', 'discover', ['graph', '/Users/demo/app-real'], ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: 'p/m', variant: undefined }]]);
  // Without it, nothing of the graph.
  const none = prepare();
  await none.result;
  assert.equal(none.steps.some(step => step[0] === 'graph'), false);
});

test('the code graph never delays the start beyond the deadline of an optional start, and never fails it', async () => {
  // A slow service: ready is written before the deadline anyway, optional and required.
  for (const [deadlineMs, extra] of [[2500, {}], [9500, { model: 'p/m', isChecked: true, checkedIn: '/Users/demo/.local/state' }]]) {
    for (const tools of [true, false]) {
      const timers = fakeTimers();
      const run = prepare({ timers, input: { graph: true, tools, deadlineMs, ...extra }, link: { graph: () => new Promise(() => {}) } });
      await timers.advance(deadlineMs + 1000);
      assert.deepEqual(await run.result, { ok: true }, `${deadlineMs}, tools ${tools}`);
      assert.deepEqual(run.fs.writes, [[READY, 0o600]]);
      // Never longer than an optional start would wait, also for a required one.
      assert.ok(run.writtenAt[0] < 2500, `ready at ${run.writtenAt[0]} ms`);
    }
  }
  // A graph that is quick does not wait at all.
  const quick = fakeTimers();
  const fast = prepare({ timers: quick, input: { graph: true } });
  await quick.advance(0);
  assert.deepEqual(await fast.result, { ok: true });
  assert.deepEqual(fast.writtenAt, [0]);
  // A service without the route, or any other failure of the graph: the start goes on.
  for (const answer of ['unavailable', 'present']) {
    const run = prepare({ input: { graph: true, tools: false }, link: { graph: async () => answer } });
    assert.deepEqual(await run.result, { ok: true }, answer);
  }
  const rejected = prepare({ input: { graph: true }, link: { graph: () => Promise.reject(new Error('no')) } });
  assert.deepEqual(await rejected.result, { ok: true });
});

test('if any step fails, ready is never created', async () => {
  for (const [name, link] of [
    ['no service', { discovered: false }], ['no route', { support: 'no' }], ['not ready', { isReady: false }],
    ['the creation', { created: false }], ['the instructions', { put: false }],
  ]) {
    const timers = fakeTimers();
    const run = prepare({ link, timers });
    await timers.advance(10_000);
    const result = await run.result;
    assert.equal(result.ok, false, name);
    assert.equal(typeof result.error, 'string', name);
    assert.deepEqual(run.fs.writes, [], name);
  }
});

test('a service without the route, or OpenCode older than 2.4.1, is said once for that service', async () => {
  const noRoute = prepare({ link: { support: 'no' } });
  await noRoute.result;
  assert.equal(noRoute.steps.filter(step => step === 'too old').length, 1);
  const old = prepare({ files: { [STATE]: '/Users/demo/.local/state\nold\n' } });
  assert.equal((await old.result).ok, false);
  assert.deepEqual(old.steps, ['connect', 'too old']);
});

test('what the script says decides: only a version below 2.4.1 is said; without the script waiting, nothing is prepared', async () => {
  for (const [kind, error] of [
    ['unknown', 'the launch script could not tell the version of OpenCode'],
    ['unstarted', "the launch script did not start OpenCode's service"],
    ['plain', "the user's shell runs its own opencode, without the launch script"],
  ]) {
    const run = prepare({ files: { [STATE]: `/Users/demo/state\n${kind}\n` } });
    assert.deepEqual(await run.result, { ok: false, error }, kind);
    assert.deepEqual(run.steps, ['connect'], `${kind}: only where the service is, for the tools to come later`);
    assert.deepEqual(run.connected, ['/Users/demo/state'], kind);
  }
});

test('after the deadline no session is created and ready is not written; the wait for the service is bounded', async () => {
  const timers = fakeTimers();
  const run = prepare({ timers, link: { slow: { ready: () => new Promise(() => {}) } } });
  await timers.advance(2500);
  assert.deepEqual(await run.result, { ok: false, error: 'the tools were not ready in time' });
  assert.equal(run.steps.some(step => step[0] === 'POST'), false);

  const late = fakeTimers();
  const slowText = prepare({ timers: late, link: { slow: { put: () => new Promise((resolve) => { late.setTimeout(resolve, 3000); }) } } });
  await late.advance(5000);
  assert.deepEqual(await slowText.result, { ok: false, error: 'it was too late to start OpenCode' });
  assert.deepEqual(slowText.fs.writes, [], 'no ready after the deadline');

  const missing = fakeTimers();
  const gone = prepare({ timers: missing, link: { discovered: false } });
  await missing.advance(2400);
  const tries = gone.steps.filter(step => step === 'discover').length;
  assert.ok(tries >= 20 && tries <= 26, `${tries} tries, every 100 ms`);
  await missing.advance(200);
  assert.deepEqual(await gone.result, { ok: false, error: 'the service was not found in time' });
});

test('the app waits for the script to say where the service is, and gives up when the session ends', async () => {
  const timers = fakeTimers();
  const files = {};
  const controller = new AbortController();
  const run = prepare({ files, timers, input: { signal: controller.signal } });
  await timers.advance(5000);
  assert.deepEqual(run.steps, []);
  files[STATE] = '/Users/demo/state\nrecent\n';
  await timers.advance(50);
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.connected, ['/Users/demo/state']);

  const ended = fakeTimers();
  const stopped = new AbortController();
  const never = prepare({ files: {}, timers: ended, input: { signal: stopped.signal } });
  await ended.advance(1000);
  stopped.abort();
  await ended.advance(50);
  assert.deepEqual(await never.result, { ok: false, error: 'the launch script did not say where the service is' });

  const forever = fakeTimers();
  const limited = prepare({ files: {}, timers: forever });
  await forever.advance(60_000);
  assert.equal((await limited.result).ok, false, 'not forever either');
});

test('once the session has ended, nothing is created for it', async () => {
  const timers = fakeTimers();
  const ended = new AbortController();
  let finishReady = null;
  const run = prepare({ timers, input: { signal: ended.signal }, link: { slow: { ready: () => new Promise((resolve) => { finishReady = resolve; }) } } });
  await timers.advance(10);
  ended.abort();
  finishReady();
  assert.deepEqual(await run.result, { ok: false, error: 'the session ended' });
  assert.equal(run.steps.some(step => step[0] === 'POST' || step[0] === 'PUT'), false);
  assert.deepEqual(run.fs.writes, []);
});

test('a state file that is not a folder and a word is not used', async () => {
  for (const text of ['relative/state\nrecent\n', '\nrecent\n', `/Users/demo/\0x\nrecent\n`, `/${'x'.repeat(5000)}\nrecent\n`, '/Users/demo/state\nmaybe\n',
    '/Users/demo/state\nconstructor\n', '/Users/demo/state\ntoString\n', '/Users/demo/state\n__proto__\n', '/Users/demo/state\nhasOwnProperty\n']) {
    const timers = fakeTimers();
    const run = prepare({ files: { [STATE]: text }, timers });
    await timers.advance(60_000);
    assert.equal((await run.result).ok, false, JSON.stringify(text.slice(0, 30)));
    assert.deepEqual(run.connected, []);
  }
});

// --- Both together ---

test('a first turn with the real script: the service starts, the app creates the session and its text, then OpenCode starts', onPosix, async (t) => {
  const setup = setUp(t, { env: { XDG_STATE_HOME: '/Users/demo/state' } });
  const steps = [];
  // Required: OpenCode can then only start at the app's signal, however slow the computer is.
  const done = runScript('/bin/sh', setup, { mode: 'required', args: ['--session', 'ses_a', '--prompt', 'Task:\nHi'] });
  const prepared = prepareOpencodeLaunch({
    launchFolder: setup.folder, openCodeId: 'ses_a', directory: setup.dir, isNew: true, tools: true, deadlineMs: launch.REQUIRED_DEADLINE_MS,
  }, {
    fs, realpath: fs.realpathSync, timers: { setTimeout, clearTimeout, now: Date.now },
    connect(stateHome) { steps.push(['connect', stateHome, setup.log().length]); return fakeLink(steps); },
  });
  const result = await done;
  assert.deepEqual(await prepared, { ok: true });
  assert.equal(result.code, 0);
  const log = setup.log();
  assert.deepEqual(log.map(entry => (entry.service ? entry.service[0] : 'tui')), ['get', 'start', 'tui']);
  assert.deepEqual(steps[0], ['connect', '/Users/demo/state', 2], 'the app connects once the service has started');
  assert.deepEqual(steps.slice(-2).map(step => step[0]), ['POST', 'PUT']);
  assert.deepEqual(log.at(-1).tui, ['--session', 'ses_a', '--prompt', 'Task:\nHi'], "OpenCode started at the app's signal");
});

test("names checked with another service than the one the script names are checked again", async () => {
  // The app asked the service of its own state folder before the start; the session's shell has another one.
  const run = prepare({ input: { tools: false, model: 'p/m', variant: 'high', isChecked: true, checkedIn: '/Users/demo/other-state', deadlineMs: 9500 } });
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.steps, ['connect', 'discover',
    ['choose', { id: 'ses_a', directory: '/Users/demo/app-real', isNew: true, model: 'p/m', variant: 'high' }],
    ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: 'p/m', variant: 'high' }]]);
});

test("a resumed session's model is not set once the deadline has passed", async () => {
  const timers = fakeTimers();
  const run = prepare({
    timers, input: { isNew: false, tools: false, model: 'p/m', isChecked: true, checkedIn: '/Users/demo/.local/state', deadlineMs: 9500 },
    link: { slow: { state: () => new Promise((resolve) => { timers.setTimeout(resolve, 10_000); }) } },
  });
  await timers.advance(11_000);
  assert.deepEqual(await run.result, { ok: false, error: 'it was too late to set the model' });
  assert.equal(run.steps.some(step => step[0] === 'model'), false);
  assert.deepEqual(run.fs.writes, []);
});

test('checked again with another service, an effort chosen alone takes its model from that service, not from the first one', async () => {
  // The app's own service gave its folder's model (p/default) before the start; the script names another service.
  const run = prepare({ input: {
    tools: false, model: 'p/default', variant: 'high', asked: { model: undefined, variant: 'high' },
    isChecked: true, checkedIn: '/Users/demo/other-state', deadlineMs: 9500,
  }, link: { chosen: ({ model, variant }) => ({ ok: true, model: model ?? 'q/theirs', variant }) } });
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.steps.find(step => step[0] === 'choose')[1], { id: 'ses_a', directory: '/Users/demo/app-real', isNew: true, model: undefined, variant: 'high' });
  assert.deepEqual(run.steps.find(step => step[0] === 'POST')[1], { id: 'ses_a', directory: '/Users/demo/app-real', model: 'q/theirs', variant: 'high' });
});
