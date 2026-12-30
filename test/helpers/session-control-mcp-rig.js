// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The HTTP server of the tools and the raw requests that test/session-control-mcp*.test.js send it.
const srcPaths = require('../../testing/paths');
const { after, test: plainTest } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');

const { isInside } = require(srcPaths.file('projects'));
const { createSessionControl } = require(srcPaths.file('session-control'));
const { createControlTokens } = require(srcPaths.file('session-control-tokens'));
const { TOOLS } = require(srcPaths.file('session-control-tools'));
const { sessionStates } = require(srcPaths.file('session-states'));
const { createMcpHttpServer } = require(srcPaths.file('session-control-mcp'));

// Every wait has a limit, so a test whose server hangs fails by itself. The
// servers and connections it opened are closed when it ends, however it ends,
// and not by the code under test, which may be what hangs. A test that ran out
// of time may go on after that: once they are all over, nothing can open a
// server.
const LIMIT = 4000;
const opened = new Set();
const { createServer: createHttpServer } = http;

http.createServer = (...args) => {
  const server = createHttpServer(...args);
  opened.add(server);
  return server;
};

function closeEverything() {
  for (const one of opened) {
    if (one instanceof net.Socket) {
      one.destroy();
    } else {
      one.close();
      one.closeAllConnections?.(); // a net server has none
    }
  }
  opened.clear();
}

after(() => {
  closeEverything();
  http.createServer = () => {
    throw new Error('The tests are over.');
  };
});

const test = (name, fn) =>
  plainTest(name, { timeout: 30_000 }, (t) => {
    t.after(closeEverything);
    return fn(t);
  });

/** A promise that rejects when it takes too long. */
function within(promise, what) {
  let timer = null;
  const late = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`not in time: ${what}`)), LIMIT);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** The server under test, whose start and stop have a limit too. */
function newServer(deps = {}) {
  const server = createMcpHttpServer({ control: fakeControl(), tokens: fakeTokens, log: createLog(), appVersion: '1.2.3', ...deps });
  return {
    ...server,
    start: (port) => within(server.start(port), 'the server starts'),
    stop: () => within(server.stop(), 'the server stops'),
  };
}
const NOT_OPEN = 'This session is not open in Axiboard. Open it there to use these tools.';
const TOOLS_OFF = "Axiboard's tools are turned off for this folder.";

const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
const toolCall = (id, name, args) => request(id, 'tools/call', { name, ...(args === undefined ? {} : { arguments: args }) });
const cancelOf = (requestId) => ({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId, reason: 'No longer needed' } });
const toolResult = (id, text, isError = false) => ({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError } });

/** A core that only records its calls. */
function fakeControl(overrides = {}) {
  const control = {
    calls: [],
    checked: [],
    tools: () => TOOLS,
    checkCaller(id) {
      control.checked.push(id);
      return { ok: true, callerId: id };
    },
    async call(...args) {
      control.calls.push(args);
      return { ok: true, value: ['done'] };
    },
    ...overrides,
  };
  return control;
}

/** Everything that is logged, at any level. */
function createLog() {
  const entries = [];
  const add = (...args) => {
    entries.push(args);
  };
  return { entries, error: add, warn: add, info: add, debug: add };
}

/** Wait for something that must happen, without a pause of a fixed length. */
async function until(condition, what) {
  const deadline = Date.now() + LIMIT;
  for (let found = condition(); ; found = condition()) {
    if (found) return found;
    assert.ok(Date.now() < deadline, `it did not happen: ${what}`);
    await delay(1);
  }
}

// --- The server, over HTTP ---

const SESSIONS = new Map([
  ['token-1', 's1'],
  ['token-2', 's2'],
]);
const fakeTokens = { resolve: (token) => SESSIONS.get(token) ?? null };

/** A server on a free port. */
async function serve({ control = fakeControl(), tokens = fakeTokens, log = createLog() } = {}) {
  const server = newServer({ control, tokens, log });
  const port = await server.start(0);
  return { server, port, control, log };
}

/**
 * A connection whose bytes are written as they are. `answer()` is the next
 * whole answer: { status, headers, body, text }, where `text` is all of it.
 */
function connect(port) {
  const socket = net.connect(port, '127.0.0.1');
  opened.add(socket);
  socket.on('error', () => {}); // the server may reset it
  let isClosed = false;
  socket.on('close', () => {
    isClosed = true;
  });
  let received = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    received = Buffer.concat([received, chunk]);
  });

  function takeAnswer() {
    const headEnd = received.indexOf('\r\n\r\n');
    if (headEnd < 0) return null;
    const [statusLine, ...lines] = received.subarray(0, headEnd).toString('latin1').split('\r\n');
    const headers = Object.fromEntries(
      lines.map((line) => {
        const colon = line.indexOf(':');
        return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
      }),
    );
    const end = headEnd + 4 + Number(headers['content-length'] ?? 0);
    if (received.length < end) return null;
    const body = received.subarray(headEnd + 4, end).toString('utf8');
    const text = received.subarray(0, end).toString('latin1');
    received = received.subarray(end);
    return { status: Number(statusLine.split(' ')[1]), headers, body, text };
  }

  return {
    socket,
    write: (data) => {
      socket.write(data);
    },
    answer: () => until(takeAnswer, 'an answer'),
    hasAnswer: () => received.length > 0,
    closed: () => until(() => isClosed, 'the connection closes'),
    isClosed: () => isClosed,
  };
}

/** The text of a request that the server accepts, with the parts a test changes. `null` leaves one out. */
function rawRequest(port, { method = 'POST', target = '/mcp', version = '1.1', host = `127.0.0.1:${port}`, token = 'token-1', headers = [], body = '' } = {}) {
  const sized = headers.some((header) => /^(content-length|transfer-encoding):/i.test(header));
  return [
    `${method} ${target} HTTP/${version}`,
    ...[host]
      .flat()
      .filter((value) => value !== null)
      .map((value) => `Host: ${value}`),
    ...(token === null ? [] : [`Authorization: Bearer ${token}`]),
    ...(sized ? [] : [`Content-Length: ${Buffer.byteLength(body)}`]),
    ...headers,
    '',
    body,
  ].join('\r\n');
}

const rawMessage = (port, message, changes = {}) => rawRequest(port, { body: JSON.stringify(message), ...changes });

/** Send one request over a connection of its own; its answer. */
async function exchange(port, text) {
  const connection = connect(port);
  connection.write(text);
  const answer = await connection.answer();
  connection.socket.destroy();
  return answer;
}

/** Send a message the way a client does; its status and JSON. */
async function post(port, message, { token = 'token-1', headers = {} } = {}) {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: typeof message === 'string' ? message : JSON.stringify(message),
    signal: AbortSignal.timeout(LIMIT),
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: text ? JSON.parse(text) : null };
}

const PING = JSON.stringify(request(1, 'ping'));
const PONG = JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} });

/** A refusal says nothing but its status. */
function assertRefused(answer, status, what) {
  assert.equal(answer.status, status, what);
  assert.equal(answer.body, '', what);
  assert.equal(answer.headers['content-length'], '0', what);
  assert.equal(answer.headers['www-authenticate'], undefined, what);
  assert.equal(answer.headers['content-type'], undefined, what);
  assert.equal(answer.headers.allow, status === 405 ? 'POST' : undefined, what);
  for (const name of Object.keys(answer.headers)) {
    assert.doesNotMatch(name, /^access-control/, what);
    assert.doesNotMatch(name, /auth/, what);
  }
}

/** A body in chunks of one size, the last one shorter. Without its end, the client has not finished. */
function chunked(text, { size = 65_536, ended = true } = {}) {
  let out = '';
  for (let at = 0; at < text.length; at += size) {
    const piece = text.slice(at, at + size);
    out += `${piece.length.toString(16)}\r\n${piece}\r\n`;
  }
  return out + (ended ? '0\r\n\r\n' : '');
}

const CHUNKED = ['Transfer-Encoding: chunked'];

// --- Who calls ---

const FOLDER = '/Users/demo/app';

/**
 * The real core and the real tokens, with a server: rows as db.js has them,
 * and live sessions as main.js keeps them. `signals` has the signal of each
 * call, in order; `timers` has the waits that are not over.
 */
async function startApp() {
  const rows = new Map();
  const active = new Map();
  const row = (id) => {
    if (!rows.has(id)) rows.set(id, { sessionId: id, launchedBy: null, squadId: null, squadName: null, controlTokenHash: null });
    return rows.get(id);
  };
  const find = (matches) => [...rows.values()].filter(matches);
  const db = {
    getMeta: (id) => rows.get(id) ?? null,
    getCachedSessionInfo: () => null,
    setSessionLaunch: (id, launch) => {
      Object.assign(row(id), launch);
    },
    countLaunchedBy: (id) => find((r) => r.launchedBy === id).length,
    squadMembers: (squadId) => find((r) => r.squadId === squadId),
    setControlTokenHash: (id, hash) => {
      row(id).controlTokenHash = hash;
    },
    // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a test's fake database looked up by the SHA-256 of a token, which nobody can time
    sessionIdForTokenHash: (hash) => find((r) => r.controlTokenHash === hash)[0]?.sessionId ?? null,
  };
  const log = createLog();
  const timers = new Set();
  const launches = [];
  const signals = [];
  const foldersOff = new Set();
  const app = { row, log, timers, launches, signals, foldersOff, launch: async () => ({ error: 'Not here.' }), readTail: async () => ({ messages: [] }) };
  const core = createSessionControl({
    launcher: {
      launch: (spec) => {
        launches.push(spec);
        return app.launch(spec);
      },
    },
    db,
    projects: {
      listProjects: () => [],
      listProjectFolders: () => [],
      listTracks: () => [],
      listProjectSessions: () => [],
      hasSessions: () => false,
      isInside,
    },
    liveStates: () => sessionStates(active),
    liveState: (id) => sessionStates(active).find((session) => session.sessionId === id) || null,
    readTail: (...args) => app.readTail(...args),
    stopSession: async () => ({ ok: false }),
    settingsFor: (folder) => ({
      agentSessions: !foldersOff.has(folder),
      agentSessionsMaxChildren: 6,
      agentSessionsMaxDepth: 2,
      agentSessionsMaxRunning: 10,
    }),
    isCliEnabled: () => true,
    newId: () => 'new-squad',
    log,
    setTimer: (fn) => {
      const timer = { fn };
      timers.add(timer);
      return timer;
    },
    clearTimer: (timer) => {
      timers.delete(timer);
    },
  });
  const control = {
    ...core,
    call: (...args) => {
      signals.push(args[3].signal);
      return core.call(...args);
    },
  };
  const tokens = createControlTokens({ db });

  Object.assign(app, {
    tokens,
    /** A running session, and its new token. */
    open(id, state = {}) {
      active.set(id, { runtime: 'claude', projectPath: FOLDER, exited: false, isPlainTerminal: false, ...state });
      return tokens.issue(id);
    },
    close: (id) => {
      active.delete(id);
    },
    exit(id) {
      active.get(id).exited = true;
      core.onLiveEvent('process-exited', [id, 0, null, false]);
    },
    /** A running session gets another id, and its row with it, before the event. */
    move(from, to) {
      const session = active.get(from);
      active.delete(from);
      active.set(to, Object.assign(session, { realSessionId: to }));
      const { launchedBy, squadId, squadName, controlTokenHash } = row(from);
      Object.assign(row(to), { launchedBy, squadId, squadName, controlTokenHash });
      Object.assign(row(from), { launchedBy: null, squadId: null, squadName: null, controlTokenHash: null });
      core.onLiveEvent('session-forked', [from, to]);
    },
    squad: (...ids) => {
      for (const id of ids) Object.assign(row(id), { squadId: 'squad', squadName: id });
    },
    ...(await serve({ control, tokens, log })),
    /** The result of a tool, as { text, isError }. */
    async use(token, tool, args, options = {}) {
      const { status, json } = await post(app.port, toolCall(1, tool, args), { token, ...options });
      assert.equal(status, 200);
      return { text: json.result.content[0].text, isError: json.result.isError };
    },
    /** The session that the server takes a token for: alone in its squad, it sees only itself. */
    async callerOf(token, args, options) {
      const { text, isError } = await app.use(token, 'list_sessions', args, options);
      assert.equal(isError, false, text);
      const [self, ...others] = JSON.parse(text);
      assert.deepEqual(others, []);
      return self.sessionId;
    },
  });
  return app;
}

// --- Time ---

/** Every server made in this test, with these options on top of its own. */
function captureServers(t, options = {}, prepare = () => {}) {
  const { createServer } = http;
  const servers = [];
  t.mock.method(http, 'createServer', (given, handler) => {
    const server = createServer({ ...given, ...options }, handler);
    servers.push(server);
    prepare(server);
    return server;
  });
  return servers;
}

module.exports = {
  LIMIT,
  opened,
  test,
  within,
  newServer,
  NOT_OPEN,
  TOOLS_OFF,
  request,
  toolCall,
  cancelOf,
  toolResult,
  fakeControl,
  createLog,
  until,
  fakeTokens,
  serve,
  connect,
  rawRequest,
  rawMessage,
  exchange,
  post,
  PING,
  PONG,
  assertRefused,
  chunked,
  CHUNKED,
  FOLDER,
  startApp,
  captureServers,
};
