// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language server manager (lsp/manager.ts), the part that talks: the
// helpers that complete initialize and answer a server's requests, starting
// a process (also a Windows script, or one that cannot start), and the
// messages between the window's client and the server.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tick, makeManager, states, rpc } = require('../testing/lsp-manager-rig');

const { settingsSection, completeInitialize, answerServerRequest } = require(srcPaths.file('lsp/manager'));
const { serverById, DEFAULT_TIMEOUT } = require(srcPaths.file('lsp/servers'));

// --- the helpers ---

test('settingsSection reads a dotted section of the settings, and null where there is none', () => {
  const settings = { python: { analysis: { mode: 'open' } }, flag: 0 };
  assert.equal(settingsSection(null, 'python'), null);
  assert.equal(settingsSection(undefined, 'python'), null);
  assert.equal(settingsSection(settings), settings);
  assert.equal(settingsSection(settings, ''), settings);
  assert.deepEqual(settingsSection(settings, 'python.analysis'), { mode: 'open' });
  assert.equal(settingsSection(settings, 'python.analysis.mode'), 'open');
  assert.equal(settingsSection(settings, 'python.missing'), null);
  assert.equal(settingsSection(settings, 'flag.deeper'), null);
  assert.equal(settingsSection(settings, 'python.analysis.mode.deeper'), null);
});

test('completeInitialize fills in the folder, the process and the capabilities, and drops pull diagnostics', () => {
  const server = { initializationOptions: { preferences: 1 } };
  const done = completeInitialize(undefined, { rootUri: 'file:///code', folder: '/code', server, pid: 77 });
  assert.deepEqual(done, {
    processId: 77,
    rootUri: 'file:///code',
    rootPath: '/code',
    workspaceFolders: [{ uri: 'file:///code', name: 'code' }],
    clientInfo: { name: 'Axiboard' },
    capabilities: { workspace: { configuration: true, workspaceFolders: true }, window: { workDoneProgress: true } },
    initializationOptions: { preferences: 1 },
  });
  assert.equal(completeInitialize({}, { rootUri: 'u', folder: '/f', server: {} }).processId, process.pid);
  const sent = {
    capabilities: { workspace: { symbol: {} }, window: { showMessage: {} }, textDocument: { diagnostic: { dynamic: true }, hover: {} } },
    initializationOptions: { own: true },
  };
  const merged = completeInitialize(sent, { rootUri: 'u', folder: '/f', server, pid: 1 });
  assert.deepEqual(merged.capabilities.textDocument, { hover: {} });
  assert.deepEqual(sent.capabilities.textDocument, { diagnostic: { dynamic: true }, hover: {} }, "the client's own object is not changed");
  assert.deepEqual(merged.capabilities.workspace, { symbol: {}, configuration: true, workspaceFolders: true });
  assert.deepEqual(merged.capabilities.window, { showMessage: {}, workDoneProgress: true });
  assert.deepEqual(merged.initializationOptions, { own: true });
  const plain = completeInitialize({ capabilities: { textDocument: { hover: {} } } }, { rootUri: 'u', folder: '/f', server: {} });
  assert.deepEqual(plain.capabilities.textDocument, { hover: {} });
  assert.equal('initializationOptions' in plain, false);
});

test('answerServerRequest answers what the manager can, and leaves the rest to the window', () => {
  const context = { server: { settings: { json: { validate: true } } }, rootUri: 'file:///code', folder: '/code' };
  const ask = (method, params) => answerServerRequest({ method, params }, context);
  assert.deepEqual(ask('workspace/configuration', { items: [{ section: 'json' }, { section: 'nope' }, {}] }), [{ validate: true }, null, { json: { validate: true } }]);
  assert.deepEqual(ask('workspace/configuration', null), []);
  assert.deepEqual(ask('workspace/configuration', {}), []);
  assert.deepEqual(ask('workspace/workspaceFolders'), [{ uri: 'file:///code', name: 'code' }]);
  for (const method of [
    'client/registerCapability',
    'client/unregisterCapability',
    'window/workDoneProgress/create',
    'window/showMessageRequest',
    'workspace/semanticTokens/refresh',
    'workspace/inlayHint/refresh',
    'workspace/codeLens/refresh',
    'workspace/diagnostic/refresh',
    'workspace/inlineValue/refresh',
    'workspace/foldingRange/refresh',
  ]) {
    assert.equal(ask(method), null, method);
  }
  assert.deepEqual(ask('workspace/applyEdit'), { applied: false, failureReason: 'The editor does not apply edits a server sends on its own' });
  assert.equal(ask('textDocument/hover'), undefined);
  assert.equal(answerServerRequest({}, context), undefined);
});

// --- open and start ---

test("open answers for the switch, and a session that is there is described again with its server's timeout", async () => {
  const off = makeManager({ isOn: () => false });
  assert.deepEqual(await off.manager.open({ ownerId: 1, filePath: '/code/a.go' }), { unavailable: 'switched-off' });
  assert.equal(off.children.length, 0);
  const { manager, clock } = makeManager();
  const first = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.equal(first.timeout, serverById('go').timeout);
  clock.now += 5000;
  const again = await manager.open({ ownerId: 1, filePath: '/code/b.go' });
  assert.deepEqual(again, { ...first, state: again.state });
  assert.equal(manager.sessionFor(first.sessionId).lastUsed, clock.now);
});

test('why there is no server: no language, outside a project, off, not installed', async () => {
  const open = (rig, filePath) => rig.manager.open({ ownerId: 1, filePath });
  assert.deepEqual(await open(makeManager(), '/code/x.unknown'), { unavailable: 'no-server' });
  assert.deepEqual(await open(makeManager(), '/tmp/x.go'), { unavailable: 'outside-project', serverId: 'go', label: 'Go', languageId: 'go' });
  assert.deepEqual(await open(makeManager({ enabled: false }), '/code/x.go'), { unavailable: 'off', projectId: 'p1', serverId: 'go', label: 'Go', languageId: 'go' });
  const missing = await open(makeManager({ located: null }), '/code/x.go');
  assert.deepEqual(missing, { unavailable: 'not-installed', projectId: 'p1', install: serverById('go').install, command: 'gopls', serverId: 'go', label: 'Go', languageId: 'go' });
});

test('a server without a timeout of its own gets the default one', async () => {
  const { manager } = makeManager();
  const info = await manager.open({ ownerId: 1, filePath: '/code/notes.md' });
  assert.equal(serverById('markdown').timeout, undefined);
  assert.equal(info.timeout, DEFAULT_TIMEOUT);
});

test('a process that stops is not the one a new open finds: it gets a session of its own', async () => {
  const { manager, children } = makeManager();
  const first = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  void manager.close(1, first.sessionId);
  const second = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.notEqual(second.sessionId, first.sessionId);
  assert.equal(children.length, 2);
});

test('a Windows script is started through the shell, quoted, and a program is started as it is', async () => {
  const script = makeManager({ platform: 'win32', located: { bin: 'ts', path: 'C:\\npm\\ts-server.cmd', args: ['--stdio', 'a b', 'say "hi"'] } });
  await script.manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.deepEqual(script.spawned[0], ['"C:\\npm\\ts-server.cmd"', ['--stdio', '"a b"', '"say \\"hi\\""'], { cwd: '/code', env: { PATH: '/bin' }, shell: true, windowsHide: true }]);
  const exe = makeManager({ platform: 'win32', located: { bin: 'gopls', path: 'C:\\go\\gopls.exe', args: ['serve'] } });
  await exe.manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.deepEqual(exe.spawned[0], ['C:\\go\\gopls.exe', ['serve'], { cwd: '/code', env: { PATH: '/bin' }, windowsHide: true }]);
  const bat = makeManager({ platform: 'win32', located: { bin: 'x', path: 'C:\\x.BAT', args: [] } });
  await bat.manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.equal(bat.spawned[0][2].shell, true);
});

test('a server that cannot be started leaves the session in error, with the reason', async () => {
  const { manager, sent, children } = makeManager({
    spawn: () => {
      throw new Error('ENOENT');
    },
  });
  const info = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  assert.equal(info.state, 'error');
  assert.equal(info.message, 'Could not start gopls: ENOENT');
  assert.deepEqual(states(sent), [{ state: 'error', message: 'Could not start gopls: ENOENT' }]);
  assert.equal(children.length, 0);
  // Nothing to write to: what the client sends is dropped.
  manager.fromClient(1, info.sessionId, rpc({ id: 1, method: 'initialize', params: {} }));
  assert.equal(sent.length, 1);
});

test("a process that fails to start says so once, and only while it is the session's process", async () => {
  const { manager, children, sent } = makeManager();
  const info = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  children[0].emit('error', new Error('spawn gopls EACCES'));
  assert.deepEqual(states(sent).at(-1), { state: 'error', message: 'Could not start gopls: spawn gopls EACCES' });
  const before = sent.length;
  await manager.restart(1, info.sessionId);
  children[0].emit('error', new Error('late'));
  assert.equal(sent.length, before + 2, 'the restart sent its own states and the old process said nothing');
  assert.notEqual(states(sent).at(-1).message, 'Could not start gopls: late');
});

test("output a server should not have sent is logged and the process is killed, unless it is not the session's any more", async () => {
  const { manager, children, logs } = makeManager();
  const info = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  children[0].stdout.write(Buffer.alloc(9000, 65));
  await tick();
  assert.deepEqual(children[0].killed, ['SIGTERM']);
  assert.match(logs[0], /^\[lsp go] Language server output without a message header/);
  await tick();
  // A process the manager let go (restart) does not get killed for what it prints on its way out.
  const second = makeManager();
  const other = await second.manager.open({ ownerId: 1, filePath: '/code/a.go' });
  const old = second.children[0];
  await second.manager.restart(1, other.sessionId);
  old.killed.length = 0;
  old.stdout.write(Buffer.alloc(9000, 65));
  await tick();
  assert.deepEqual(old.killed, []);
  assert.ok(info.sessionId);
});

test('what a server writes on stderr is logged, at most thirty lines a minute', async () => {
  const { manager, children, logs, clock } = makeManager();
  await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  for (let i = 0; i < 40; i++) children[0].stderr.write(`line ${i}\n`);
  await tick();
  assert.equal(logs.length, 30);
  assert.equal(logs[0], '[lsp go] line 0');
  clock.now += 60_000;
  children[0].stderr.write(`  ${'x'.repeat(600)}  `);
  await tick();
  assert.equal(logs.length, 31);
  assert.equal(logs.at(-1).length, '[lsp go] '.length + 500);
});

// --- the client's messages ---

async function started() {
  const rig = makeManager();
  const info = await rig.manager.open({ ownerId: 1, filePath: '/code/a.go' });
  await tick();
  return { ...rig, sessionId: info.sessionId, child: rig.children[0] };
}

test('what the client sends is dropped when the session, the owner or the text is not right', async () => {
  const { manager, sessionId, child } = await started();
  manager.fromClient(1, 'lsp-404', rpc({ id: 1, method: 'initialize' }));
  manager.fromClient(2, sessionId, rpc({ id: 1, method: 'initialize' }));
  manager.fromClient(1, sessionId, 'not json');
  manager.fromClient(1, sessionId, 'null');
  manager.fromClient(1, sessionId, '5');
  assert.deepEqual(
    child.received.filter((message) => message.method === 'initialize'),
    [],
  );
  // Before initialize nothing but initialize goes through, whatever it is, and one without an id is not initialize.
  manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didOpen', params: { textDocument: { uri: 'file:///code/a.go' } } }));
  manager.fromClient(1, sessionId, rpc({ method: 'initialize', params: {} }));
  assert.deepEqual(
    child.received.filter((message) => message.method),
    [],
  );
  assert.deepEqual(manager.list()[0].openDocs, 0);
});

test('initialize is completed, and then the documents the client opens and closes are counted', async () => {
  const { manager, sessionId, child, timers } = await started();
  manager.fromClient(1, sessionId, rpc({ id: 3, method: 'initialize', params: { capabilities: {} } }));
  const init = child.received.find((message) => message.method === 'initialize');
  assert.equal(init.id, 3);
  assert.equal(init.params.rootUri, 'file:///code');
  assert.equal(init.params.clientInfo.name, 'Axiboard');
  const doc = (uri) => ({ textDocument: { uri } });
  manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didOpen', params: doc('file:///code/a.go') }));
  manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didOpen', params: doc('file:///code/b.go') }));
  assert.equal(manager.list()[0].openDocs, 2);
  const idleBefore = timers.filter((timer) => !timer.cleared).length;
  manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didClose', params: doc('file:///code/a.go') }));
  assert.equal(manager.list()[0].openDocs, 1);
  assert.equal(timers.filter((timer) => !timer.cleared).length, idleBefore, 'a document still open: no idle timer');
  manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didClose', params: doc('file:///code/b.go') }));
  assert.equal(manager.list()[0].openDocs, 0);
  assert.equal(timers.filter((timer) => !timer.cleared).length, idleBefore + 1);
  // A document message without a document is counted as one without a uri.
  manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didOpen' }));
  assert.equal(manager.list()[0].openDocs, 1);
  manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didClose', params: {} }));
  assert.equal(manager.list()[0].openDocs, 0);
  assert.ok(child.received.filter((message) => message.method && message.method.startsWith('textDocument/')).length >= 6);
});

test('a write to a server whose input is closed is dropped, and one that throws is logged', async () => {
  const { manager, sessionId, child, logs } = await started();
  manager.fromClient(1, sessionId, rpc({ id: 1, method: 'initialize', params: {} }));
  const before = child.received.length;
  child.stdin.destroy();
  manager.fromClient(1, sessionId, rpc({ method: 'workspace/didChangeConfiguration', params: {} }));
  await tick();
  assert.equal(child.received.length, before);
  const second = await started();
  second.manager.fromClient(1, second.sessionId, rpc({ id: 1, method: 'initialize', params: {} }));
  second.child.stdin.write = () => {
    throw new Error('EPIPE');
  };
  second.manager.fromClient(1, second.sessionId, rpc({ method: 'workspace/didChangeConfiguration', params: {} }));
  assert.equal(second.logs.at(-1), '[lsp go] write failed: EPIPE');
  assert.deepEqual(logs, []);
});

// --- the server's messages ---

test('a message the server sends that is not JSON is logged and dropped', async () => {
  const { child, logs, sent } = await started();
  const before = sent.length;
  child.stdout.write(Buffer.from('Content-Length: 4\r\n\r\nnope'));
  await tick();
  assert.equal(logs.at(-1), '[lsp go] unreadable message');
  assert.equal(sent.length, before);
});

test('the requests of the server the manager answers go back to the server, and the others to the window', async () => {
  const { manager, sessionId, child, sent } = await started();
  child.reply({ jsonrpc: '2.0', id: 5, method: 'workspace/workspaceFolders' });
  child.reply({ jsonrpc: '2.0', id: 6, method: 'textDocument/documentLink' });
  child.reply({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri: 'u' } });
  await tick();
  assert.deepEqual(
    child.received.find((message) => message.id === 5),
    { jsonrpc: '2.0', id: 5, result: [{ uri: 'file:///code', name: 'code' }] },
  );
  const forwarded = sent.filter(([, channel]) => channel === 'lsp-message').map(([owner, , id, text]) => [owner, id, JSON.parse(text).method]);
  assert.deepEqual(forwarded, [
    [1, sessionId, 'textDocument/documentLink'],
    [1, sessionId, 'textDocument/publishDiagnostics'],
  ]);
  assert.equal(manager.list()[0].state, 'starting');
});

test('the log messages of a server are logged when they are errors, and never go to the window', async () => {
  const { child, logs, sent } = await started();
  child.reply({ jsonrpc: '2.0', method: 'window/logMessage', params: { type: 1, message: 'it broke' } });
  child.reply({ jsonrpc: '2.0', method: 'window/logMessage', params: { type: 4, message: 'just info' } });
  child.reply({ jsonrpc: '2.0', method: 'telemetry/event' });
  child.reply({ jsonrpc: '2.0', method: 'window/logMessage', params: null });
  await tick();
  assert.deepEqual(logs, ['[lsp go] it broke']);
  assert.deepEqual(
    sent.filter(([, channel]) => channel === 'lsp-message'),
    [],
  );
});

test('the answer to initialize makes the session ready, or says why it is not', async () => {
  const ok = await started();
  ok.manager.fromClient(1, ok.sessionId, rpc({ id: 9, method: 'initialize', params: {} }));
  ok.child.reply({ jsonrpc: '2.0', id: 9, result: { capabilities: {} } });
  await tick();
  assert.deepEqual(states(ok.sent).at(-1), { state: 'ready', message: '' });
  assert.equal(ok.sent.filter(([, channel]) => channel === 'lsp-message').length, 1, 'the answer goes to the window too');
  // The same id again is just a message.
  ok.child.reply({ jsonrpc: '2.0', id: 9, result: {} });
  await tick();
  assert.equal(states(ok.sent).filter((s) => s.state === 'ready').length, 1);
  for (const [error, message] of [
    [{ message: 'no workspace' }, 'no workspace'],
    [{}, 'The server refused to start'],
  ]) {
    const bad = await started();
    bad.manager.fromClient(1, bad.sessionId, rpc({ id: 2, method: 'initialize', params: {} }));
    bad.child.reply({ jsonrpc: '2.0', id: 2, error });
    await tick();
    assert.deepEqual(states(bad.sent).at(-1), { state: 'error', message });
  }
});

test('progress shows what the server is busy with, and ready again when it is done', async () => {
  const { manager, sessionId, child, sent } = await started();
  const progress = (token, value) => child.reply({ jsonrpc: '2.0', method: '$/progress', params: { token, value } });
  manager.fromClient(1, sessionId, rpc({ id: 1, method: 'initialize', params: {} }));
  child.reply({ jsonrpc: '2.0', id: 1, result: {} });
  await tick();
  progress('a', { kind: 'begin', title: 'Loading packages' });
  progress('b', { kind: 'begin' });
  await tick();
  assert.deepEqual(states(sent).at(-1), { state: 'indexing', message: 'Loading packages' });
  progress('a', { kind: 'report', message: 'Loading 2/3' });
  progress('c', { kind: 'report', message: 'unknown token' });
  progress('b', { kind: 'report' });
  await tick();
  assert.deepEqual(states(sent).at(-1), { state: 'indexing', message: 'Loading 2/3' });
  progress('a', { kind: 'report' });
  await tick();
  assert.equal(states(sent).at(-1).message, 'Loading 2/3', 'a report without a message keeps the last one');
  progress('a', { kind: 'end' });
  await tick();
  assert.equal(states(sent).at(-1).message, 'Indexing…', 'what is left has no title');
  progress('b', { kind: 'end' });
  progress('zzz', { kind: 'end' });
  await tick();
  assert.deepEqual(states(sent).at(-1), { state: 'ready', message: '' });
  const count = states(sent).length;
  progress('d', undefined);
  progress('e', { kind: 'other' });
  child.reply({ jsonrpc: '2.0', method: '$/progress' });
  await tick();
  assert.equal(states(sent).length, count, 'nothing to show: no new state');
});

test('progress does not change a session that is still starting or in error', async () => {
  const { child, sent } = await started();
  child.reply({ jsonrpc: '2.0', method: '$/progress', params: { token: 't', value: { kind: 'begin', title: 'Early' } } });
  await tick();
  assert.deepEqual(states(sent), [{ state: 'starting', message: '' }]);
  child.emit('error', new Error('broken'));
  child.reply({ jsonrpc: '2.0', method: '$/progress', params: { token: 't', value: { kind: 'end' } } });
  await tick();
  assert.equal(states(sent).at(-1).state, 'error');
});
