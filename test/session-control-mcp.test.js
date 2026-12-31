// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every check of the MCP server of the tools, on the Node of the system and on the one inside Electron, as in the app.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { test, rawRequest, chunked } = require('./helpers/session-control-mcp-rig');

// --- Every check, on the system's Node and on Electron's ---

// The app runs on the Node inside Electron, whose HTTP code is not the same as this one's, so every check runs on both.
// There it runs as text: every function from here to checkEveryRequest is in it (see PARTS), and outside them they use
// only rawRequest and chunked.

/** The body of a call of a tool. */
function toolCall() {
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_sessions' } });
}

/** A server of the tools on a port of its own, with what it logged and how often a tool ran. */
async function serveMcp(root, tokens, servers) {
  const path = require('node:path');
  const { createMcpHttpServer } = require(require(path.join(root, 'testing', 'paths.js')).file('session-control-mcp'));
  const served = { logged: [], calls: 0 };
  const add = (...args) => {
    served.logged.push(String(args.at(-1)));
  };
  const server = createMcpHttpServer({
    control: {
      tools: () => [],
      checkCaller: (callerId) => ({ ok: true, callerId }),
      call: async (callerId) => {
        served.calls += 1;
        return { ok: true, value: callerId };
      },
    },
    tokens,
    log: { error: add, warn: add, info: add, debug: add },
    appVersion: '1.2.3',
  });
  servers.push(server);
  served.port = await server.start(0);
  return served;
}

/**
 * Send each text once the one before it has its answer, over one connection.
 * Resolves every status that comes back, in order, such as "100 200". After a
 * refusal it waits for the connection to close. `endless` goes on sending.
 */
function sendRequests(port, texts, sockets, { answers = texts.length, endless = false } = {}) {
  const net = require('node:net');
  const CLOSES = ['401', '403', '404', '405', '413', '417', '500']; // a refusal closes its connection
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    sockets.add(socket);
    let received = '';
    let sent = 1;
    let pump = null;
    const statuses = () => [...received.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map((match) => match[1]);
    const end = (note) => {
      clearTimeout(limit);
      clearInterval(pump);
      socket.destroy();
      resolve([...statuses(), ...note].join(' '));
    };
    const limit = setTimeout(() => end(['NOT CLOSED']), 4000);
    socket.on('error', () => {}); // a reset is one way to close it
    socket.on('close', () => end([]));
    socket.on('connect', () => {
      socket.write(texts[0]);
      if (endless) pump = setInterval(() => socket.write(chunked('a'.repeat(1000), { ended: false })), 5);
    });
    socket.on('data', (data) => {
      received += data.toString('latin1');
      const final = statuses().filter((status) => status !== '100');
      if (final.length === sent && sent < texts.length) {
        socket.write(texts[sent]);
        sent += 1;
      } else if (final.length >= answers && !CLOSES.includes(final.at(-1))) {
        end([]);
      }
    });
  });
}

/** Names that every object has. They come before anything else is right, too. */
function objectNameCases(add) {
  for (const name of ['__proto__', 'constructor', '__PROTO__', 'Constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    for (const odd of [[`${name}: x`], [`${name}: x`, `${name}: y`], [`${name}:`]]) {
      const what = odd.join(' + ');
      add(`${what}, without a token`, '401', { token: null, headers: odd });
      add(`${what}, with a wrong token`, '401', { token: 'wrong', headers: odd });
      add(`${what}, with an Origin and no token`, '403', { token: null, headers: [...odd, 'Origin: http://example.com'] });
      add(`${what}, with an Origin first`, '403', { headers: ['Origin: null', ...odd] });
      add(`${what}, with another Host`, '403', { host: 'example.com', headers: odd });
      add(`${what}, with everything right`, '200', { headers: odd });
    }
  }
}

/** Headers after the first 1000, and names in any case. */
function lateHeaderCases(add, { late, ours, tooLong }) {
  add('a late Origin', '403', { headers: [...late, 'Origin: http://example.com'] });
  add('a late Origin in another case, empty', '403', { headers: [...late, 'oRiGiN:'] });
  add('a late Origin, without a token', '403', { token: null, headers: [...late, 'ORIGIN: null'] });
  add('a late second Host', '403', { headers: [...late, 'hOsT: example.com'] });
  add('a late second Host, the same one', '403', { headers: [...late, `HOST: ${ours}`] });
  add('a late Host, the only one', '200', { host: null, headers: [...late, `hOsT: ${ours}`] });
  add('a late wrong Host, the only one', '403', { host: null, headers: [...late, 'Host: example.com'] });
  add('a late Authorization, the only one', '200', { token: null, headers: [...late, 'AUTHORIZATION: Bearer token-1'] });
  add('a late wrong Authorization', '401', { token: null, headers: [...late, 'Authorization: Bearer wrong'] });
  add('a late Content-Length over the limit', '413', { headers: [...late, tooLong] });
  add('a late Expect: other', '417', { headers: [...late, 'Expect: other'] });
  add('a late Expect: 100-continue', '100 200', { headers: [...late, 'Expect: 100-continue'] });
  add('many headers and nothing wrong', '200', { headers: late });
  add('a second Host in another case', '403', { headers: ['hOST: example.com'] });
  add('an Origin in another case', '403', { headers: ['oRIGIN: null'] });
}

/** The order of the checks: each request is wrong in all that follows, too. */
function orderCases(add, tooLong) {
  for (const expectation of [[], ['Expect: other'], ['Expect: 100-continue, other'], ['Expect:']]) {
    const all = { target: '/other', method: 'PUT', token: 'wrong', headers: [...expectation, tooLong], body: '' };
    const what = expectation[0] ?? 'no Expect';
    add(`${what}: Origin`, '403', { ...all, headers: ['Origin: null', ...all.headers] });
    add(`${what}: Host`, '403', { ...all, host: 'example.com' });
    add(`${what}: no Host`, '403', { ...all, host: null });
    add(`${what}: path`, '404', all);
    add(`${what}: method`, '405', { ...all, target: '/mcp' });
    add(`${what}: token`, '401', { ...all, target: '/mcp', method: 'POST' });
    add(`${what}: what comes after the token`, expectation.length ? '417' : '413', { headers: all.headers, body: '' });
  }
  add('100-continue without a token', '401', { token: null, headers: ['Expect: 100-continue'] });
  add('100-continue with an Origin', '403', { headers: ['Expect: 100-continue', 'Origin: null'] });
  add('100-continue and a body too long', '413', { headers: ['Expect: 100-continue', tooLong], body: '' });
}

/** Only one Expect, with only 100-continue, is asked for its body. */
function expectCases(add) {
  for (const value of ['100-continue', '100-CONTINUE', '  100-Continue  ']) add(`Expect: "${value}"`, '100 200', { headers: [`Expect: ${value}`] });
  add('EXPECT: 100-continue', '100 200', { headers: ['EXPECT: 100-continue'] });
  for (const value of ['', 'other', 'OTHER', '100-continue, other', 'other, 100-continue', '100-continue, 100-continue', '100-continue,', '100-continue;q=1', 'x-100-continue', '100-continuex', '100', '"100-continue"']) {
    add(`Expect: "${value}"`, '417', { headers: [`Expect: ${value}`] });
    add(`Expect: "${value}", HTTP/1.0`, '417', { version: '1.0', headers: [`Expect: ${value}`] });
  }
  for (const pair of [
    ['100-continue', 'other'],
    ['other', '100-continue'],
    ['100-continue', '100-continue'],
    ['', '100-continue'],
  ]) {
    add(`two Expect headers: ${JSON.stringify(pair)}`, '417', { headers: [`Expect: ${pair[0]}`, `eXPECT: ${pair[1]}`] });
  }
  add('100-continue, HTTP/1.0: there is no 100', '200', { version: '1.0', headers: ['Expect: 100-continue'] });
}

/** The main cases of each check. */
function mainCases(add, port) {
  const MAX_BODY = 1_048_576;
  const ours = `127.0.0.1:${port}`;
  const call = toolCall();
  for (const origin of ['null', '', `http://${ours}`]) add(`Origin: "${origin}"`, '403', { headers: [`Origin: ${origin}`] });
  for (const host of [null, '', '127.0.0.1', `[::1]:${port}`, `localhost.:${port}`, `LOCALHOST:${port}`, [ours, ours], [ours, 'example.com']]) {
    add(`Host: ${JSON.stringify(host)}`, '403', { host });
  }
  add('Host: localhost', '200', { host: `localhost:${port}` });
  for (const target of ['/', '/mcp/', `http://${ours}/mcp`]) add(target, '404', { target });
  for (const method of ['GET', 'HEAD', 'OPTIONS']) add(method, '405', { method });
  add('Upgrade', '200', { headers: ['Connection: Upgrade', 'Upgrade: websocket'] });
  add('Upgrade with an Origin', '403', { headers: ['Connection: Upgrade', 'Upgrade: websocket', 'Origin: null'] });
  for (const authorization of [[], ['Bearer wrong'], ['Basic token-1'], ['Bearer __proto__'], ['Bearer constructor'], ['']]) {
    add(`Authorization: ${JSON.stringify(authorization)}`, '401', { token: null, headers: authorization.map((value) => `Authorization: ${value}`) });
  }
  add('invalid JSON', '400', { body: '{' });
  add('a notification', '202', { body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'list_sessions' } }) });
  add('1 MB', '200', { body: call.padEnd(MAX_BODY, ' ') });
  add('1 MB and a byte', '413', { body: call.padEnd(MAX_BODY + 1, ' ') });
  const inChunks = (length) => ({ headers: ['Transfer-Encoding: chunked'], body: chunked(call.padEnd(length, ' ')) });
  add('1 MB in chunks', '200', inChunks(MAX_BODY));
  add('1 MB and a byte in chunks', '413', inChunks(MAX_BODY + 1));
}

/** Every request on a connection of its own: what it is, what it should get, and how it differs from a right one. */
function everyCase(port, late) {
  const cases = [];
  const add = (what, expected, changes) => {
    cases.push([what, expected, { body: toolCall(), ...changes }]);
  };
  const tooLong = 'Content-Length: 1048577';
  objectNameCases(add);
  lateHeaderCases(add, { late, ours: `127.0.0.1:${port}`, tooLong });
  orderCases(add, tooLong);
  expectCases(add);
  mainCases(add, port);
  return cases;
}

/** Queues every request that has a connection of its own; the calls of a tool they should make. */
function queueCases({ port, late, send, check }, tasks) {
  let calls = 0;
  for (const [what, expected, changes] of everyCase(port, late)) {
    tasks.push(async () => check(what, expected, await send(port, [rawRequest(port, changes)])));
    if (expected.endsWith('200')) calls += 1;
  }
  return calls;
}

/** On one connection, only a later request is wrong, whether it waits for the first answer or not. Queues them; their calls. */
function queueLaterRequests({ port, late, send, check }, right, tasks) {
  let calls = 0;
  for (const [status, changes] of [
    ['403', { headers: ['Origin: null'] }],
    ['403', { headers: ['hOsT: example.com'] }],
    ['403', { headers: [...late, 'Origin: null'] }],
    ['403', { token: null, headers: ['__proto__: x', 'Origin: null'] }],
    ['401', { token: null, headers: ['__proto__: x'] }],
    ['401', { token: null, headers: ['constructor: x'] }],
    ['401', { token: null, headers: ['Expect: other'] }],
    ['417', { headers: ['Expect: other'] }],
    ['417', { headers: ['Expect: 100-continue', 'Expect: other'] }],
  ]) {
    const later = rawRequest(port, { body: toolCall(), ...changes });
    const what = `a later request: ${JSON.stringify(changes).replace(/("a: b",)+/, '(many),')}`;
    tasks.push(async () => check(what, `200 200 ${status}`, await send(port, [right, right, later])));
    tasks.push(async () => check(`${what}, sent together`, `200 200 ${status}`, await send(port, [right + right + later], { answers: 3 })));
    calls += 4;
  }
  return calls;
}

/** A body that never ends does not keep a refused connection open. */
function endlessBodies({ port, late, send, check }) {
  return Promise.all(
    [
      ['417', { headers: ['Expect: other'] }],
      ['401', { token: null, headers: ['Expect: other'] }],
      ['403', { host: 'example.com', token: null, headers: ['Expect: other'] }],
      ['401', { token: null, headers: ['__proto__: x'] }],
      ['403', { headers: [...late, 'Origin: null'] }],
    ].map(async ([status, changes]) => {
      const headers = [...changes.headers, 'Transfer-Encoding: chunked'];
      const what = `an endless body: ${JSON.stringify(changes).replace(/("a: b",)+/, '(many),')}`;
      check(what, status, await send(port, [rawRequest(port, { ...changes, headers })], { endless: true }));
    }),
  );
}

/** The answer to one request over a connection of its own, which it closes (4 s at most). */
function answerTo(port, request, sockets) {
  const net = require('node:net');
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    sockets.add(socket);
    let text = '';
    const limit = setTimeout(() => socket.destroy(), 4000);
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(limit);
      resolve(text);
    });
    socket.on('data', (data) => {
      text += data.toString('latin1');
    });
    socket.write(request);
  });
}

/** Repeated Authorization headers: one token, the first, is both checked and used. The calls of a tool they make. */
async function repeatedAuthorization({ port, late, check }, sockets) {
  let calls = 0;
  for (const [first, second, expected] of [
    ['token-1', 'token-2', 's1'],
    ['token-2', 'token-1', 's2'],
    ['token-1', 'wrong', 's1'],
    ['wrong', 'token-1', null],
  ]) {
    for (const between of [[], late]) {
      const headers = [`Authorization: Bearer ${first}`, ...between, `aUTHORIZATION: Bearer ${second}`];
      const response = await answerTo(port, rawRequest(port, { token: null, headers: [...headers, 'Connection: close'], body: toolCall() }), sockets);
      const caller = /HTTP\/1\.1 200 /.test(response) ? JSON.parse(JSON.parse(response.split('\r\n\r\n')[1]).result.content[0].text) : null;
      check(`Authorization ${first} then ${second}${between.length ? ', late' : ''}: who calls`, String(expected), String(caller));
      if (expected) calls += 1;
    }
  }
  return calls;
}

/** What Node's own parser refuses. What it answers is its own business. */
function queueParserRefusals({ port, send }, tasks, wrong) {
  const ours = `127.0.0.1:${port}`;
  for (const text of [
    '\0\0\0\r\n\r\n',
    'GET\r\n\r\n',
    `POST /mcp HTTP/9.9\r\nHost: ${ours}\r\n\r\n`,
    `CONNECT x:1 HTTP/1.1\r\nHost: ${ours}\r\n\r\n`,
    rawRequest(port, { token: null, headers: [`X: ${'a'.repeat(20_000)}`] }),
    rawRequest(port, { token: null, headers: ['Origin : x'] }),
    rawRequest(port, { token: null, headers: ['X: a', ' Origin: x'] }),
    rawRequest(port, { token: null, headers: ['Content-Length: 5', 'Content-Length: 6'] }),
    rawRequest(port, { token: null, headers: ['Content-Length: 5', 'Transfer-Encoding: chunked'] }),
  ]) {
    tasks.push(async () => {
      const got = await send(port, [text]);
      if (!['', '400', '431', '505'].includes(got)) wrong.push(`${JSON.stringify(text.slice(0, 60))}: "${got}"`);
    });
  }
}

/** When the database fails, a request whose token is not known to be valid says nothing in the log. */
async function checkFailingLookup(root, { send, check }, servers) {
  const tokens = {
    resolve() {
      throw new Error('database is locked');
    },
  };
  const failing = await serveMcp(root, tokens, servers);
  for (const token of ['token-1', 'A'.repeat(43)]) {
    check('a lookup that fails', '500', await send(failing.port, [rawRequest(failing.port, { token, body: toolCall() })]));
  }
  check('entries in the log when the first lookup fails', '0', String(failing.logged.length));
}

/**
 * What requests of every kind get, as raw bytes to a real server, and what is
 * logged. Every case that gets something else is in the error, and every wait
 * has a limit.
 */
async function checkEveryRequest(root) {
  const assert = require('node:assert/strict');
  const sockets = new Set();
  const servers = [];
  const wrong = [];
  const send = (port, texts, options) => sendRequests(port, texts, sockets, options);
  const check = (what, expected, got) => {
    if (got !== expected) wrong.push(`${what}: "${got}" and not "${expected}"`);
  };

  try {
    const names = { 'token-1': 's1', 'token-2': 's2' };
    const main = await serveMcp(root, { resolve: (token) => (Object.hasOwn(names, token) ? names[token] : null) }, servers);
    const { port } = main;
    const late = Array.from({ length: 2100 }, () => 'a: b'); // Node's default limit is 1000
    const bench = { port, late, send, check };
    // Many at a time: if some never close, the others still have time to say what they got.
    const tasks = [];
    const runTasks = async () => {
      while (tasks.length) await Promise.all(tasks.splice(0, 60).map((task) => task()));
    };
    let expectedCalls = queueCases(bench, tasks);
    const right = rawRequest(port, { body: toolCall() });
    expectedCalls += queueLaterRequests(bench, right, tasks);
    await runTasks();
    await endlessBodies(bench);
    expectedCalls += await repeatedAuthorization(bench, sockets);
    queueParserRefusals(bench, tasks, wrong);
    await runTasks();
    check('afterwards', '200', await send(port, [right]));
    expectedCalls += 1;
    check('the calls that ran', String(expectedCalls), String(main.calls));
    check('entries in the log', '0', String(main.logged.length));
    await checkFailingLookup(root, bench, servers);
  } finally {
    for (const socket of sockets) socket.destroy();
    for (const server of servers) server.stop().catch(() => {});
  }
  assert.deepEqual(wrong, []);
}

// Everything checkEveryRequest is made of, for the run on Electron.
const PARTS = [rawRequest, chunked, toolCall, serveMcp, sendRequests, answerTo, objectNameCases, lateHeaderCases, orderCases, expectCases, mainCases, everyCase, queueCases, queueLaterRequests, endlessBodies, repeatedAuthorization, queueParserRefusals, checkFailingLookup, checkEveryRequest];

test("every check, on this system's Node", () => checkEveryRequest(path.join(__dirname, '..')));

test('every check, on the Node inside Electron, as in the app', () => {
  const root = path.join(__dirname, '..');
  const result = spawnSync(
    require('electron'),
    [
      '-e',
      `
    ${PARTS.join('\n')}
    checkEveryRequest(${JSON.stringify(root)}).then(() => {
      process.stdout.write('finished on Electron ' + process.versions.electron);
      process.exit(0);
    }, (err) => {
      console.error(err);
      process.exit(1);
    });
  `,
    ],
    {
      cwd: root,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 25_000,
      killSignal: 'SIGKILL',
      maxBuffer: 1 << 24,
    },
  );
  assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
  assert.match(result.stdout, /finished on Electron \d+/);
});
