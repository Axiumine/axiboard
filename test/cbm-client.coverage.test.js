// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cbm-client.ts: the odd lines a server can send, the answers it can leave empty, and the process calls that fail.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('stream');
const { EventEmitter } = require('events');
const readline = require('readline');

const { createCbmClient, toolResult } = require(srcPaths.file('cbm-client'));

const quiet = { warn() {}, info() {}, error() {} };
const FOUND = { path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', ok: true, source: 'installed' };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A fake server: `handlers[method](params)` gives the result, or throws to answer an error. */
function fakeSpawn(handlers = {}) {
  const spawned = [];
  const spawnImpl = (bin, args, opts) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = (signal) => setImmediate(() => child.emit('exit', null, signal || 'SIGTERM'));
    child.say = (msg) => child.stdout.write(JSON.stringify(msg) + '\n');
    readline.createInterface({ input: child.stdin }).on('line', async (line) => {
      const msg = JSON.parse(line);
      if (msg.id == null || !msg.method) return;
      const handler = handlers[msg.method];
      if (!handler) return child.say({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
      try {
        child.say({ jsonrpc: '2.0', id: msg.id, result: await handler(msg.params) });
      } catch (err) {
        child.say({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: err.message } });
      }
    });
    spawned.push({ bin, args, opts, child });
    return child;
  };
  return { spawnImpl, spawned };
}

const INIT = { initialize: () => ({ serverInfo: { name: 'codebase-memory-mcp', version: '0.12.1' } }) };

test('a tool error with no text still rejects, with a message of its own', () => {
  assert.throws(
    () => toolResult({ isError: true, content: [] }),
    (err) => err.code === 'cbm-tool-error' && err.message === 'codebase-memory-mcp reported an error',
  );
  assert.throws(
    () => toolResult({ isError: true }),
    (err) => err.code === 'cbm-tool-error' && err.message === 'codebase-memory-mcp reported an error',
  );
});

test('lines that are not an answer are skipped: blank, not JSON, not an object, an answer nobody waits for', async () => {
  const { spawnImpl, spawned } = fakeSpawn({ ...INIT, 'tools/call': () => ({ structuredContent: { ok: true } }) });
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet });
  const heard = [];
  client.on('notification', (msg) => heard.push(msg));
  assert.deepEqual(await client.call('anything'), { ok: true });
  const { child } = spawned[0];
  child.stdout.write('   \n');
  child.stdout.write('this is not json\n');
  child.stdout.write('null\n');
  child.stdout.write('[1,2]\n');
  child.stdout.write('7\n');
  child.say({ jsonrpc: '2.0', id: 9999, result: {} });
  child.say({ jsonrpc: '2.0', id: 9998, error: { message: 'late' } });
  child.say({ jsonrpc: '2.0' });
  child.say({ jsonrpc: '2.0', method: 'notifications/message', params: { level: 'info' } });
  await wait(20);
  assert.deepEqual(heard, [{ jsonrpc: '2.0', method: 'notifications/message', params: { level: 'info' } }]);
  assert.deepEqual(await client.call('anything'), { ok: true }, 'the session still answers');
  client.stop();
});

test('an RPC error with no message rejects with a message of its own', async () => {
  const { spawnImpl, spawned } = fakeSpawn({ ...INIT, 'tools/call': () => new Promise(() => {}) });
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet });
  const waiting = client.call('index_status', { project: 'p' }).catch((err) => err);
  await wait(20);
  spawned[0].child.say({ jsonrpc: '2.0', id: 3, error: { code: -32000 } }); // initialize is 1, tools/list 2, the call 3
  const err = await waiting;
  assert.equal(err.code, 'cbm-rpc-error');
  assert.equal(err.message, 'codebase-memory-mcp error');
  assert.deepEqual(err.data, { code: -32000 });
  client.stop();
});

test('cwd can be a function, asked at each start', async () => {
  const { spawnImpl, spawned } = fakeSpawn(INIT);
  let folder = '/first';
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet, cwd: () => folder });
  await client.request('ping', {}).catch(() => {});
  assert.equal(spawned[0].opts.cwd, '/first');
  folder = '/second';
  client.stop();
  await wait(10);
  await client.request('ping', {}).catch(() => {});
  assert.equal(spawned[1].opts.cwd, '/second');
  client.stop();
});

test('a server that gives no info about itself is still used, and it counts as not running', async () => {
  for (const init of [null, {}]) {
    const { spawnImpl } = fakeSpawn({ initialize: () => init, 'tools/list': () => ({ tools: [] }), ping: () => ({ pong: true }) });
    const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet });
    assert.deepEqual(await client.request('ping', {}), { pong: true });
    assert.equal(client.status().server, null);
    assert.equal(client.status().running, false);
    client.stop();
  }
});

test('a call with no arguments, after a tools list that is empty or has no tools array, sends only the format', async () => {
  for (const listed of [null, { tools: 'none' }, { tools: [null, { name: 'x' }, { name: 'y', inputSchema: { properties: 'no' } }] }]) {
    const { spawnImpl } = fakeSpawn({ ...INIT, 'tools/list': () => listed, 'tools/call': (params) => ({ structuredContent: params.arguments }) });
    const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet });
    assert.deepEqual(await client.call('whatever', null), { format: 'json' });
    client.stop();
  }
});

test('prompts: an answer with no messages is empty text, and a message that is not text is left out', async () => {
  const answers = [null, { messages: [null, { content: null }, { content: { type: 'image' } }, { content: { type: 'text', text: 'one' } }, { content: { type: 'text', text: 'two' } }] }];
  const { spawnImpl } = fakeSpawn({ ...INIT, 'prompts/get': () => answers.shift() });
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet });
  assert.equal(await client.prompt('explore_codebase'), '');
  assert.equal(await client.prompt('explore_codebase'), 'one\n\ntwo');
  client.stop();
});

test('a process that reports an error is a stop with its own words, and the signal says how it ended', async () => {
  const { spawnImpl, spawned } = fakeSpawn({ ...INIT, 'tools/call': () => ({ structuredContent: {} }) });
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet });
  await client.call('a');
  spawned[0].child.emit('error', new Error('EPIPE broke'));
  await wait(10);
  assert.match(client.status().error, /stopped \(EPIPE broke\)/);
  assert.equal(client.status().running, false);
  await client.call('a');
  spawned[1].child.emit('exit', null, 'SIGSEGV');
  await wait(10);
  assert.match(client.status().error, /stopped \(SIGSEGV\)/);
  client.stop();
});

test('stopping a session whose stdin or process cannot be closed still stops it', async () => {
  const { spawnImpl, spawned } = fakeSpawn({ ...INIT, 'tools/call': () => ({ structuredContent: {} }) });
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet });
  await client.call('a');
  const { child } = spawned[0];
  child.stdin.end = () => {
    throw new Error('already closed');
  };
  child.kill = () => {
    throw new Error('already gone');
  };
  client.stop();
  assert.equal(client.status().running, false);
  assert.equal(spawned[0].child.listenerCount('exit') > 0, true);
});

test('a halted client with no words of its own says why in its own words', async () => {
  const { spawnImpl } = fakeSpawn({ ...INIT, 'tools/call': () => ({ structuredContent: { again: true } }) });
  let throwing = true;
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet, now: () => 0 });
  client.on('change', () => {
    if (throwing) throw new Error('');
  });
  for (let n = 0; n < 3; n += 1) await assert.rejects(client.call('a'), (err) => err.message === '');
  throwing = false;
  await assert.rejects(client.call('a'), (err) => err.code === 'cbm-halted' && err.message === 'codebase-memory-mcp keeps stopping');
  client.reset();
  assert.deepEqual(await client.call('a'), { again: true }, 'after reset() the next call starts again');
  client.stop();
});

test('without a spawn of a test the program is started by Node, and one that is not there says why', async () => {
  const client = createCbmClient({ locate: () => ({ ...FOUND, path: '/no/such/codebase-memory-mcp' }), log: quiet });
  await assert.rejects(client.call('a'), (err) => err.code === 'cbm-exited' && /ENOENT/.test(err.message));
});

test('an answer under a text id belongs to no call', async () => {
  const wrong = { jsonrpc: '2.0', id: '3', result: { structuredContent: { wrong: true } } };
  const { spawnImpl, spawned } = fakeSpawn({
    ...INIT,
    'tools/call': () => {
      spawned[0].child.say(wrong);
      return { structuredContent: { right: true } };
    },
  });
  const client = createCbmClient({ locate: () => FOUND, spawnImpl, log: quiet });
  assert.deepEqual(await client.call('a'), { right: true });
  client.stop();
});
