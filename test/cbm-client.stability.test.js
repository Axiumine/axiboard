// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cbm-client.ts when codebase-memory-mcp stops answering. CBM answers one request at a time: while a call runs it
// answers nothing, a ping included, until the call ends. So a request that times out is only rejected, and the session
// is ended only when it said nothing at all for minutes, counted from the oldest request it owes an answer to, with no
// longer request waiting and no index job followed, or when Restart (reset()) asks for it. Against a fake, never the
// real program.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('stream');
const { EventEmitter } = require('events');
const readline = require('readline');

const { createCbmClient } = require(srcPaths.file('cbm-client'));

const quiet = { warn() {}, info() {}, error() {} };
const FOUND = { path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', ok: true, source: 'installed' };
const forever = () => new Promise(() => {});
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MINUTE = 60_000;

/**
 * A fake server; `handlers[method](params, { child, index })` answers, `index` counting the sessions started. With `serial`
 * it answers one request at a time, as CBM does: a request waits in line until the one before it is answered.
 */
function fakeSpawn(handlers, serial) {
  const spawned = [];
  const spawnImpl = () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.received = [];
    child.killed = false;
    child.kill = () => {
      if (child.killed) return;
      child.killed = true;
      setImmediate(() => child.emit('exit', null, 'SIGTERM'));
    };
    const index = spawned.length;
    let line = Promise.resolve();
    readline.createInterface({ input: child.stdin }).on('line', (text) => {
      const msg = JSON.parse(text);
      child.received.push(msg);
      if (msg.id == null || !msg.method) return;
      const handler = handlers[msg.method];
      const say = (body) => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...body }) + '\n');
      const answerIt = async () => {
        if (!handler) return say({ error: { code: -32601, message: 'Method not found' } });
        try {
          say({ result: await handler(msg.params, { child, index }) });
        } catch (err) {
          say({ error: { code: -32000, message: err.message } });
        }
      };
      if (serial) line = line.then(answerIt);
      else void answerIt();
    });
    spawned.push(child);
    return child;
  };
  return { spawnImpl, spawned };
}

const INIT = { initialize: () => ({ serverInfo: { name: 'codebase-memory-mcp', version: '0.12.1' } }) };
const asked = (child, method) => child.received.filter((msg) => msg.method === method).length;
const answer = (what) => ({ structuredContent: what });

/** A client over a fake server, with a clock the test moves, and short real time limits. */
function makeClient(handlers, options = {}, serial = false) {
  const clock = { t: 0 };
  const { spawnImpl, spawned } = fakeSpawn({ ...INIT, ...handlers }, serial);
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet, callTimeoutMs: 30, now: () => clock.t, ...options });
  return { client, spawned, clock };
}

test('a request that times out on a session busy with a call is only rejected: the session is not asked, not ended, and answers on', async () => {
  const { client, spawned } = makeClient(
    {
      'tools/call': (params) => (params.name === 'slow' ? wait(120).then(() => answer({ slow: true })) : answer({ fast: true })),
      ping: () => ({}),
    },
    {},
    true,
  );
  await assert.rejects(client.call('slow'), (err) => err.code === 'cbm-timeout');
  await wait(20);
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].killed, false);
  assert.equal(client.status().running, true);
  assert.equal(client.status().error, null);
  assert.equal(asked(spawned[0], 'ping'), 0, 'a ping would wait behind the call');
  assert.deepEqual(await client.call('fast', {}, { timeoutMs: 60_000 }), { fast: true }, 'the same session answers once the call has ended');
  assert.equal(spawned.length, 1);
  client.stop();
});

test('a session that said nothing for less than five minutes is not ended, and one that said nothing for five minutes is, at the next call', async () => {
  const { client, spawned, clock } = makeClient({ 'tools/call': (params) => (params.name === 'a' ? forever() : answer({ ok: true })) });
  await assert.rejects(client.call('a'), (err) => err.code === 'cbm-timeout');
  clock.t = 5 * MINUTE - 1;
  assert.deepEqual(await client.call('b'), { ok: true });
  assert.equal(spawned.length, 1, 'four minutes and fifty-nine seconds: kept, and it answered');
  const again = client.call('a');
  await wait(10);
  clock.t += 5 * MINUTE - 1;
  await assert.rejects(again, (err) => err.code === 'cbm-timeout');
  assert.equal(spawned[0].killed, false);
  clock.t += 1;
  assert.equal(spawned.length, 1);
  assert.deepEqual(await client.call('b'), { ok: true });
  assert.equal(spawned.length, 2, 'five minutes since the call that was not answered: a new session');
  assert.equal(spawned[0].killed, true);
  client.stop();
});

test('a session that says nothing to a request is ended when that request times out after minutes, and the calls waiting are told at once', async () => {
  const { client, spawned, clock } = makeClient({ 'tools/call': forever }, { hungAfterMs: 1000 });
  const changes = [];
  client.on('change', () => changes.push(client.status().running));
  const first = client.call('search_graph', {}, { timeoutMs: 30 });
  const second = client.call('trace_path', {}, { timeoutMs: 900 });
  await wait(10);
  clock.t = 2000;
  const settled = await Promise.allSettled([first, second]);
  assert.equal(settled[0].reason.code, 'cbm-timeout', 'the request that timed out is rejected as for any time-out');
  assert.equal(settled[1].reason.code, 'cbm-exited');
  assert.match(settled[1].reason.message, /stopped answering/);
  assert.equal(spawned[0].killed, true);
  assert.equal(client.status().running, false);
  assert.match(client.status().error, /stopped answering/);
  assert.equal(client.status().halted, false);
  assert.equal(changes.at(-1), false);
  client.stop();
});

test('a session that is ended for saying nothing starts again at the next call, and an ended one is not a crash', async () => {
  const { client, spawned, clock } = makeClient(
    {
      'tools/call': (_params, { index }) => (index < 4 ? forever() : answer({ ok: true })),
    },
    { hungAfterMs: 1000 },
  );
  for (let i = 0; i < 4; i++) {
    const call = client.call('search_graph');
    await wait(10);
    clock.t += 2000;
    await assert.rejects(call, (err) => err.code === 'cbm-timeout');
    assert.equal(spawned[i].killed, true);
  }
  assert.equal(client.status().halted, false, 'four hung sessions in a row, a minute apart in the clock, and it still starts again');
  assert.deepEqual(await client.call('search_graph'), { ok: true });
  assert.equal(spawned.length, 5);
  assert.equal(client.status().error, null);
  client.stop();
});

test('a request with a longer time limit of its own that is still waiting keeps the session, until it is over', async () => {
  const { client, spawned, clock } = makeClient({ 'tools/call': forever }, { hungAfterMs: 1000 });
  const long = client.call('index_repository', {}, { timeoutMs: 60_000 }).catch((err) => err);
  const short = client.call('search_graph');
  await wait(10);
  clock.t = 5000;
  await assert.rejects(short, (err) => err.code === 'cbm-timeout');
  assert.equal(spawned[0].killed, false);
  assert.equal(client.status().running, true);
  client.stop();
  assert.equal((await long).code, 'cbm-stopped');
});

test('a session that answered another request meanwhile is not hung, however long its slow call takes', async () => {
  const { client, spawned, clock } = makeClient(
    {
      'tools/call': (params) => (params.name === 'slow' ? forever() : answer({ fast: true })),
    },
    { hungAfterMs: 1000 },
  );
  const slow = client.call('slow');
  await wait(5);
  clock.t = 500;
  assert.deepEqual(await client.call('fast'), { fast: true });
  clock.t = 5000;
  await assert.rejects(slow, (err) => err.code === 'cbm-timeout');
  assert.equal(spawned[0].killed, false);
  clock.t = 60 * MINUTE;
  assert.deepEqual(await client.call('fast'), { fast: true }, 'an hour of nothing asked is not an hour of silence from a call');
  assert.equal(spawned.length, 1);
  client.stop();
});

test('a session whose answer to a given up call comes late is not owed it any more', async () => {
  const { client, spawned, clock } = makeClient({ 'tools/call': (params) => (params.name === 'slow' ? wait(60).then(() => answer({ slow: true })) : answer({ fast: true })) }, { hungAfterMs: 1000 });
  await assert.rejects(client.call('slow'), (err) => err.code === 'cbm-timeout');
  await wait(60);
  clock.t = 60 * MINUTE;
  assert.deepEqual(await client.call('fast'), { fast: true });
  assert.equal(spawned.length, 1);
  client.stop();
});

test('an index job the app follows keeps the session while it is asked after, and no longer once it is not', async () => {
  const { client, spawned, clock } = makeClient({ 'tools/call': forever }, { hungAfterMs: 10 });
  const poll = client.call('index_repository', { status: true }, { job: true });
  await wait(10);
  clock.t = 40;
  await assert.rejects(poll, (err) => err.code === 'cbm-timeout');
  assert.equal(spawned[0].killed, false, 'silent for longer than the limit, but a job is followed');
  clock.t = 140;
  const next = client.call('search_graph');
  await assert.rejects(next, (err) => err.code === 'cbm-timeout');
  assert.equal(spawned.length, 2, 'the job has not been asked after for a while: the session that said nothing is ended');
  assert.equal(spawned[0].killed, true);
  client.stop();
});

test('without a job, the same silence ends the session', async () => {
  const { client, spawned, clock } = makeClient({ 'tools/call': forever }, { hungAfterMs: 10 });
  const call = client.call('index_repository', { status: true });
  await wait(10);
  clock.t = 40;
  await assert.rejects(call, (err) => err.code === 'cbm-timeout');
  assert.equal(spawned[0].killed, true);
  client.stop();
});

test('Restart ends a session even when it is busy, fails the calls waiting, and the next call starts a new one', async () => {
  const { client, spawned } = makeClient({ 'tools/call': (params) => (params.name === 'slow' ? forever() : answer({ ok: true })), ping: () => ({}) });
  const slow = client.call('slow', {}, { timeoutMs: 60_000 }).catch((err) => err);
  await wait(10);
  assert.equal(client.status().running, true);
  client.reset();
  assert.equal(spawned[0].killed, true);
  assert.equal(client.status().running, false);
  const failed = await slow;
  assert.equal(failed.code, 'cbm-restarting');
  assert.match(failed.message, /restarted; ask again/);
  assert.deepEqual(await client.call('fast'), { ok: true });
  assert.equal(spawned.length, 2);
  client.stop();
});

test('Restart on a session that is idle, and on none, is not an error', async () => {
  const { client, spawned } = makeClient({ 'tools/call': () => answer({ ok: true }) });
  client.reset();
  assert.equal(spawned.length, 0);
  await client.call('a');
  const changes = [];
  client.on('change', () => changes.push(client.status().running));
  client.reset();
  assert.deepEqual(changes, [false]);
  assert.equal(spawned[0].killed, true);
  await client.call('a');
  assert.equal(spawned.length, 2);
  client.stop();
});

test('a session that was stopped while it was asked is not counted as hung', async () => {
  const { client, clock } = makeClient({ 'tools/call': forever }, { hungAfterMs: 10 });
  const call = client.call('search_graph');
  await wait(10);
  client.stop();
  clock.t = 1000;
  await assert.rejects(call, (err) => err.code === 'cbm-stopped');
  assert.equal(client.status().error, null);
  assert.equal(client.status().halted, false);
});
