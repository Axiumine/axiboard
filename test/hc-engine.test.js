// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { quiet, holdReconnects, HASH } = require('./helpers/hc-engine-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { waitUntil } = require('../testing/wait-until');

const { createHcEngine, hcSessionName, frameBytes, KIND } = require(srcPaths.file('hc-engine'));

const { fakeCore, turns, soon, reconnectingEngine } = require('../testing/hc-fake-core');

// Waits with a deadline, not a count of short sleeps: a loaded machine stretches each one.
const until = async (fn) => {
  await waitUntil(fn, { interval: 10 });
  assert.ok(fn(), 'condition never held');
};

test('each data dir gets its own hc session name', () => {
  assert.equal(hcSessionName(null), 'axiboard');
  const a = hcSessionName('/tmp/a');
  assert.match(a, /^axiboard-[0-9a-f]{8}$/);
  assert.notEqual(a, hcSessionName('/tmp/b'));
  assert.equal(a, hcSessionName('/tmp/a'));
});

test('a core of another protocol generation is refused', async (t) => {
  holdReconnects(t);
  const core = fakeCore({ generation: 2 });
  await assert.rejects(createHcEngine({ connect: core.connect, log: quiet }), /generation 2/);
  await turns(); // the end of its stream comes a few turns later, and the drop with it
});

test('spawn runs the program with its labels, attaches, and streams both ways', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/zsh', ['-l', '-i', '-c', 'claude'], { cwd: '/src/app', env: { TERM_PROGRAM: 'iTerm.app' }, cols: 120, rows: 30, labels: { sid: 'abc', projectId: null } });
  const out = [];
  pty.onData((d) => out.push(d));
  pty.write('typed before attach\r');
  await until(() => pty.channel !== null);

  const run = core.calls.find((c) => c.method === 'terminal.run').params;
  assert.deepEqual(run.argv, ['/bin/zsh', '-l', '-i', '-c', 'claude']);
  assert.equal(run.cwd, '/src/app');
  assert.deepEqual(run.env, { TERM_PROGRAM: 'iTerm.app' });
  assert.deepEqual(run.size, { cols: 120, rows: 30 });
  assert.deepEqual(run.labels, { app: 'axiboard', sid: 'abc', runId: pty.labels.runId });
  assert.equal(run.no_parent, true);
  assert.equal(pty.pid, 4242);

  // Keys typed before the stream opened go out once it does.
  await until(() => core.frames.some((f) => f.kind === KIND.DATA));
  assert.equal(core.frames.find((f) => f.kind === KIND.DATA).payload.toString(), 'typed before attach\r');

  // A character split across two frames still arrives whole, and credit goes back.
  const euro = Buffer.from('€');
  core.stream('t1', Buffer.concat([Buffer.from('price '), euro.subarray(0, 1)]));
  core.stream('t1', euro.subarray(1));
  await until(() => out.join('') === 'price €');
  await until(() => core.frames.filter((f) => f.kind === KIND.CREDIT).length === 2);

  pty.resize(100, 40);
  await until(() => core.frames.some((f) => f.kind === KIND.RESIZE));
  const size = core.frames.find((f) => f.kind === KIND.RESIZE).payload;
  assert.deepEqual([size.readUInt16LE(0), size.readUInt16LE(2)], [100, 40]);
  engine.close();
});

test('kill ends the program and reports a signal exit like node-pty', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  const exits = [];
  pty.onExit((e) => exits.push(e));
  await until(() => pty.channel !== null);
  pty.kill();
  await until(() => exits.length === 1);
  assert.deepEqual(exits[0], { exitCode: 0, signal: 1 });
  assert.ok(core.calls.some((c) => c.method === 'terminal.kill' && c.params.terminal === 't1'));
  engine.close();
});

test('detach closes the stream without ending the program', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  const exits = [];
  pty.onExit((e) => exits.push(e));
  await until(() => pty.channel !== null);
  const channel = pty.channel;
  pty.detach();
  await until(() => core.frames.some((f) => f.kind === KIND.CLOSE && f.channel === channel));
  assert.equal(exits.length, 0);
  assert.ok(!core.calls.some((c) => c.method === 'terminal.kill'));
  engine.close();
});

test('a terminal found again is adopted: its first paint arrives with the attach reply', async () => {
  const core = fakeCore();
  core.terminals.push({ address: 't9', state: 'live', labels: { app: 'axiboard', sid: 'kept' }, pid: 77, cols: 120, rows: 30 });
  core.terminals.push({ address: 't10', state: 'live', labels: { app: 'other' }, pid: 78 });
  core.firstPaint.set('t9', '\x18\x1b[H\x1b[2Jstill here');
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const found = await engine.list();
  assert.deepEqual(
    found.map((t) => t.address),
    ['t9'],
  );
  const out = [];
  const pty = await engine.adopt(found[0], { history: 500 });
  pty.onData((d) => out.push(d));
  // The paint came before onData was set, in the same read as the reply: it must not be lost.
  assert.equal(core.calls.find((c) => c.method === 'terminal.attach').params.history, 500);
  core.stream('t9', ' and more');
  await until(() => out.join('') === '\x18\x1b[H\x1b[2Jstill here and more');
  engine.close();
});

test('the paint of a shell goes by with its lines; the one of a CLI, also one the user added, is always done again', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const left = async (address, labels) => {
    core.terminals.push({ address, state: 'live', labels: { app: 'axiboard', ...labels }, pid: 77, cols: 120, rows: 30 });
    const found = (await engine.list()).find((one) => one.address === address);
    return (await engine.adopt(found, { history: 500 }))._paint.left;
  };
  assert.equal(await left('t1', { kind: 'terminal' }), 560);
  assert.equal(await left('t2', { kind: 'cli' }), Infinity);
  assert.equal(await left('t3', { kind: 'terminal', otherCli: 'mine', otherCliName: 'Mine' }), Infinity);
  engine.close();
});

test('relabel keeps hc in step, and an empty value removes a label', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/', labels: { sid: 'temp', pendingTag: 'x' } });
  await until(() => pty.channel !== null);
  pty.relabel({ sid: 'real', pendingTag: '' });
  await until(() => core.calls.some((c) => c.method === 'terminal.label'));
  assert.deepEqual(core.calls.find((c) => c.method === 'terminal.label').params, { terminal: 't1', labels: { sid: 'real', pendingTag: '' } });
  assert.deepEqual(pty.labels, { app: 'axiboard', sid: 'real', runId: pty.labels.runId });
  engine.close();
});

for (const count of [1, 3]) {
  test(`with ${count} open, the reconnection ends and each terminal is attached again once, with its size`, async (t) => {
    const w = await reconnectingEngine(t);
    const ptys = [];
    for (let i = 0; i < count; i += 1) ptys.push(await w.open());
    await w.drop();
    ptys[0].resize(90, 33); // while there is no connection
    await w.fireTimer();
    await w.reconnected();
    assert.deepEqual(w.callsOn(1), ['list', ...ptys.map((pty) => `attach ${pty.address}`), 'probe']);
    const attached = w.connections[1].calls.filter((c) => c.method === 'terminal.attach').map((c) => c.params);
    assert.deepEqual(attached[0], { terminal: 't1', cols: 90, rows: 33, history: 0, resumed: true });
    ptys.forEach((pty, i) => {
      assert.equal(pty.channel, w.connections[1].channelOf(pty.address));
      pty.write(`keys ${i}`);
    });
    await turns();
    assert.deepEqual(
      w.typedOn(1),
      ptys.map((pty, i) => [pty.channel, `keys ${i}`]),
    );
    assert.deepEqual([w.delays, w.timers, w.connections.length], [[500], [], 2]);
    assert.deepEqual(
      ptys.flatMap((pty) => pty.exits),
      [],
    );
    assert.deepEqual(w.logged, ['[hc] reconnected']);
    w.engine.close();
  });
}

test('with no terminal open, the reconnection is as it always was', async (t) => {
  const w = await reconnectingEngine(t);
  await w.drop();
  const pty = w.engine.spawn('/bin/sh', [], { cwd: '/', labels: { sid: 'new' } });
  await turns();
  assert.equal(w.connections.length, 1, 'it waits');
  await w.fireTimer();
  await soon(() => pty.channel !== null, 'the new terminal is attached');
  assert.deepEqual(w.callsOn(1), ['list', 'run new', 'attach t1']);
  assert.deepEqual([w.delays, w.timers, w.connections.length], [[500], [], 2]);
  w.engine.close();
});

test('a start that fails says whether its program may be running', async (t) => {
  const failRun = {
    onCall: (msg, { fail }) => {
      if (msg.method !== 'terminal.run') return false;
      fail('spawn_failed', 'no such shell');
      return true;
    },
  };
  const failAttach = (kind) => ({
    onCall: (msg, { fail }) => {
      if (msg.method !== 'terminal.attach') return false;
      fail(kind, 'cannot attach');
      return true;
    },
  });
  const hold = (method) => ({ onCall: (msg) => msg.method === method });
  // [what happens, the core, how it ends, whether the program may be running]
  const cases = [
    ['the core refuses to start it', failRun, null, false],
    ['it ended before it could be attached', failAttach('not_found'), null, false],
    ['it runs, and cannot be attached', failAttach('busy'), null, true],
    ['the app closes before the answer', hold('terminal.run'), 'close', true],
    ['the app closes before it is sent', {}, 'close at once', false],
  ];
  for (const [what, plan, end, lost] of cases) {
    await t.test(what, async (st) => {
      const w = await reconnectingEngine(st, [plan]);
      const pty = w.engine.spawn('/bin/sh', [], { cwd: '/' });
      const exits = [];
      pty.onExit((info) => exits.push(info));
      if (end === 'close at once') w.engine.close();
      await turns();
      if (end === 'close') w.engine.close();
      await soon(() => exits.length === 1, 'the start fails');
      assert.deepEqual(exits, [{ exitCode: 1, signal: undefined, ...(lost && { lost: true }) }]);
      w.engine.close();
      for (const fire of w.timers.splice(0)) fire();
      await turns();
    });
  }
});

test("the token of Axiboard's tools is not in the error of a start, nor in the log", async () => {
  const token = 'Ab-_'.repeat(10) + 'xyz';
  const random = `AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`;
  // [its environment, what is shown of it]
  const cases = [
    [{ AXIBOARD_MCP_TOKEN: token }, '"AXIBOARD_MCP_TOKEN":"[token]"'],
    [{ [random]: token }, '"AXIBOARD_MCP_TOKEN_[name]":"[token]"'],
    [{ [random.toLowerCase()]: token }, '"axiboard_mcp_token_[name]":"[token]"'],
    [{ [random]: token, AXIBOARD_MCP_TOKEN: 'short', Axiboard_Mcp_Token_2: 'shorter' }, '"AXIBOARD_MCP_TOKEN_[name]":"[token]","AXIBOARD_MCP_TOKEN":"[token]","Axiboard_Mcp_Token_2":"[token]"'],
    [{ OTHER: 'value' }, '"OTHER":"value"'],
  ];
  for (const [env, expected] of cases) {
    // As if the core quoted the whole request.
    const core = fakeCore({
      onCall: (msg, { fail }) => {
        if (msg.method !== 'terminal.run') return false;
        fail('invalid', `bad request: ${JSON.stringify(msg.params)}`);
        return true;
      },
    });
    const logged = [];
    const engine = await createHcEngine({ connect: core.connect, log: { ...quiet, error: (...args) => logged.push(...args) } });
    await engine.list();
    const pty = engine.spawn('/bin/sh', [], { cwd: '/', env });
    const out = [];
    const exits = [];
    pty.onData((text) => out.push(text));
    pty.onExit((info) => exits.push(info));
    await until(() => exits.length === 1);
    const shown = out.join('') + logged.map((entry) => `${entry} ${entry?.stack} ${JSON.stringify(entry)}`).join('');
    assert.match(out.join(''), /could not start this terminal in herdr-core: bad request/);
    assert.ok(logged.length > 0);
    // Eight characters of the name: the run's id, which the request quotes too, is random and can hold four.
    assert.equal(shown.includes(token) || shown.includes('0f'.repeat(4)), false);
    assert.equal(out.join('').includes(expected), true, 'the rest is as it was');
    assert.equal(core.calls.find((call) => call.method === 'terminal.run').params.env, core.calls.at(-1).params.env);
    engine.close();
  }
});

test('the list for picking up sessions is the live terminals; what may be running is everything not known to have ended', async () => {
  const answers = [];
  const core = fakeCore({
    onCall(msg, { fail }) {
      if (msg.method !== 'terminal.list') return false;
      const answer = answers.shift();
      if (answer === 'fails') fail('broken', 'no list');
      else core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: answer }))));
      return true;
    },
  });
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  assert.equal(engine.mayBeRunning(), null, 'nothing was listed yet');

  const records = [{ address: 't1', state: 'live' }, { address: 't2', state: 'live', reason: 'killed' }, { address: 't3' }, { address: 't4', state: 'starting' }, { address: 't5', state: 'finished' }, { address: 't6', state: 'finished', reason: 'killed' }, { address: 't7', state: 'finished', reason: 'other' }];
  const list = async (answer) => {
    answers.push(answer);
    return engine.list();
  };
  const addresses = (found) => found.map((record) => record.address);
  assert.deepEqual(addresses(await list({ terminals: records })), ['t1']);
  assert.deepEqual(addresses(engine.mayBeRunning()), ['t1', 't2', 't3', 't4', 't7']);
  assert.deepEqual(engine.mayBeRunning()[1], records[1], 'as they came');

  // Each list counts alone: after one that fails, or is not one, what an earlier one said is not used.
  await assert.rejects(list('fails'), /diagnostic withheld/);
  assert.equal(engine.mayBeRunning(), null);
  assert.deepEqual(await list({ terminals: [] }), []);
  assert.deepEqual(engine.mayBeRunning(), []);
  for (const answer of [{}, { terminals: null }]) {
    assert.deepEqual(await list(answer), []);
    assert.equal(engine.mayBeRunning(), null, JSON.stringify(answer));
  }
  for (const answer of [null, { terminals: {} }]) {
    await assert.rejects(list(answer), TypeError);
    assert.equal(engine.mayBeRunning(), null, JSON.stringify(answer));
  }
  engine.close();
});

/** A core that answers `probe` with a failure of its own words. */
function failProbe(msg, { fail }) {
  if (msg.method !== 'probe') return false;
  fail('internal', 'private details');
  return true;
}

test('each connection inventories its own terminals before revealing diagnostic details', async (t) => {
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', (fn) => {
    timers.push(fn);
    return fn;
  });
  const unknown = [{ address: 'kept', labels: { app: 'axiboard' }, state: 'live' }];
  const cores = [fakeCore({ terminals: unknown, onCall: failProbe }), fakeCore({ onCall: failProbe }), fakeCore({ terminals: unknown, onCall: failProbe })];
  const connections = [];
  const logs = [];
  const engine = await createHcEngine({
    connect() {
      const conn = { ...cores[connections.length].connect(), stderr: new PassThrough() };
      connections.push(conn);
      return conn;
    },
    log: { ...quiet, warn: (line) => logs.push(line) },
  });
  t.after(() => engine.close());
  const nextConnection = async () => {
    connections.at(-1).output.end();
    await soon(() => timers.length, 'a reconnect is scheduled');
    timers.shift()();
    await soon(() => engine.isConnected(), 'reconnected');
  };
  await engine.list();
  await assert.rejects(engine._call('probe'), /diagnostic withheld/);
  await nextConnection();
  await assert.rejects(engine._call('probe'), /private details/);
  connections[0].stderr.end('old diagnostic');
  connections[1].stderr.write('current diagnostic\n');
  await turns();
  assert.ok(logs.includes('[hc] herdr-core diagnostic withheld'));
  assert.ok(!logs.join(' ').includes('old diagnostic'));
  assert.ok(logs.includes('[hc] current diagnostic'));
  await nextConnection();
  await assert.rejects(engine._call('probe'), /diagnostic withheld/);
});

/** A terminal started by the engine, then a reconnect to a core that kept it: what does the next error show? */
async function errorAfterReconnect(t, { spawnOptions, change = () => {} }) {
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', (fn) => {
    timers.push(fn);
    return fn;
  });
  const terminals = [];
  const cores = [fakeCore({ terminals, onCall: failProbe }), fakeCore({ terminals, onCall: failProbe })];
  const connections = [];
  const engine = await createHcEngine({
    connect() {
      const conn = cores[connections.length].connect();
      connections.push(conn);
      return conn;
    },
    log: quiet,
  });
  t.after(() => engine.close());
  await engine.list();
  const pty = engine.spawn('/bin/sh', [], { cwd: '/', ...spawnOptions });
  await soon(() => pty.channel !== null, 'it starts');
  change(terminals);
  connections.at(-1).output.end();
  await soon(() => timers.length, 'a reconnect is scheduled');
  timers.shift()();
  await soon(() => engine.isConnected(), 'reconnected');
  return engine._call('probe');
}

test('after a reconnect, a terminal this engine started without a token is known, so an error is readable', async (t) => {
  await assert.rejects(errorAfterReconnect(t, { spawnOptions: {} }), /private details/);
});

test('after a reconnect, a terminal whose token hash is not the one stored stays unknown, and an error is withheld', async (t) => {
  const token = `${'Zx-_'.repeat(10)}abc`;
  const spawnOptions = { env: { [`AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`]: token }, labels: { tokenHash: HASH } };
  await assert.rejects(
    errorAfterReconnect(t, {
      spawnOptions,
      change: (terminals) => {
        terminals[0].labels.tokenHash = 'c3d4'.repeat(16);
      },
    }),
    /diagnostic withheld/,
  );
});

test('a reconnection that fails logs no token', async (t) => {
  const token = `${'Zx-_'.repeat(10)}abc`;
  const name = `AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`;
  const refuse = {
    onCall: (msg, { fail }) => {
      if (msg.method !== 'events.subscribe') return false;
      fail('broken', `${name} is ${token}${HASH}`);
      return true;
    },
  };
  const cores = [fakeCore(), fakeCore(refuse), fakeCore()];
  const connections = [];
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', (fn) => {
    timers.push(fn);
    return fn;
  });
  const warned = [];
  const engine = await createHcEngine({
    connect: () => {
      const stdio = cores[connections.length].connect();
      connections.push(stdio);
      return stdio;
    },
    log: { ...quiet, warn: (text) => warned.push(text) },
  });
  await engine.list();
  const pty = engine.spawn('/bin/sh', [], { cwd: '/', env: { [name]: token } });
  await soon(() => pty.channel !== null, 'it starts');
  connections[0].output.end();
  await soon(() => timers.length === 1, 'a reconnection begins');
  timers.shift()();
  await soon(() => warned.some((text) => text.includes('reconnect failed')), 'it fails');
  engine.close();
  for (const fire of timers.splice(0)) fire();
  await turns();
  assert.ok(warned.includes('[hc] reconnect failed: herdr-core diagnostic withheld'), warned.join(' | '));
});
