// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a Claude CLI asks the IDE to open or to show a diff of (src/main/mcp-bridge.ts, src/main/ide-file.ts): only
// a regular file that is not huge is read (more than the 2 MB of the viewers: a CLI asks for the diff of any file it
// edited), and not on the main thread; a FIFO, a folder or a huge file is refused to the CLI, with the reason, and a file
// that is not there is still a new one.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { waitUntil } = require('../testing/wait-until');

// The bridge writes its lock files under ~/.claude/ide: keep them out of the real one.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-bridge-files-'));
process.env.HOME = home;
const ideDir = path.join(home, '.claude', 'ide');
const dataDir = path.join(home, 'data');

const { addSink } = require(srcPaths.file('broadcast'));
const { createIdeBridge } = require(srcPaths.file('ide-bridge-server'));
const MB = 1024 * 1024;
const bridge = require(srcPaths.file('mcp-bridge'));

const log = { info() {}, debug() {}, warn() {}, error() {} };
const events = [];
addSink((channel, args) => {
  if (channel.startsWith('mcp-')) events.push([channel, ...args]);
});

let ideBridge = null;
function spawnBridge() {
  ideBridge = createIdeBridge({ dataDir, ideDir, version: 'test', log, exit() {}, checkEveryMs: 60_000 });
  void ideBridge.start();
}
const clients = new Set();
after(async () => {
  bridge.shutdownAll();
  for (const ws of clients) ws.terminate();
  await ideBridge?.shutdown(false);
  bridge.resetForTests();
  fs.rmSync(home, { recursive: true, force: true });
});

const tokenOf = (port) => JSON.parse(fs.readFileSync(path.join(ideDir, `${port}.lock`), 'utf8')).authToken;

/** A Claude CLI connected to a session's server. */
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
  return { call };
}

const until = async (check) => {
  await waitUntil(check, { interval: 5 });
  assert.ok(check(), 'timed out');
};

const diffArgs = (file) => ({ old_file_path: file, new_file_path: file, new_file_contents: 'new\n', tab_name: 'tab' });

void bridge.initIdeBridge({ dataDir, version: 'test', spawnBridge, log, basePort: () => 0 });

/** A FIFO that nobody writes to: reading it on the main thread would wait for ever. */
function makeFifo(name) {
  const fifo = path.join(home, name);
  execFileSync('/usr/bin/mkfifo', [fifo]);
  return fifo;
}

test('a file that is not a regular file, or is too big, is refused to the CLI, for a file and for a diff, and nothing is shown', async (t) => {
  const claude = await connect(await bridge.startMcpServer('s-files', [home], log));
  events.length = 0;
  // A file of hundreds of MB, as a hole in the disk: its size is what counts.
  const big = path.join(home, 'big.log');
  fs.writeFileSync(big, '');
  fs.truncateSync(big, 32 * MB + 1);
  const refusals = [[big, `${big} is too large to show: over 32 MB`]];
  // Windows cannot open a folder, and has no FIFO: they fail there as a file that cannot be opened.
  if (process.platform !== 'win32') refusals.push([home, `${home} is not a regular file`], [makeFifo('pipe'), `${path.join(home, 'pipe')} is not a regular file`]);
  for (const [file, message] of refusals) {
    const opened = await claude.call('openFile', { filePath: file });
    assert.deepEqual(opened.error, { code: -32602, message }, `openFile ${file}`);
    const diff = await claude.call('openDiff', diffArgs(file));
    assert.deepEqual(diff.error, { code: -32602, message }, `openDiff ${file}`);
  }
  assert.deepEqual(events, [], 'nothing was shown');
  assert.deepEqual(bridge.listPendingDiffs(), []);
  t.after(() => bridge.shutdownMcpServer('s-files'));
});

test('a file above the 2 MB of the viewers, up to the limit of the bridge, is read for a file and for a diff, and a file that is not there is a new one', async (t) => {
  const claude = await connect(await bridge.startMcpServer('s-fine', [home], log));
  events.length = 0;
  const logFile = path.join(home, 'build.log');
  fs.writeFileSync(logFile, 'a'.repeat(3 * MB));
  assert.equal((await claude.call('openFile', { filePath: logFile })).result.content[0].text, 'ok');
  assert.equal(events.at(-1)[2].content.length, 3 * MB);
  const edge = path.join(home, 'edge.txt');
  fs.writeFileSync(edge, '');
  fs.truncateSync(edge, 32 * MB);
  assert.equal((await claude.call('openFile', { filePath: edge })).result.content[0].text, 'ok');
  assert.equal(events.at(-1)[2].content.length, 32 * MB);
  events.length = 0;
  claude.call('openDiff', diffArgs(logFile));
  await until(() => events.some(([channel]) => channel === 'mcp-open-diff'));
  assert.equal(events.at(-1)[3].oldContent.length, 3 * MB);
  const fresh = path.join(home, 'new-file.txt');
  claude.call('openDiff', diffArgs(fresh));
  await until(() => events.filter(([channel]) => channel === 'mcp-open-diff').length === 2);
  assert.equal(events.at(-1)[3].oldContent, '', 'a file that is not there is a new one');
  assert.equal(events.at(-1)[3].oldVersion, 'da39a3ee5e6b4b0d3255bfef95601890afd80709', 'with the version of no bytes: one made meanwhile is not saved over unasked');
  events.length = 0;
  t.after(() => bridge.shutdownMcpServer('s-fine'));
});
