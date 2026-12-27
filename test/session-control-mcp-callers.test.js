// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-control-mcp.ts: who calls, by its token, and cancelling a call.
const srcPaths = require('../testing/paths');
const { test, NOT_OPEN, TOOLS_OFF, request, toolCall, cancelOf, toolResult, until, connect, rawMessage, post, assertRefused, FOLDER, startApp, captureServers } = require('./helpers/session-control-mcp-rig');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { inspect } = require('node:util');
const { TOOLS } = require(srcPaths.file('session-control-tools'));

const CANCELLED = 'The call was cancelled.';

test('each token acts only as its own session, whatever else the request says', async () => {
  const app = await startApp();
  const [one, two] = ['s1', 's2'].map((id) => app.open(id));
  assert.deepEqual([await app.callerOf(one), await app.callerOf(two)], ['s1', 's2']);

  const hash = app.row('s2').controlTokenHash;
  const claims = { sessionId: 's2', callerId: 's2', caller: 's2', token: two, _meta: { 'ai.opencode/sessionID': 's2' } };
  assert.equal(await app.callerOf(one, claims), 's1');
  const message = {
    ...toolCall('s2', 'list_sessions', claims),
    callerId: 's2',
    sessionId: 's2',
    _meta: { callerId: 's2' },
  };
  message.params = { ...message.params, callerId: 's2', sessionId: 's2', _meta: { 'ai.opencode/sessionID': 's2', callerId: 's2' } };
  const headers = { 'Mcp-Session-Id': 's2', 'X-Session-Id': 's2', 'X-Caller-Id': 's2', Cookie: `token=${two}`, 'Proxy-Authorization': `Bearer ${two}` };
  const { json } = await post(app.port, message, { token: one, headers });
  assert.equal(json.id, 's2');
  assert.deepEqual(
    JSON.parse(json.result.content[0].text).map((session) => session.sessionId),
    ['s1'],
  );
  // Neither the id of a session nor its stored hash is a token.
  for (const token of ['s2', hash]) assert.equal((await post(app.port, message, { token })).status, 401);
});

test('an old token gets 401, and the new one works', async () => {
  const app = await startApp();
  const old = app.open('s1');
  assert.equal(await app.callerOf(old), 's1');
  const renewed = app.tokens.issue('s1');
  assert.equal((await post(app.port, toolCall(1, 'list_sessions'), { token: old })).status, 401);
  assert.equal((await post(app.port, request(1, 'ping'), { token: old })).status, 401);
  assert.equal(await app.callerOf(renewed), 's1');
});

test('a token works only while its session is a running CLI, and is checked at each call', async () => {
  const app = await startApp();
  const refused = { text: NOT_OPEN, isError: true };
  const token = app.open('s1');
  const tools = TOOLS.map(({ name }) => name);
  const tryAll = async (caller, expected) => {
    for (const tool of tools) assert.deepEqual(await app.use(caller, tool, { sessionId: 's1', sessionIds: ['s1'], prompt: 'Do it' }), expected, tool);
    // A tool that does not exist says nothing more to a session that may not call.
    assert.deepEqual(await app.use(caller, 'no_such_tool', {}), expected);
  };
  assert.equal(await app.callerOf(token), 's1');
  app.exit('s1');
  await tryAll(token, refused);
  app.close('s1');
  await tryAll(token, refused);
  await tryAll(app.open('terminal', { isPlainTerminal: true, runtime: null }), refused);
  assert.equal(await app.callerOf(app.open('s1')), 's1', 'open again');
  assert.deepEqual(app.launches, []);
  // What needs no caller is answered all the same.
  assert.equal((await post(app.port, request(1, 'tools/list'), { token: app.open('gone', { exited: true }) })).json.result.tools.length, TOOLS.length);
});

test('a token works only while the tools are on in the folder of its session', async () => {
  const app = await startApp();
  const token = app.open('s1');
  const elsewhere = app.open('s2', { projectPath: '/Users/demo/other' });
  app.foldersOff.add(FOLDER);
  for (const { name } of TOOLS) {
    const args = { sessionId: 's1', sessionIds: ['s1'], prompt: 'Do it' };
    assert.deepEqual(await app.use(token, name, args), { text: TOOLS_OFF, isError: true }, name);
  }
  assert.equal(await app.callerOf(elsewhere), 's2');
  app.foldersOff.delete(FOLDER);
  assert.equal(await app.callerOf(token), 's1');
  assert.deepEqual(app.launches, []);
});

test('a token follows its session to a new id, not to the session that then has the old one', async () => {
  const app = await startApp();
  const token = app.open('first');
  assert.equal(await app.callerOf(token), 'first');
  app.move('first', 'second');
  assert.equal(await app.callerOf(token), 'second');
  const reopened = app.open('first');
  assert.deepEqual([await app.callerOf(token), await app.callerOf(reopened)], ['second', 'first']);
  app.exit('first');
  app.close('first');
  assert.equal(await app.callerOf(token), 'second');
  assert.deepEqual(await app.use(reopened, 'list_sessions'), { text: NOT_OPEN, isError: true });
});

/** Send all of a request but the end of its body. `finish` sends the rest, and resolves with the answer. */
async function halfSent(app, message, token) {
  const text = rawMessage(app.port, message, { token });
  const connection = connect(app.port);
  connection.write(text.slice(0, -1));
  return {
    connection,
    finish() {
      connection.write(text.slice(-1));
      return connection.answer();
    },
  };
}

test('what changes while a body arrives counts: another id, another session on the old one, an old token', async () => {
  const asked = [];
  const app = await startApp();
  const { resolve } = app.tokens;
  app.tokens.resolve = (token) => {
    asked.push(token);
    return resolve(token);
  };
  const slow = async (token) => {
    asked.length = 0;
    const sent = await halfSent(app, toolCall(1, 'list_sessions'), token);
    await until(() => asked.length === 1, 'its token is accepted before its body is there');
    return sent;
  };

  const token = app.open('first');
  let sent = await slow(token);
  app.move('first', 'second');
  app.open('first');
  let answer = await sent.finish();
  assert.deepEqual(
    JSON.parse(JSON.parse(answer.body).result.content[0].text).map((s) => s.sessionId),
    ['second'],
  );

  sent = await slow(token);
  app.foldersOff.add(FOLDER);
  answer = await sent.finish();
  assert.deepEqual(JSON.parse(answer.body), toolResult(1, TOOLS_OFF, true));
  app.foldersOff.clear();

  const calls = app.signals.length;
  sent = await slow(token);
  app.tokens.issue('second');
  assertRefused(await sent.finish(), 401);
  assert.equal(app.signals.length, calls, 'nothing runs');
});

// --- Cancelling ---

/** A call sent over a connection of its own, once the core has it: { connection, signal, answer }. */
async function startCall(app, token, message, connection = connect(app.port)) {
  const before = app.signals.length;
  connection.write(rawMessage(app.port, message, { token }));
  await until(() => app.signals.length === before + 1, 'the core gets the call');
  return { connection, signal: app.signals[before], answer: async () => JSON.parse((await connection.answer()).body) };
}

const waitFor = (id, sessionId = 'other') => toolCall(id, 'wait_for_sessions', { sessionIds: [sessionId], until: 'exited', timeoutSeconds: 570 });
const startOne = (id, prompt) => toolCall(id, 'start_session', { prompt });

// Each resolves once the call has been told to stop.
const CANCELS = {
  'its connection closes': async (_app, call) => {
    call.connection.socket.destroy();
  },
  'its connection is reset': async (_app, call) => {
    call.connection.socket.resetAndDestroy();
  },
  'its client stops sending': async (_app, call) => {
    call.connection.socket.end();
  },
  'its session cancels it': async (app, _call, token, id) => {
    assert.equal((await post(app.port, cancelOf(id), { token })).status, 202);
  },
  'the server stops': async (app) => {
    await app.server.stop();
  },
};

for (const [how, cancel] of Object.entries(CANCELS)) {
  test(`a wait ends when ${how}`, async () => {
    const app = await startApp();
    app.squad('s1', 'other');
    const token = app.open('s1');
    app.open('other');
    const call = await startCall(app, token, waitFor(7));
    await until(() => app.timers.size === 1, 'the wait starts');
    assert.equal(call.signal.aborted, false);
    await cancel(app, call, token, 7);
    await until(() => call.signal.aborted, 'the signal is aborted');
    await until(() => app.timers.size === 0, 'the wait is over');
    if (how === 'its session cancels it') assert.deepEqual(await call.answer(), toolResult(7, CANCELLED, true));
    else await call.connection.closed();
    assert.deepEqual(app.log.entries, []);
  });

  test(`a start_session that waits for its turn starts nothing when ${how}`, async () => {
    const app = await startApp();
    const token = app.open('s1');
    const launching = Promise.withResolvers();
    app.launch = () => launching.promise;
    const first = await startCall(app, app.open('busy'), startOne(1, 'The first one'));
    await until(() => app.launches.length === 1, 'the first one starts');
    const second = await startCall(app, token, startOne('next', 'The second one'));
    await cancel(app, second, token, 'next');
    await until(() => second.signal.aborted, 'the signal is aborted');
    assert.equal(first.signal.aborted, how === 'the server stops', 'only the call that was cancelled stops');
    launching.resolve({ error: 'It did not start.' });
    if (how === 'its session cancels it') assert.deepEqual(await second.answer(), toolResult('next', CANCELLED, true));
    if (how !== 'the server stops') assert.deepEqual(await first.answer(), toolResult(1, 'It did not start.', true));
    await delay(0);
    assert.deepEqual(
      app.launches.map((spec) => spec.initialPrompt),
      ['Task:\nThe first one'],
    );
    assert.deepEqual(app.log.entries, []);
  });
}

test('a call that was behind another one on its connection stops too when that closes', async () => {
  const app = await startApp();
  app.squad('s1', 'other');
  const token = app.open('s1');
  app.open('other');
  const connection = connect(app.port);
  const calls = [];
  for (const id of [1, 2, 3]) calls.push(await startCall(app, token, waitFor(id), connection));
  connection.socket.destroy();
  await until(() => calls.every((call) => call.signal.aborted) && app.timers.size === 0, 'all three stop');
  assert.ok(
    calls.every((call) => call.signal.aborted),
    'all three stopped',
  );
});

test("a session cannot cancel another one's call, also after one of them changes id", async () => {
  const app = await startApp();
  app.squad('first', 'other');
  const token = app.open('first');
  const others = [app.open('other')];
  const call = await startCall(app, token, waitFor(7));
  const othersCancel = async (what) => {
    for (const other of others) assert.equal((await post(app.port, cancelOf(7), { token: other })).status, 202);
    assert.equal(call.signal.aborted, false, what);
  };
  await othersCancel('another session');
  app.move('first', 'second');
  others.push(app.open('first'));
  await othersCancel('the session that has its old id now');
  app.move('first', 'third');
  app.move('other', 'fourth');
  await othersCancel('sessions that have changed id');
  for (const wrong of [null, 'wrong']) assert.equal((await post(app.port, cancelOf(7), { token: wrong })).status, 401);
  assert.equal(call.signal.aborted, false);

  // Its own session still can, with its new id.
  assert.equal((await post(app.port, cancelOf(7), { token })).status, 202);
  assert.equal(call.signal.aborted, true);
  assert.deepEqual(await call.answer(), toolResult(7, CANCELLED, true));
});

test('a cancellation names one id, with its type', async () => {
  const app = await startApp();
  app.squad('s1', 'other');
  const token = app.open('s1');
  app.open('other');
  const ids = [1, '1', 0, '', '0', 'a'];
  const calls = [];
  for (const id of ids) calls.push({ id, ...(await startCall(app, token, waitFor(id))) });
  const aborted = () => calls.filter((call) => call.signal.aborted).map((call) => call.id);

  for (const none of [undefined, null, true, [1], { id: 1 }, 2, '2', 'A']) await post(app.port, cancelOf(none), { token });
  const notCancellations = [{ ...cancelOf(1), id: 99 }, { ...cancelOf(1), jsonrpc: '1.0' }, [cancelOf(1)], { ...cancelOf(1), method: 'cancel' }];
  for (const message of notCancellations) await post(app.port, message, { token });
  assert.deepEqual(aborted(), []);

  const expected = [];
  for (const id of ['1', 0, '']) {
    await post(app.port, cancelOf(id), { token });
    expected.push(id);
    assert.deepEqual(
      aborted(),
      ids.filter((one) => expected.includes(one)),
      inspect(id),
    );
  }
  for (const call of calls.filter((one) => expected.includes(one.id))) {
    assert.deepEqual(await call.answer(), toolResult(call.id, CANCELLED, true));
  }
  assert.equal(app.timers.size, 3, 'the others still wait');
});

test('when an id is used twice, each call has its own signal, and one cancellation stops both', async () => {
  const app = await startApp();
  app.squad('s1', 'other', 'third');
  const token = app.open('s1');
  app.open('other');
  app.open('third');
  const [a, b, c] = [await startCall(app, token, waitFor(5, 'other')), await startCall(app, token, waitFor(5, 'third')), await startCall(app, token, waitFor(5, 'third'))];
  assert.equal(new Set([a, b, c].map((call) => call.signal)).size, 3);
  app.exit('other');
  const ended = await a.answer();
  assert.deepEqual(JSON.parse(ended.result.content[0].text).done, [{ sessionId: 'other', state: 'exited' }]);
  // One has ended, and the connection of another closes: the last one goes on.
  b.connection.socket.destroy();
  await until(() => b.signal.aborted, 'the second one stops');
  const d = await startCall(app, token, waitFor(5, 'third'));
  assert.deepEqual(
    [a, b, c, d].map((call) => call.signal.aborted),
    [false, true, false, false],
  );
  await post(app.port, cancelOf(5), { token });
  assert.deepEqual(
    [a, b, c, d].map((call) => call.signal.aborted),
    [false, true, true, true],
  );
  for (const call of [c, d]) assert.deepEqual(await call.answer(), toolResult(5, CANCELLED, true));
});

test('nothing is kept once a call ends, however it ends', async (t) => {
  const servers = captureServers(t);
  const sockets = [];
  const app = await startApp();
  servers[0].on('connection', (socket) => {
    sockets.push(socket);
  });
  app.squad('s1', 'other');
  const token = app.open('s1');
  app.open('other');
  const connection = connect(app.port);
  const listeners = () => ['close', 'error', 'end', 'data'].map((name) => sockets[0].listenerCount(name));

  const ended = [];
  const run = async (message) => {
    const call = await startCall(app, token, message, connection);
    await connection.answer();
    ended.push(call.signal);
  };
  await run(toolCall(1, 'list_sessions'));
  const before = listeners();
  for (let i = 0; i < 12; i++) await run(toolCall(1, 'list_sessions'));
  await run(toolCall(1, 'no_such_tool')); // refused
  await run(toolCall(1, 'wait_for_sessions', { sessionIds: ['stranger'] }));
  app.readTail = async () => {
    throw new Error('unreadable');
  };
  await run(toolCall(1, 'read_session', { sessionId: 'other' })); // fails
  assert.deepEqual(listeners(), before, 'nothing piles up on a connection that is used again');

  const cancelled = await startCall(app, token, waitFor(1), connection);
  await post(app.port, cancelOf(1), { token });
  await connection.answer();
  assert.equal(cancelled.signal.aborted, true);
  assert.equal(app.timers.size, 0);

  // None of the ways to cancel reaches a call that has ended.
  await post(app.port, cancelOf(1), { token });
  connection.socket.destroy();
  await until(() => sockets[0].destroyed, 'the server sees it close');
  await app.server.stop();
  assert.deepEqual(
    ended.filter((signal) => signal.aborted),
    [],
  );
});

test('a call that is cancelled after the server starts again is not one of before', async () => {
  const app = await startApp();
  const token = app.open('s1');
  const launching = Promise.withResolvers();
  app.launch = () => launching.promise;
  const before = await startCall(app, token, startOne(1, 'Before'));
  await app.server.stop();
  assert.equal(before.signal.aborted, true);

  app.port = await app.server.start(app.port);
  app.squad('s1', 'other');
  app.open('other');
  const after = await startCall(app, token, waitFor(1));
  assert.equal(after.signal.aborted, false);
  launching.resolve({ error: 'It did not start.' }); // the old call ends only now
  await delay(0);
  assert.equal(after.signal.aborted, false);
  await post(app.port, cancelOf(1), { token });
  assert.deepEqual(await after.answer(), toolResult(1, CANCELLED, true));
});
