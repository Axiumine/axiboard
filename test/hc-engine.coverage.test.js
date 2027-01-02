// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hc-engine.ts and the events herdr-core sends on the channel it subscribed to: a terminal's foreground program, its
// end and its removal, lines split or joined in the frames, rubbish on the channel, and the state a reconnection
// takes from the new subscription. (test/hc-engine.test.js has the fake core with everything else.)
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');

const hc = require(srcPaths.file('hc-engine'));
const { createHcEngine, frameBytes, KIND } = hc;

const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const EVENTS = 1;

/**
 * A core that knows only what the engine asks first: hello, the subscription (its answer is `subscribe()`), a
 * terminal run and attached. `core.events(text)` writes bytes on the event channel.
 */
function scriptedCore({ subscribe = () => ({ seq: 0, terminals: [], channel: EVENTS }), terminals = [] } = {}) {
  const toEngine = new PassThrough();
  const fromEngine = new PassThrough();
  let framed = false;
  let buffered = Buffer.alloc(0);
  const send = (id, result) => {
    const text = JSON.stringify({ jsonrpc: '2.0', id, result });
    toEngine.write(framed ? frameBytes(0, KIND.DATA, Buffer.from(text)) : `${text}\n`);
  };
  const answer = ({ id, method, params }) => {
    if (method === 'hello') {
      send(id, { framed: true, generation: 1, core: { version: '0.1.21' } });
      framed = true;
    } else if (method === 'events.subscribe') send(id, subscribe());
    else if (method === 'terminal.run') {
      terminals.push({ address: 't1', state: 'live', labels: params.labels, pid: 4242 });
      send(id, { address: 't1', pid: 4242 });
    } else if (method === 'terminal.attach') send(id, { channel: 7, terminal: terminals[0], resize_notifications: false, automatic_input: false });
    else send(id, { terminals: terminals.filter((t) => t.state === 'live'), hidden_finished: 0, machines: [] });
  };
  fromEngine.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    for (;;) {
      if (!framed) {
        const nl = buffered.indexOf(0x0a);
        if (nl < 0) return;
        const line = buffered.subarray(0, nl).toString();
        buffered = buffered.subarray(nl + 1);
        answer(JSON.parse(line));
        continue;
      }
      if (buffered.length < 9) return;
      const length = buffered.readUInt32LE(5);
      if (buffered.length < 9 + length) return;
      const channel = buffered.readUInt32LE(0);
      const kind = buffered.readUInt8(4);
      const payload = Buffer.from(buffered.subarray(9, 9 + length));
      buffered = buffered.subarray(9 + length);
      if (channel === 0 && kind === KIND.DATA) answer(JSON.parse(payload.toString()));
    }
  });
  return {
    terminals,
    connect: () => ({ input: fromEngine, output: toEngine, kill() {} }),
    events: (text, kind = KIND.DATA) => toEngine.write(frameBytes(EVENTS, kind, Buffer.from(text))),
    drop: () => toEngine.end(),
  };
}

const event = (type, terminal, data) => `${JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type, terminal, data } })}\n`;
/** Turns of the event loop until the deadline (setImmediate: setTimeout is mocked in one test). */
const until = async (check) => {
  const deadline = Date.now() + 60_000;
  while (!check() && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(check(), 'the condition never held');
};

async function engineWithTerminal(core) {
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  pty.exits = [];
  pty.onExit((info) => pty.exits.push(info));
  await until(() => pty.channel !== null);
  return { engine, pty };
}

test('the foreground program of a terminal follows the events, and the name is empty when the event has none', async () => {
  const core = scriptedCore();
  const { engine, pty } = await engineWithTerminal(core);
  assert.equal(pty.process, '');
  assert.equal(hc.APP_LABEL, 'axiboard', 'the label every terminal of the app carries');
  core.events(event('foreground', 't1', { name: 'vim' }));
  await until(() => pty.process === 'vim');
  core.events(event('foreground', 't1', {}));
  await until(() => pty.process === '');
  engine.close();
});

test('a terminal that finished or was removed ends once; events of other terminals and other methods change nothing', async () => {
  const core = scriptedCore();
  const { engine, pty } = await engineWithTerminal(core);
  core.events(`${JSON.stringify({ jsonrpc: '2.0', method: 'notification', params: { type: 'finished', terminal: 't1' } })}\n`);
  core.events(`${JSON.stringify({ jsonrpc: '2.0', method: 'event' })}\n`);
  core.events(event('finished', 'other', { exit_code: 3 }));
  core.events(event('foreground', 'other', { name: 'x' }));
  core.events(event('mystery', 't1', {}));
  core.events(event('finished', 't1', { exit_code: 3, signal: null }));
  await until(() => pty.exits.length === 1);
  assert.deepEqual(pty.exits, [{ exitCode: 3, signal: undefined }]);
  engine.close();
  const removing = scriptedCore();
  const second = await engineWithTerminal(removing);
  removing.events(event('removed', 't1'));
  await until(() => second.pty.exits.length === 1);
  assert.equal(second.pty.exits[0].exitCode, 0);
  second.engine.close();
});

test('a line split over frames is joined, a last object without its newline is read, and rubbish is skipped', async () => {
  const core = scriptedCore();
  const { engine, pty } = await engineWithTerminal(core);
  const line = event('foreground', 't1', { name: 'split' });
  core.events(line.slice(0, 30));
  core.events(line.slice(30));
  await until(() => pty.process === 'split');
  core.events('not json\n\n   \n');
  core.events(event('foreground', 't1', { name: 'after rubbish' }));
  await until(() => pty.process === 'after rubbish');
  core.events(JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'foreground', terminal: 't1', data: { name: 'no newline' } } }));
  await until(() => pty.process === 'no newline');
  core.events('{broken');
  core.events('}\n');
  core.events(event('foreground', 't1', { name: 'still alive' }), KIND.CLOSE);
  core.events(event('foreground', 't1', { name: 'alive again' }));
  await until(() => pty.process === 'alive again');
  assert.equal(pty.exits.length, 0, 'a frame of another kind and rubbish end nothing');
  engine.close();
});

test('a subscription with no event channel listens to nothing, and one with terminals before any exists changes nothing', async () => {
  const core = scriptedCore({ subscribe: () => ({ seq: 0, terminals: [{ address: 'unknown', pid: 1, foreground: { name: 'sh' } }] }) });
  const { engine, pty } = await engineWithTerminal(core);
  core.events(event('foreground', 't1', { name: 'ignored' }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pty.process, '');
  assert.equal(pty.pid, 4242);
  engine.close();
});

test('a reconnection takes the pid and the foreground program from the new subscription', async (t) => {
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', (fn) => {
    timers.push(fn);
    return fn;
  });
  const terminals = [];
  const cores = [];
  const connect = () => {
    const core = scriptedCore({
      terminals,
      subscribe: () => ({
        seq: 0,
        channel: EVENTS,
        terminals:
          cores.length > 1
            ? [
                { address: 't1', pid: 777, foreground: { name: 'node' } },
                { address: 't1', foreground: {} },
              ]
            : [],
      }),
    });
    cores.push(core);
    return core.connect();
  };
  const engine = await createHcEngine({ connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  await until(() => pty.channel !== null);
  delete terminals[0].pid; // the new core's attach says nothing of the pid: the subscription's is the one that counts
  cores[0].drop();
  await until(() => timers.length === 1);
  timers.shift()();
  await until(() => cores.length === 2 && engine.isConnected() && pty.pid === 777);
  assert.equal(pty.process, 'node');
  engine.close();
});
