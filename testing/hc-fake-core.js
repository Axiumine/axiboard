// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A fake herdr-core for the tests of hc-engine.ts, and an engine over a core whose connections come and go.
/** @type {typeof import('node:assert/strict')} */
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const srcPaths = require('./paths');

/** @type {typeof import('../src/main/hc-engine')} */
const { createHcEngine, frameBytes, KIND } = require(srcPaths.file('hc-engine'));

/** @typedef {import('./hc-fake').FakeCore} FakeCore */
/** @typedef {import('./hc-fake').HcCall} HcCall */

// --- A fake core: answers the engine's calls and streams frames back ---

/**
 * `terminals` may be another connection's: they stay when it drops.
 * `onCall(msg, { go, fail, core })` takes a call over when it returns true: it
 * may fail it, or answer it as usual later with `go`.
 */
function fakeCore(/** @type {import('./hc-fake').CoreOptions} */ { generation = 1, terminals = [], firstChannel = 5, onCall = () => false } = {}) {
  const toEngine = new PassThrough(); // core stdout
  const fromEngine = new PassThrough(); // core stdin
  /** @type {HcCall[]} */
  const calls = [];
  /** @type {import('./hc-fake').Frame[]} */
  const frames = [];
  let framed = false;
  /** @type {Buffer} */
  let buf = Buffer.alloc(0);
  let nextChannel = firstChannel;
  let nextT = terminals.length + 1;
  /** @type {Map<number, string>} */
  const channels = new Map(); // channel -> address

  const reply = (/** @type {number} */ id, /** @type {unknown} */ result) => {
    const text = JSON.stringify({ jsonrpc: '2.0', id, result });
    if (framed) toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(text)));
    else toEngine.write(text + '\n');
  };
  const fail = (/** @type {number} */ id, /** @type {string} */ kind, /** @type {string} */ message) => toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message, data: { kind } } }))));

  /** @type {FakeCore} */
  const core = {
    calls,
    frames,
    terminals,
    toEngine,
    /** Send stream bytes on a terminal's channel; `withReply` packs them into one write. */
    stream(address, bytes) {
      core.channelOf(address) && toEngine.write(frameBytes(core.channelOf(address) ?? 0, KIND.DATA, Buffer.from(bytes)));
    },
    end(address, reason) {
      toEngine.write(frameBytes(core.channelOf(address) ?? 0, KIND.CLOSE, Buffer.from(JSON.stringify(reason))));
    },
    channelOf(address) {
      for (const [ch, a] of channels) {
        if (a === address) return ch;
      }
      return null;
    },
    firstPaint: new Map(), // address -> bytes sent right after the attach reply, in the same write
    connect: () => ({ input: fromEngine, output: toEngine, kill() {} }),
  };

  function handle(/** @type {HcCall} */ msg) {
    calls.push(msg);
    if (!onCall(msg, { go: () => answer(msg), fail: (kind, message) => fail(msg.id, kind, message), core })) answer(msg);
  }

  function answer(/** @type {HcCall} */ { id, method, params }) {
    switch (method) {
      case 'hello':
        framed = false;
        reply(id, { framed: true, generation, core: { version: '0.1.21' } });
        framed = true;
        break;
      case 'events.subscribe':
        reply(id, { seq: 0, terminals: [], channel: 1 });
        break;
      case 'terminal.run': {
        const address = `t${nextT++}`;
        const size = present(params.size);
        terminals.push({ address, state: 'live', labels: params.labels, pid: 4242, cols: size.cols, rows: size.rows });
        reply(id, { address, pid: 4242 });
        break;
      }
      case 'terminal.attach': {
        const t = terminals.find((x) => x.address === params.terminal);
        if (!t) return fail(id, 'not_found', `no terminal ${params.terminal}`);
        const channel = nextChannel++;
        channels.set(channel, t.address);
        const text = JSON.stringify({ jsonrpc: '2.0', id, result: { channel, terminal: t, resize_notifications: false, automatic_input: false } });
        const paint = core.firstPaint.get(t.address);
        // The reply and the first paint in one write, as hc can send them.
        toEngine.write(Buffer.concat([frameBytes(0, KIND.DATA, Buffer.from(text)), ...(paint ? [frameBytes(channel, KIND.DATA, Buffer.from(paint))] : [])]));
        break;
      }
      case 'terminal.list':
        reply(id, { terminals: terminals.filter((t) => Object.entries(params.labels || {}).every(([k, v]) => t.labels?.[k] === v)), hidden_finished: 0, machines: [] });
        break;
      case 'terminal.kill': {
        const t = terminals.find((x) => x.address === params.terminal);
        reply(id, { ...t, state: 'finished', reason: 'killed' });
        core.end(present(t).address, { reason: 'killed', exit_code: null, signal: 1 });
        break;
      }
      case 'terminal.label':
        reply(id, {});
        break;
      default:
        reply(id, {});
    }
  }

  fromEngine.on('data', (/** @type {Buffer} */ chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (!framed) {
        const nl = buf.indexOf(0x0a);
        if (nl < 0) return;
        const line = buf.subarray(0, nl).toString();
        buf = buf.subarray(nl + 1);
        /** @type {HcCall} */
        const msg = JSON.parse(line);
        handle(msg);
        continue;
      }
      if (buf.length < 9) return;
      const channel = buf.readUInt32LE(0);
      const kind = buf.readUInt8(4);
      const len = buf.readUInt32LE(5);
      if (buf.length < 9 + len) return;
      const payload = Buffer.from(buf.subarray(9, 9 + len));
      buf = buf.subarray(9 + len);
      if (channel === 0 && kind === KIND.DATA) {
        /** @type {HcCall} */
        const msg = JSON.parse(payload.toString());
        handle(msg);
      } else frames.push({ channel, kind, payload });
    }
  });

  return core;
}

/** What the protocol promises to have sent. @template T @param {T | undefined} value */
function present(value) {
  if (value === undefined) throw new TypeError('the call carries no such part');
  return value;
}

const quiet = { info() {}, warn() {}, error() {}, debug() {} };

// --- Reconnecting ---
//
// One herdr-core whose connections come and go. Time is a list of timers the
// test fires, and every wait gives up after some turns of the event loop: a
// reconnection that never ends is a failed test, not one that hangs.

const turns = async (n = 20) => {
  for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r));
};
/** @typedef {import('./hc-fake').Outcome} Outcome */
// Turns of the event loop until a deadline (setTimeout may be mocked here, Date.now is not):
// the engine's streams and the processes it starts take more turns on a loaded machine.
async function soon(/** @type {() => unknown} */ fn, /** @type {string} */ what) {
  const deadline = Date.now() + 60_000;
  while (!fn() && Date.now() < deadline) await turns(1);
  assert.ok(fn(), what);
}
/** Follow a promise from now on: the function returned waits for what it came to, { value } or { error }. */
function follow(/** @type {Promise<unknown>} */ promise, /** @type {string} */ what) {
  /** @type {Outcome | null} */
  let result = null;
  promise.then(
    (value) => {
      result = { value };
    },
    (/** @type {unknown} */ error) => {
      result = { error };
    },
  );
  return async () => {
    await soon(() => result, `${what} never ended`);
    return result ?? {};
  };
}

/**
 * The engine over one herdr-core. `plans[n]` says what connection n does (the
 * first is 0): the options of fakeCore, 'ends' (before it answers hello),
 * 'silent' (never answers) or 'throws'. One without a plan works.
 */
async function reconnectingEngine(/** @type {import('node:test').TestContext} */ t, /** @type {import('./hc-fake').Plan[]} */ plans = [], /** @type {import('./hc-fake').EngineOptions} */ options = {}) {
  /** @type {(() => unknown)[]} */
  const timers = [];
  /** @type {number[]} */
  const delays = [];
  t.mock.method(globalThis, 'setTimeout', (/** @type {() => unknown} */ fn, /** @type {number} */ ms) => {
    timers.push(fn);
    delays.push(ms);
    return fn;
  });
  /** @type {import('./hc-fake').TerminalRecord[]} */
  const terminals = [];
  /** @type {import('./hc-fake').Connection[]} */
  const connections = [];
  /** @type {unknown[]} */
  const logged = [];
  /** @type {unknown[]} */
  const warned = [];
  const connect = () => {
    const plan = plans[connections.length];
    const n = connections.length;
    if (plan === 'throws') {
      connections.push({ calls: [], frames: [], killed: false });
      throw new Error('cannot connect');
    }
    const core = fakeCore({ terminals, ...(typeof plan === 'object' ? plan : {}) });
    const stdio = plan === 'ends' || plan === 'silent' ? { input: new PassThrough().resume(), output: new PassThrough() } : core.connect();
    if (plan === 'ends') setImmediate(() => stdio.output.end());
    connections.push(Object.assign(core, { killed: false, drop: () => stdio.output.end() }));
    return {
      ...stdio,
      kill() {
        connections[n].killed = true;
      },
    };
  };
  const engine = await createHcEngine({ connect, log: { ...quiet, info: (text) => logged.push(text), warn: (text) => warned.push(text) }, ...options });
  return {
    engine,
    terminals,
    connections,
    timers,
    delays,
    logged,
    warned,
    /** A terminal, attached on the latest connection, with its output and its exits. */
    async open(/** @type {Record<string, unknown>} */ labels = {}) {
      /** @type {string[]} */
      const out = [];
      /** @type {import('./hc-fake').ExitInfo[]} */
      const exits = [];
      const pty = Object.assign(engine.spawn('/bin/sh', [], { cwd: '/', labels }), { out, exits });
      pty.onData((text) => pty.out.push(text));
      pty.onExit((info) => pty.exits.push(info));
      await soon(() => pty.channel !== null, 'the terminal is attached');
      return pty;
    },
    /** The latest connection drops; the first retry waits for its timer. */
    async drop() {
      const latest = connections.at(-1);
      if (!latest?.drop) throw new TypeError('no connection to drop');
      latest.drop();
      await soon(() => timers.length === 1, 'a reconnection begins');
    },
    async fireTimer() {
      assert.equal(timers.length, 1, 'one timer, so one reconnection');
      present(timers.shift())();
      await turns();
    },
    /** The calls connection n got after its hello, as 'method address'. */
    callsOn: (/** @type {number} */ n) => connections[n].calls.slice(2).map(({ method, params }) => `${method.replace('terminal.', '')} ${params.terminal || params.labels?.sid || ''}`.trim()),
    /** What was typed on connection n, as [channel, text]. */
    typedOn: (/** @type {number} */ n) => connections[n].frames.filter((f) => f.kind === KIND.DATA).map((f) => [f.channel, f.payload.toString()]),
    /** The reconnection is over: a request made now is answered. */
    async reconnected() {
      assert.equal((await follow(engine._call('probe'), 'a request after the reconnection')()).error, undefined);
    },
  };
}

module.exports = { fakeCore, turns, soon, follow, reconnectingEngine, quiet };
