// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IDE of Claude sessions in Axiboard (src/main/mcp-bridge.ts) over the IDE
// bridge (ide-bridge-server.ts), run in this process: the diffs a CLI opens
// and their answers, a session's change of id, two servers of one id, and a
// restart of Axiboard, after which a kept session's CLI is still connected and
// its diff is shown again.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { waitUntil } = require('../testing/wait-until');

// The bridge writes its lock files under ~/.claude/ide: keep them out of the real one.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-bridge-test-'));
process.env.HOME = home;
const ideDir = path.join(home, '.claude', 'ide');
const dataDir = path.join(home, 'data');

const { addSink } = require(srcPaths.file('broadcast'));
const { createIdeBridge } = require(srcPaths.file('ide-bridge-server'));
const bridge = require(srcPaths.file('mcp-bridge'));
const { savingFor } = require(srcPaths.file('text-line-ends'));

const log = { info() {}, debug() {}, warn() {}, error() {} };
const events = [];
addSink((channel, args) => {
  if (channel.startsWith('mcp-')) events.push([channel, ...args]);
});

// The bridge process, here: the app starts it when it needs it.
let ideBridge = null;
function spawnBridge() {
  ideBridge = createIdeBridge({ dataDir, ideDir, version: 'test', log, exit() {}, checkEveryMs: 60_000 });
  void ideBridge.start();
}
/** Axiboard starts (again): it connects to the bridge, if one runs. */
function appStarts() {
  bridge.resetForTests();
  return bridge.initIdeBridge({ dataDir, version: 'test', spawnBridge, log, basePort: () => 0 });
}
appStarts();

const clients = new Set();
after(async () => {
  bridge.shutdownAll();
  for (const ws of clients) ws.terminate();
  await ideBridge?.shutdown(false);
  fs.rmSync(home, { recursive: true, force: true });
});

const lockFile = (port) => path.join(ideDir, `${port}.lock`);
const tokenOf = (port) => JSON.parse(fs.readFileSync(lockFile(port), 'utf8')).authToken;
const locks = () => (fs.existsSync(ideDir) ? fs.readdirSync(ideDir).sort() : []);
const locksOf = (...servers) => servers.map(({ port }) => `${port}.lock`).sort();

/** A Claude CLI connected to a session's server, with the token of its lock file. */
async function connect(server) {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}`, 'mcp', { headers: { 'x-claude-code-ide-authorization': tokenOf(server.port) } });
  clients.add(ws);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  const replies = new Map();
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString());
    replies.get(message.id)?.(message);
  });
  let nextId = 1;
  const call = (name, args) => {
    const id = nextId++;
    const reply = new Promise((resolve) => replies.set(id, resolve));
    ws.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }));
    return reply;
  };
  return { server, ws, call, close: () => ws.close() };
}

async function cli(sessionId) {
  return connect(await bridge.startMcpServer(sessionId, [home], log));
}

// A loaded machine can take well over a second for a WebSocket round trip: wait on the
// condition with a generous deadline, not a fixed number of short sleeps.
const until = async (check) => {
  await waitUntil(check, { interval: 5 });
  assert.ok(check(), 'timed out');
};
async function sameLocks(expected) {
  await waitUntil(() => JSON.stringify(locks()) === JSON.stringify(expected), { interval: 5 });
  assert.deepEqual(locks(), expected);
}

// The sha1 of the bytes of 'old text\n', which the panel's save is held to.
const OLD_VERSION = '466ec6c2ec4bc871b7890d1c977c9bd9d1b97d37';
const diffArgs = (file) => ({ old_file_path: file, new_file_path: file, new_file_contents: 'new text\n', tab_name: `✻ [Claude Code] ${path.basename(file)}` });

test('a pending diff can be listed by a phone that connects later', async () => {
  events.length = 0;
  const file = path.join(home, 'app.js');
  fs.writeFileSync(file, 'old text\n');
  const claude = await cli('s-list');
  claude.call('openDiff', diffArgs(file));
  await until(() => events.length === 1);
  const [channel, sessionId, diffId, data] = events[0];
  assert.equal(channel, 'mcp-open-diff');
  assert.equal(sessionId, 's-list');
  assert.deepEqual(data, { oldFilePath: file, oldContent: 'old text\n', oldVersion: OLD_VERSION, newContent: 'new text\n', tabName: '✻ [Claude Code] app.js' });
  const pending = bridge.listPendingDiffs();
  assert.equal(pending.length, 1);
  assert.equal(typeof pending[0].openedAt, 'number');
  assert.deepEqual({ ...pending[0], openedAt: 0 }, { sessionId: 's-list', diffId, ...data, openedAt: 0 });
  bridge.shutdownMcpServer('s-list');
  claude.close();
  assert.deepEqual(bridge.listPendingDiffs(), []);
});

test('the first answer wins, and every client hears it was answered', async () => {
  events.length = 0;
  const file = path.join(home, 'first.js');
  const claude = await cli('s-first');
  const reply = claude.call('openDiff', diffArgs(file));
  await until(() => events.length === 1);
  const [, , diffId] = events[0];
  assert.equal(bridge.resolvePendingDiff('s-first', diffId, 'reject', null), true);
  assert.equal(bridge.resolvePendingDiff('s-first', diffId, 'accept', null), false, 'a later answer is too late');
  assert.equal(bridge.resolvePendingDiff('s-other', diffId, 'accept', null), false);
  assert.deepEqual((await reply).result, { content: [{ type: 'text', text: 'DIFF_REJECTED' }] });
  assert.deepEqual(events.slice(1), [['mcp-diff-resolved', 's-first', diffId, 'reject']]);
  assert.deepEqual(bridge.listPendingDiffs(), []);
  bridge.shutdownMcpServer('s-first');
  claude.close();
});

test('a change a phone accepts with edits keeps the line ends it was proposed with: its editor sends LF alone', async () => {
  events.length = 0;
  const file = path.join(home, 'crlf.js');
  fs.writeFileSync(file, 'a\r\nb\r\n');
  const claude = await cli('s-crlf');
  const reply = claude.call('openDiff', { ...diffArgs(file), new_file_contents: 'a\r\nB\r\n' });
  await until(() => events.length === 1);
  savingFor('phone', () => bridge.resolvePendingDiff('s-crlf', events[0][2], 'accept-edited', 'a\nB\nc\n'));
  assert.deepEqual(
    (await reply).result.content.map((one) => one.text),
    ['FILE_SAVED', 'a\r\nB\r\nc\r\n'],
  );
  bridge.shutdownMcpServer('s-crlf');
  claude.close();
});

test('a file, a closed tab, all tabs closed, and diagnostics', async () => {
  events.length = 0;
  const file = path.join(home, 'tabs.js');
  fs.writeFileSync(file, 'text\n');
  const claude = await cli('s-tabs');
  assert.equal((await claude.call('openFile', { filePath: file })).result.content[0].text, 'ok');
  assert.deepEqual(events.at(-1), ['mcp-open-file', 's-tabs', { filePath: file, content: 'text\n', preview: false, startText: '', endText: '' }]);
  const one = claude.call('openDiff', diffArgs(file));
  await until(() => events.length === 2);
  assert.equal((await claude.call('close_tab', { tab_name: diffArgs(file).tab_name })).result.content[0].text, 'ok');
  assert.equal((await one).result.content[0].text, 'TAB_CLOSED');
  const two = claude.call('openDiff', diffArgs(file));
  await until(() => bridge.listPendingDiffs().length === 1);
  await claude.call('closeAllDiffTabs', {});
  assert.equal((await two).result.content[0].text, 'TAB_CLOSED');
  assert.equal((await claude.call('getDiagnostics', {})).result.content[0].text, '[]');
  bridge.shutdownMcpServer('s-tabs');
  claude.close();
});

test('a pending diff follows its session to a new id', async () => {
  events.length = 0;
  const claude = await cli('s-old');
  claude.call('openDiff', diffArgs(path.join(home, 'rekey.js')));
  await until(() => events.length === 1);
  bridge.rekeyMcpServer('s-old', 's-new');
  const [pending] = bridge.listPendingDiffs();
  assert.equal(pending.sessionId, 's-new');
  assert.equal(bridge.resolvePendingDiff('s-new', pending.diffId, 'accept', null), true);
  assert.deepEqual(events.at(-1), ['mcp-diff-resolved', 's-new', pending.diffId, 'accept']);
  bridge.shutdownMcpServer('s-new');
  claude.close();
});

test('a server whose lock file cannot be written does not stay open', async (t) => {
  await sameLocks([]);
  const { openSync } = fs;
  let port = null;
  t.mock.method(fs, 'openSync', (file, ...rest) => {
    const name = path.basename(String(file));
    if (String(file).startsWith(ideDir) && /^\d+\.lock\./.test(name)) {
      port = Number(name.split('.')[0]);
      throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
    }
    return openSync(file, ...rest);
  });
  await assert.rejects(bridge.startMcpServer('s-failed', [home], log), /no space left/);
  fs.openSync.mock.restore();
  assert.deepEqual(locks(), [], 'no half-written file');
  const socket = net.connect(port, '127.0.0.1');
  t.after(() => socket.destroy());
  const outcome = await Promise.race([
    once(socket, 'connect').then(
      () => 'open',
      (err) => err.code,
    ),
    new Promise((resolve) => {
      setTimeout(resolve, 4000, 'not in time').unref();
    }),
  ]);
  assert.equal(outcome, 'ECONNREFUSED');
});

test('two servers of one session id: each closes by itself, and only once', async () => {
  const start = (id) => bridge.startMcpServer(id, [home], log);

  // The second one started before the first one's session had ended.
  const [first, second] = [await start('s-same'), await start('s-same')];
  await sameLocks(locksOf(first, second));
  bridge.closeMcpServer(first);
  bridge.closeMcpServer(first);
  await sameLocks(locksOf(second));
  bridge.rekeyMcpServer('s-same', 's-moved');
  bridge.shutdownMcpServer('s-same');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(locks(), locksOf(second), "the second one is still the id's");
  bridge.closeMcpServer(second);
  await sameLocks([]);

  // In the other order, and by id: only the one that has it now.
  const [third, fourth] = [await start('s-same'), await start('s-same')];
  bridge.shutdownMcpServer('s-same');
  await sameLocks(locksOf(third));
  for (const none of [null, undefined, fourth]) bridge.closeMcpServer(none);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(locks(), locksOf(third));
  bridge.shutdownMcpServer('s-same');
  await sameLocks([]);
  bridge.shutdownMcpServer('s-same');
});

test('when the app quits, the servers of kept sessions stay in the bridge and the others close', async () => {
  const kept = await bridge.startMcpServer('s-kept', [home], log);
  const gone = await bridge.startMcpServer('s-gone', [home], log);
  await sameLocks(locksOf(kept, gone));
  bridge.shutdownAll({ keep: (id) => id === 's-kept' });
  await sameLocks(locksOf(kept));
  // The next start: the kept session is picked up, nothing else is the bridge's.
  await appStarts();
  assert.deepEqual(bridge.adoptMcpServer('s-kept', kept.key, kept.port), kept);
  await bridge.reconcileMcpServers();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(locks(), locksOf(kept));
  bridge.closeMcpServer(kept);
  await sameLocks([]);
});

test('Axiboard restarts: the kept session stays connected, its diff is shown again and answered', async () => {
  events.length = 0;
  const file = path.join(home, 'kept.js');
  fs.writeFileSync(file, 'before\n');
  const claude = await cli('s-run');
  const reply = claude.call('openDiff', diffArgs(file));
  await until(() => events.length === 1);

  // Axiboard quits: the session goes on in herdr-core, and so does its server.
  bridge.shutdownAll({ keep: () => true });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(claude.ws.readyState, WebSocket.OPEN, 'the CLI is still connected');
  assert.deepEqual(bridge.listPendingDiffs(), []);

  // It starts again and picks the session up, under the key its labels kept.
  events.length = 0;
  await appStarts();
  assert.deepEqual(bridge.adoptMcpServer('s-run', claude.server.key, claude.server.port), claude.server);
  await until(() => events.length === 1);
  const [channel, sessionId, diffId, data] = events[0];
  assert.deepEqual([channel, sessionId, data.newContent], ['mcp-open-diff', 's-run', 'new text\n']);
  assert.equal(bridge.resolvePendingDiff('s-run', diffId, 'reject', null), true);
  assert.deepEqual((await reply).result, { content: [{ type: 'text', text: 'DIFF_REJECTED' }] });
  assert.equal(claude.ws.readyState, WebSocket.OPEN);

  // A session started before the bridge has no key: nothing to pick up.
  assert.equal(bridge.adoptMcpServer('s-older', undefined, 0), null);
  bridge.closeMcpServer(claude.server);
  claude.close();
  await sameLocks([]);
});

test('after a restart, the servers of sessions that ended while Axiboard was away close', async () => {
  const ended = await bridge.startMcpServer('s-ended', [home], log);
  await sameLocks(locksOf(ended));
  bridge.shutdownAll({ keep: () => true });
  await appStarts();
  await bridge.reconcileMcpServers();
  await sameLocks([]);
});

test('a session that herdr-core lost keeps its server in the bridge', async () => {
  const lost = await bridge.startMcpServer('s-lost', [home], log);
  bridge.detachMcpServer(lost);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(locks(), locksOf(lost));
  assert.deepEqual(bridge.listPendingDiffs(), []);
  // Picked up again, it is the session's; then it ends.
  bridge.adoptMcpServer('s-lost', lost.key, lost.port);
  bridge.closeMcpServer(lost);
  await sameLocks([]);
});

test('an older server that closes takes nothing from the server that has its id now', async () => {
  events.length = 0;
  const file = path.join(home, 'twice.js');
  const pending = () => bridge.listPendingDiffs().map((diff) => [diff.sessionId, diff.diffId]);
  const older = await cli('s-twice');
  const newer = await cli('s-twice');
  const reply = newer.call('openDiff', diffArgs(file));
  await until(() => events.length === 1);
  const [, , diffId] = events[0];

  bridge.closeMcpServer(older.server);
  assert.deepEqual(pending(), [['s-twice', diffId]]);
  bridge.rekeyMcpServer('s-twice', 's-twice-next');
  assert.equal(bridge.resolvePendingDiff('s-twice-next', diffId, 'reject', null), true, 'it can still be answered, also under a new id');
  assert.deepEqual((await reply).result, { content: [{ type: 'text', text: 'DIFF_REJECTED' }] });

  // Once closed, a server's id leads nowhere: a change of id brings nothing back.
  bridge.closeMcpServer(newer.server);
  events.length = 0;
  const live = await cli('s-live');
  live.call('openDiff', diffArgs(file));
  await until(() => events.length === 1);
  bridge.rekeyMcpServer('s-twice-next', 's-live');
  assert.deepEqual(pending(), [['s-live', events[0][2]]]);
  bridge.closeMcpServer(live.server);
  for (const client of [older, newer, live]) client.close();
  await sameLocks([]);
});

test('when a newer server of one id closes first, the older one has the id again, also after a change of id', async () => {
  const file = path.join(home, 'again.js');
  const ask = async (claude) => {
    events.length = 0;
    const reply = claude.call('openDiff', diffArgs(file));
    await until(() => events.length === 1);
    return { diffId: events[0][2], sessionId: events[0][1], reply };
  };
  // A launch that finds the session already open closes its own server. There
  // may be several, an older process that has not exited yet, and other sessions.
  const dying = await cli('s-first-one');
  const first = await cli('s-first-one');
  const others = [await cli('s-first-one'), await cli('s-first-one')];
  const stranger = await cli('s-stranger');
  for (const other of others) bridge.closeMcpServer(other.server);
  for (const olderIsOpen of [true, false]) {
    if (!olderIsOpen) bridge.closeMcpServer(dying.server);
    const diff = await ask(first);
    assert.deepEqual(
      bridge.listPendingDiffs().map((pending) => pending.diffId),
      [diff.diffId],
      'the newest of the others has it',
    );
    assert.equal(bridge.resolvePendingDiff('s-first-one', diff.diffId, 'reject', null), true);
    assert.equal((await diff.reply).result.content[0].text, 'DIFF_REJECTED');
  }
  bridge.closeMcpServer(stranger.server);

  // The session's id changes to the one being opened, where another server has started.
  bridge.rekeyMcpServer('s-first-one', 's-second-id');
  const late = await cli('s-second-id');
  bridge.closeMcpServer(late.server);
  const next = await ask(first);
  assert.equal(next.sessionId, 's-second-id');
  assert.equal(bridge.resolvePendingDiff('s-second-id', next.diffId, 'reject', null), true);
  await next.reply;

  // Only an open server with that very id gets it back.
  bridge.rekeyMcpServer('s-second-id', 's-third-id');
  const alone = await cli('s-second-id');
  bridge.closeMcpServer(alone.server);
  bridge.rekeyMcpServer('s-second-id', 's-nobody');
  const last = await ask(first);
  assert.equal(last.sessionId, 's-third-id');
  assert.equal(bridge.resolvePendingDiff('s-third-id', last.diffId, 'reject', null), true);
  bridge.shutdownMcpServer('s-third-id');
  bridge.shutdownMcpServer('s-third-id');
  await sameLocks([]);
  for (const client of [dying, first, ...others, stranger, late, alone]) client.close();
});
