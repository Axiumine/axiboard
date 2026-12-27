// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-launch.ts: the first turn of a session, which the app prepares while the launch script starts the service.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LAUNCH_FOLDER, prepare, fakeTimers, STATE } = require('./helpers/opencode-launch-first-turn-world');
const READY = `${LAUNCH_FOLDER}/ready`;

test('the order of a first turn: connection, one POST for a new session, the instructions, then ready', async () => {
  const run = prepare();
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.connected, ['/Users/demo/.local/state']);
  assert.deepEqual(run.steps, ['connect', 'discover', 'route', ['attach', '/Users/demo/app'], ['ready?', '/Users/demo/app-real'], ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: undefined, variant: undefined }], ['PUT', 'ses_a', '/Users/demo/app-real', 'Instructions for /Users/demo/app-real']]);
  assert.deepEqual(run.fs.writes, [[READY, 0o600]]);
});

test('a resumed session is not created: the instructions are written again, then ready', async () => {
  const run = prepare({ input: { isNew: false } });
  assert.deepEqual(await run.result, { ok: true });
  assert.equal(
    run.steps.some((step) => step[0] === 'POST'),
    false,
  );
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
  assert.deepEqual(run.steps, ['connect', 'discover', ['choose', { id: 'ses_a', directory: '/Users/demo/app-real', isNew: true, model: 'p/m', variant: 'high' }], ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: 'p/m', variant: 'high' }]]);
  const alone = prepare({ input: { variant: 'high', deadlineMs: 9500 } });
  assert.deepEqual(await alone.result, { ok: true });
  assert.deepEqual(alone.steps.find((step) => step[0] === 'POST')[1], { id: 'ses_a', directory: '/Users/demo/app-real', model: 'p/default', variant: 'high' });
  assert.ok(alone.steps.findIndex((step) => step[0] === 'choose') > alone.steps.findIndex((step) => step[0] === 'ready?'), 'after the tools are ready');
  // Neither: nothing is asked about the model, and a resumed session keeps its own.
  for (const isNew of [true, false]) {
    const plain = prepare({ input: { isNew } });
    assert.deepEqual(await plain.result, { ok: true });
    assert.deepEqual(
      plain.steps.filter((step) => ['choose', 'state', 'model'].includes(step[0])),
      [],
      `new: ${isNew}`,
    );
  }
});

test('a wrong name gives the sentence for its caller, and nothing is created or changed', async () => {
  const refusal = 'OpenCode has no model named "p/nope" for this folder. Available: p/m.';
  for (const isNew of [true, false]) {
    const run = prepare({ input: { isNew, model: 'p/nope', deadlineMs: 9500 }, link: { chosen: () => ({ ok: false, error: 'the model is not in the list', refusal }) } });
    assert.deepEqual(await run.result, { ok: false, error: 'the model is not in the list', refusal }, `new: ${isNew}`);
    assert.equal(
      run.steps.some((step) => ['POST', 'model', 'PUT'].includes(step[0])),
      false,
    );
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
    assert.equal(
      busy.steps.some((step) => step[0] === 'model'),
      false,
      now,
    );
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
    'connect',
    'discover',
    'route',
    ['attach', '/Users/demo/app'],
    ['graph', '/Users/demo/app-real'],
    ['ready?', '/Users/demo/app-real'],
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
  assert.equal(
    none.steps.some((step) => step[0] === 'graph'),
    false,
  );
});

test('the code graph never delays the start beyond the deadline of an optional start, and never fails it', async () => {
  // A slow service: ready is written before the deadline anyway, optional and required.
  for (const [deadlineMs, extra] of [
    [2500, {}],
    [9500, { model: 'p/m', isChecked: true, checkedIn: '/Users/demo/.local/state' }],
  ]) {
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
    ['no service', { discovered: false }],
    ['no route', { support: 'no' }],
    ['not ready', { isReady: false }],
    ['the creation', { created: false }],
    ['the instructions', { put: false }],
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
  assert.equal(noRoute.steps.filter((step) => step === 'too old').length, 1);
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
