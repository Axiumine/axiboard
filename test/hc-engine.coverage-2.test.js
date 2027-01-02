// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hc-engine.ts, the wire and the terminal on their own: what a wire does with a partial frame, a notification, a
// listener that throws and a stream that cannot be written; a terminal asked in the order nobody expects; and the
// engine with a core that answers less than it could.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');

const hc = require(srcPaths.file('hc-engine'));
const { createHcEngine, createWire, HcPty, frameBytes, KIND } = hc;

const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const EVENTS = 1;
const tick = () => new Promise((resolve) => setImmediate(resolve));
const until = async (check) => {
  const deadline = Date.now() + 60_000;
  while (!check() && Date.now() < deadline) await tick();
  assert.ok(check(), 'the condition never held');
};

// --- the wire ---

function wireWith({ input = new PassThrough(), ...options } = {}) {
  const output = new PassThrough();
  const wire = createWire({ input, output, ...options });
  return { wire, input, output };
}

/** A wire that has said hello and moved on to frames. */
async function framedWire(options) {
  const made = wireWith(options);
  const hello = made.wire.hello();
  made.output.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { framed: true, generation: 1 } })}\n`);
  await hello;
  return made;
}

test('a message that is a notification is passed on, and a line that comes in two pieces is joined', async () => {
  const { wire, output } = wireWith();
  const heard = [];
  wire.ev.on('notification', (msg) => heard.push(msg));
  output.write('{"jsonrpc":"2.0","met');
  output.write('hod":"event","params":{"n":1}}\n');
  await until(() => heard.length === 1);
  assert.deepEqual(heard[0].params, { n: 1 });
  output.write('{"jsonrpc":"2.0","id":99,"result":{}}\n');
  await tick();
  assert.equal(heard.length, 1, 'an answer nobody waits for is not a notification');
});

test('a frame that comes in two pieces is read when it is whole, and a listener that throws does not stop the wire', async () => {
  const { wire, output } = await framedWire();
  const heard = [];
  wire.ev.on('notification', (msg) => {
    heard.push(msg);
    if (heard.length === 1) throw new Error('listener failed');
  });
  const frame = frameBytes(0, KIND.DATA, Buffer.from('{"jsonrpc":"2.0","method":"event","params":{"n":1}}'));
  output.write(frame.subarray(0, 4));
  output.write(frame.subarray(4, 12));
  output.write(frame.subarray(12));
  await until(() => heard.length === 1);
  output.write(frameBytes(0, KIND.DATA, Buffer.from('{"jsonrpc":"2.0","method":"event","params":{"n":2}}')));
  await until(() => heard.length === 2);
  assert.deepEqual(
    heard.map((msg) => msg.params.n),
    [1, 2],
  );
});

test('a stream that cannot be written does not throw from data, credit, resize or close, and a call on it is refused', async () => {
  const broken = new PassThrough();
  const { wire } = await framedWire({ input: broken });
  broken.write = () => {
    throw new Error('EPIPE');
  };
  wire.data(3, Buffer.from('x'));
  wire.credit(3, 10);
  wire.resize(3, 80, 24);
  wire.closeChannel(3);
  await assert.rejects(wire.call('terminal.list'), /EPIPE/);
});

test('ending a wire whose stream cannot be ended still closes it, once', async () => {
  const input = new PassThrough();
  input.end = () => {
    throw new Error('already ended');
  };
  const { wire } = wireWith({ input });
  const reasons = [];
  wire.ev.on('close', (reason) => reasons.push(reason));
  wire.end();
  wire.end();
  assert.deepEqual(reasons, ['ended']);
  assert.equal(wire.closed, true);
  await assert.rejects(wire.call('x'), /hc connection closed/);
});

// --- a terminal on its own ---

function fakeEngine(answers = {}) {
  const seen = { data: [], resize: [], closed: [], unlistened: [], credits: [], calls: [], forgotten: [], listening: new Map() };
  const wire = {
    data: (channel, bytes) => seen.data.push([channel, bytes.toString()]),
    resize: (channel, cols, rows) => seen.resize.push([channel, cols, rows]),
    closeChannel: (channel) => seen.closed.push(channel),
    unlisten: (channel) => seen.unlistened.push(channel),
    credit: (channel, n) => seen.credits.push([channel, n]),
    listen: (channel, fn) => seen.listening.set(channel, fn),
  };
  const engine = {
    _wire: () => wire,
    _call: async (method, params) => {
      seen.calls.push([method, params]);
      return answers[method] ? answers[method](params) : {};
    },
    _forget: (pty) => seen.forgotten.push(pty),
  };
  return { engine, seen };
}

test('a terminal that was detached or has ended takes no more input, and one that cannot resize says nothing', async () => {
  const { engine, seen } = fakeEngine({ 'terminal.attach': () => ({ channel: 3, terminal: {} }) });
  const pty = new HcPty(engine, { address: 't1' });
  await pty._attach();
  pty.resize(0, 10);
  pty.resize(10, 0);
  assert.deepEqual([pty.cols, pty.rows, seen.resize], [120, 30, []]);
  pty.write('typed');
  pty.detach();
  pty.detach();
  pty.write('after');
  pty.resize(90, 20);
  assert.deepEqual(seen.data, [[3, 'typed']]);
  assert.deepEqual([seen.closed, seen.unlistened, seen.forgotten.length], [[3], [3], 1]);
  const ended = new HcPty(engine, { address: 't2' });
  ended._finish({});
  ended.detach();
  ended.write('x');
  assert.deepEqual(seen.data, [[3, 'typed']]);
});

test('kill: nothing for a terminal that is over, an order kept for one with no address yet, a call for one with', async () => {
  const { engine, seen } = fakeEngine();
  const over = new HcPty(engine, { address: 't1' });
  over._finish({});
  assert.equal(await over.kill(), undefined);
  const waiting = new HcPty(engine, {});
  await waiting.kill();
  assert.equal(waiting._killWhenStarted, true);
  assert.deepEqual(seen.calls, []);
  await new HcPty(engine, { address: 't3' }).kill();
  assert.deepEqual(seen.calls, [['terminal.kill', { terminal: 't3' }]]);
});

test('relabel: a value that is null or undefined takes the label off and sends it empty', () => {
  const { engine, seen } = fakeEngine();
  const pty = new HcPty(engine, { address: 't1', labels: { a: '1', b: '2', c: '3' } });
  pty.relabel({ a: null, b: undefined, c: 4, d: '' });
  assert.deepEqual(pty.labels, { c: '4' });
  assert.deepEqual(seen.calls, [['terminal.label', { terminal: 't1', labels: { a: '', b: '', c: '4', d: '' } }]]);
  const notStarted = new HcPty(engine, {});
  notStarted.relabel({ id: 'abc' });
  const over = new HcPty(engine, { address: 't2' });
  over._finish({});
  over.relabel({ id: 'abc' });
  assert.deepEqual([notStarted.labels, over.labels, seen.calls.length], [{ id: 'abc' }, { id: 'abc' }, 1], 'a terminal with no address or that is over keeps the labels and tells nobody');
});

test('attaching a terminal that was detached meanwhile hangs up the channel it was given', async () => {
  const { engine, seen } = fakeEngine({
    'terminal.attach': async () => {
      await tick();
      return { channel: 8, terminal: { pid: 5 } };
    },
  });
  const pty = new HcPty(engine, { address: 't1' });
  const attaching = pty._attach();
  pty.detach();
  await attaching;
  assert.deepEqual(seen.closed, [8]);
  assert.equal(pty.channel, null);
});

test('attaching takes the pid and the foreground program when the core says them, and keeps its own when it does not', async () => {
  const answers = [{ channel: 5, terminal: { pid: 77, foreground: { name: 'vim' } } }, { channel: 6 }, { channel: 7, terminal: { foreground: {} } }];
  const { engine } = fakeEngine({ 'terminal.attach': () => answers.shift() });
  const first = new HcPty(engine, { address: 't1' });
  await first._attach();
  assert.deepEqual([first.pid, first.process], [77, 'vim']);
  const second = new HcPty(engine, { address: 't2', pid: 9 });
  await second._attach();
  const third = new HcPty(engine, { address: 't3' });
  await third._attach();
  assert.deepEqual([second.pid, second.process, third.pid, third.process], [9, '', null, '']);
});

test('the end of a stream: an empty close is our own detach, rubbish is nothing, a reason ends the terminal, once', async () => {
  const { engine, seen } = fakeEngine({ 'terminal.attach': () => ({ channel: 3, terminal: {} }) });
  const exits = [];
  const make = async () => {
    const pty = new HcPty(engine, { address: 't1' });
    pty.onExit((info) => exits.push(info));
    await pty._attach();
    return pty;
  };
  const quietClose = await make();
  quietClose._onFrame({ kind: KIND.CLOSE, payload: Buffer.alloc(0) });
  const rubbish = await make();
  rubbish._onFrame({ kind: KIND.CLOSE, payload: Buffer.from('not json') });
  assert.deepEqual([exits, quietClose.channel, rubbish.channel, seen.unlistened], [[], null, null, [3, 3]]);
  const over = await make();
  over._onFrame({ kind: KIND.CLOSE, payload: Buffer.from(JSON.stringify({ reason: 'exited', exit_code: 2 })) });
  over._finish({ exit_code: 9 });
  assert.deepEqual(exits, [{ exitCode: 2, signal: undefined }]);
});

test('what the terminal still held of a half character when it ended is shown', async () => {
  const { engine, seen } = fakeEngine();
  const pty = new HcPty(engine, { address: 't1' });
  pty.channel = 3;
  const shown = [];
  pty.onData((text) => shown.push(text));
  pty._onFrame({ kind: KIND.DATA, payload: Buffer.from([0x61, 0xe2, 0x82]) });
  pty._finish({});
  assert.deepEqual(shown, ['a', '�']);
  assert.deepEqual(seen.credits, [[3, 3]]);
});

// --- the engine, with a core that answers by `handlers[method](params)`; a thrown error is an error answer ---

const DEFAULTS = {
  hello: () => ({ framed: true, generation: 1, core: { version: '0.1.21' } }),
  'events.subscribe': () => ({ seq: 0, terminals: [], channel: EVENTS }),
  'terminal.run': () => ({ address: 't1', pid: 4242 }),
  'terminal.attach': () => ({ channel: 7, terminal: {} }),
  'terminal.list': () => ({ terminals: [], hidden_finished: 0, machines: [] }),
};

function makeCore({ handlers = {}, stderr = null, kill = () => {} } = {}) {
  const toEngine = new PassThrough();
  const fromEngine = new PassThrough();
  const calls = [];
  let framed = false;
  let buffered = Buffer.alloc(0);
  const write = (text) => toEngine.write(framed ? frameBytes(0, KIND.DATA, Buffer.from(text)) : `${text}\n`);
  const answer = ({ id, method, params }) => {
    calls.push({ method, params });
    try {
      const result = (handlers[method] || DEFAULTS[method] || (() => ({})))(params);
      write(JSON.stringify({ jsonrpc: '2.0', id, result }));
    } catch (err) {
      write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message, data: { kind: err.kind } } }));
    }
    if (method === 'hello') framed = true;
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
    calls,
    connect: () => ({ input: fromEngine, output: toEngine, stderr, kill }),
    events: (text) => toEngine.write(frameBytes(EVENTS, KIND.DATA, Buffer.from(text))),
    drop: () => toEngine.end(),
  };
}

const connected = (core, log = quiet) => createHcEngine({ connect: core.connect, log });

test('a core of another generation, said in no number, is refused as an unknown one', async () => {
  const core = makeCore({ handlers: { hello: () => ({ framed: true, generation: 'two' }) } });
  await assert.rejects(connected(core), /hc speaks protocol generation unknown, Axiboard speaks 1/);
});

test('a core that tells no version has none, and a subscription with no terminals lists none', async () => {
  const core = makeCore({ handlers: { hello: () => ({ framed: true, generation: 1 }), 'events.subscribe': () => ({ seq: 0, channel: EVENTS }) } });
  const engine = await connected(core);
  assert.equal(engine.version, null);
  assert.equal(engine.mayBeRunning(), null);
  engine.close();
});

test('a program started with no arguments and answered with no pid has none; one killed before it started is killed when it has', async () => {
  const core = makeCore({ handlers: { 'terminal.run': () => ({ address: 't1' }) } });
  const engine = await connected(core);
  const pty = engine.spawn('/bin/sh', null, { cwd: '/' });
  await pty.kill();
  await until(() => core.calls.some((call) => call.method === 'terminal.kill'));
  assert.deepEqual(core.calls.find((call) => call.method === 'terminal.run').params.argv, ['/bin/sh']);
  assert.equal(pty.pid, null);
  assert.deepEqual(core.calls.find((call) => call.method === 'terminal.kill').params, { terminal: 't1' });
  engine.close();
});

test('an end of a terminal with no detail is an end with an exit code of 0', async () => {
  const core = makeCore();
  const engine = await connected(core);
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  const exits = [];
  pty.onExit((info) => exits.push(info));
  await until(() => pty.channel !== null);
  core.events(`${JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'finished', terminal: 't1' } })}\n`);
  await until(() => exits.length === 1);
  assert.deepEqual(exits, [{ exitCode: 0, signal: undefined }]);
  engine.close();
});

test('a terminal found by list is adopted with what its record says, and with nothing when it says nothing', async () => {
  const attached = [
    { channel: 9, terminal: {} },
    { channel: 10, terminal: {} },
  ];
  const core = makeCore({ handlers: { 'terminal.attach': () => attached.shift() } });
  const engine = await connected(core);
  const bare = await engine.adopt({ address: 'ta' });
  assert.deepEqual([bare.cols, bare.rows, bare.pid, bare.labels, bare.process], [120, 30, null, {}, '']);
  const full = await engine.adopt({ address: 'tb', pid: 5, cols: 100, rows: 40, labels: { app: 'axiboard' }, foreground: { name: 'vim' } });
  assert.deepEqual([full.cols, full.rows, full.pid, full.labels, full.process], [100, 40, 5, { app: 'axiboard' }, 'vim']);
  engine.close();
});

test('each program it starts or picks up is told, with its labels; one with no pid is not', async () => {
  const told = [];
  const runs = [{ address: 't1', pid: 4242 }, { address: 't2' }];
  const core = makeCore({ handlers: { 'terminal.run': () => runs.shift() } });
  const engine = await createHcEngine({ connect: core.connect, log: quiet, began: (pid, labels) => told.push([pid, labels.kind]) });
  const first = engine.spawn('claude', [], { labels: { kind: 'cli' } });
  await until(() => first.channel !== null);
  const second = engine.spawn('claude', [], { labels: { kind: 'cli' } });
  await until(() => second.channel !== null);
  await engine.adopt({ address: 'ta', pid: 5, labels: { kind: 'terminal' } });
  await engine.adopt({ address: 'tb', labels: { kind: 'cli' } });
  assert.deepEqual(told, [
    [4242, 'cli'],
    [5, 'terminal'],
  ]);
  engine.close();
});

test('closing the engine does not fail when the connection cannot be killed', async () => {
  let tried = false;
  const engine = await connected(
    makeCore({
      kill: () => {
        tried = true;
        throw new Error('already dead');
      },
    }),
  );
  assert.doesNotThrow(() => engine.close());
  assert.equal(tried, true);
});

test('a diagnostic of the core that is too long is left out, and a half object at the end of the events is dropped', async () => {
  const stderr = new PassThrough();
  const warned = [];
  const core = makeCore({ stderr });
  const engine = await connected(core, { ...quiet, warn: (text) => warned.push(text) });
  stderr.write('a'.repeat(70000));
  stderr.write('\n');
  await until(() => warned.length === 1);
  assert.deepEqual(warned, ['[hc] oversized diagnostic omitted']);
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  await until(() => pty.channel !== null);
  core.events('{broken}');
  core.events('\n');
  core.events(`${JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'foreground', terminal: 't1', data: { name: 'ok' } } })}\n`);
  await until(() => pty.process === 'ok');
  engine.close();
});

test('a reconnection goes on when the core cannot list its terminals', async (t) => {
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', (fn) => {
    timers.push(fn);
    return fn;
  });
  const cores = [];
  const connect = () => {
    const core = makeCore({
      handlers: cores.length
        ? {
            'terminal.list': () => {
              throw new Error('no list');
            },
          }
        : {},
    });
    cores.push(core);
    return core.connect();
  };
  const engine = await createHcEngine({ connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  await until(() => pty.channel !== null);
  cores[0].drop();
  await until(() => timers.length === 1);
  timers.shift()();
  await until(() => cores.length === 2 && engine.isConnected());
  assert.equal(
    cores[1].calls.some((call) => call.method === 'terminal.list'),
    true,
  );
  assert.equal(
    cores[1].calls.some((call) => call.method === 'terminal.attach'),
    true,
  );
  engine.close();
});
