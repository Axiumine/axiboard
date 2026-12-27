// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of lsp-main.test.js.

const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { settingsSection, serverById, answerServerRequest, makeManager, tick, IDLE_MS, MAX_SERVERS, completeInitialize, createLspManager, fakeChild, fakeDb, createProjectServers } = require('./helpers/lsp-main-world');

test('the manager answers configuration, registrations and progress tokens itself', async () => {
  assert.deepEqual(settingsSection({ python: { analysis: { a: 1 } } }, 'python.analysis'), { a: 1 });
  assert.equal(settingsSection({ python: {} }, 'go'), null);
  const s = { server: serverById('python'), rootUri: 'file:///code', folder: '/code' };
  assert.deepEqual(answerServerRequest({ method: 'workspace/configuration', params: { items: [{ section: 'python.analysis' }, { section: 'other' }] } }, s), [serverById('python').settings.python.analysis, null]);
  assert.equal(answerServerRequest({ method: 'client/registerCapability' }, s), null);
  assert.equal(answerServerRequest({ method: 'window/workDoneProgress/create' }, s), null);
  assert.equal(answerServerRequest({ method: 'textDocument/somethingElse' }, s), undefined);

  const { manager, children, sent } = makeManager();
  const { sessionId } = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  manager.fromClient(1, sessionId, JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} }));
  children[0].reply({ jsonrpc: '2.0', id: 0, result: {} });
  children[0].reply({ jsonrpc: '2.0', id: 7, method: 'workspace/configuration', params: { items: [{ section: 'gopls' }] } });
  children[0].reply({ jsonrpc: '2.0', method: '$/progress', params: { token: 't', value: { kind: 'begin', title: 'Loading packages' } } });
  await tick();
  assert.deepEqual(
    children[0].received.find((m) => m.id === 7),
    { jsonrpc: '2.0', id: 7, result: [null] },
  );
  assert.ok(!sent.some(([, ch, , text]) => ch === 'lsp-message' && JSON.parse(text).id === 7), 'not passed on to the window');
  assert.ok(sent.some(([, ch, , st]) => ch === 'lsp-state' && st.state === 'indexing' && st.message === 'Loading packages'));
  children[0].reply({ jsonrpc: '2.0', method: '$/progress', params: { token: 't', value: { kind: 'end' } } });
  await tick();
  assert.equal(sent.filter(([, ch]) => ch === 'lsp-state').pop()[3].state, 'ready');
});

test('a server with no file open stops after a while; opening one keeps it', async () => {
  const { manager, children, timers } = makeManager();
  const { sessionId } = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  manager.fromClient(1, sessionId, JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} }));
  manager.fromClient(1, sessionId, JSON.stringify({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: 'file:///code/a.go' } } }));
  const idle = timers.filter((t) => t.ms === IDLE_MS);
  assert.ok(
    idle.every((t) => t.cleared),
    'a file open: no idle stop',
  );
  manager.fromClient(1, sessionId, JSON.stringify({ jsonrpc: '2.0', method: 'textDocument/didClose', params: { textDocument: { uri: 'file:///code/a.go' } } }));
  const pending = timers.filter((t) => t.ms === IDLE_MS && !t.cleared);
  assert.equal(pending.length, 1);
  pending[0].fn();
  await tick();
  assert.ok(children[0].received.some((m) => m.method === 'shutdown') && children[0].received.some((m) => m.method === 'exit'));
});

test('a server that exits on its own starts again, until it has done so three times in a minute', async () => {
  const { manager, children, sent } = makeManager();
  const { sessionId } = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  children[0].emit('exit', 1, null);
  await tick();
  await tick();
  assert.equal(children.length, 2);
  assert.ok(sent.some(([, ch, , st]) => ch === 'lsp-state' && st.state === 'restarted'));
  children[1].emit('exit', 1, null);
  await tick();
  await tick();
  children[2].emit('exit', 1, null);
  await tick();
  await tick();
  assert.equal(children.length, 3, 'no fourth start');
  assert.equal(sent.filter(([, ch]) => ch === 'lsp-state').pop()[3].state, 'error');
  await manager.restart(1, sessionId);
  assert.equal(children.length, 4, 'Restart starts it again');
});

test('a window that closes stops its servers; MAX_SERVERS run at most', async () => {
  const { manager, children } = makeManager();
  const { sessionId } = await manager.open({ ownerId: 9, filePath: '/code/a.go' });
  const stopped = manager.closeOwner(9);
  await tick();
  children[0].emit('exit', 0, null);
  await stopped;
  assert.equal(manager.sessionFor(sessionId), null);

  const many = makeManager();
  for (let i = 0; i < MAX_SERVERS; i++) {
    const open = await many.manager.open({ ownerId: i + 1, filePath: '/code/a.go' });
    many.manager.fromClient(i + 1, open.sessionId, JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} }));
    many.manager.fromClient(i + 1, open.sessionId, JSON.stringify({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri: 'file:///code/a.go' } } }));
  }
  assert.equal((await many.manager.open({ ownerId: 99, filePath: '/code/a.go' })).unavailable, 'too-many', 'all busy: no room');
  many.manager.fromClient(1, many.manager.list()[0].sessionId, JSON.stringify({ jsonrpc: '2.0', method: 'textDocument/didClose', params: { textDocument: { uri: 'file:///code/a.go' } } }));
  const room = await many.manager.open({ ownerId: 99, filePath: '/code/a.go' });
  assert.ok(room.sessionId, 'the idle one made room');
});

test("completeInitialize keeps what the client sent and adds the server's options", () => {
  const p = completeInitialize({ capabilities: { general: { x: 1 } }, initializationOptions: undefined }, { rootUri: 'file:///w', folder: '/w', server: serverById('html'), pid: 42 });
  assert.equal(p.processId, 42);
  assert.deepEqual(p.capabilities.general, { x: 1 });
  assert.deepEqual(p.initializationOptions, { provideFormatter: true });
});

// ── edits to files not open, Go to Definition through the graph ─────

const { applyTextEdits, editsByFile, writeFileEdits } = require(srcPaths.file('lsp/apply-edits'));
const { rankDefinitions, findDefinitionInGraph } = require(srcPaths.file('lsp/graph-definition'));

test('text edits apply from the end, LSP positions as lines and UTF-16 characters, CRLF kept', () => {
  const text = 'int add(int a);\r\nint x = add(1);\n';
  const out = applyTextEdits(text, [
    { range: { start: { line: 0, character: 4 }, end: { line: 0, character: 7 } }, newText: 'sum' },
    { range: { start: { line: 1, character: 8 }, end: { line: 1, character: 11 } }, newText: 'sum' },
  ]);
  assert.equal(out, 'int sum(int a);\r\nint x = sum(1);\n');
  assert.equal(applyTextEdits('é x', [{ range: { start: { line: 0, character: 2 }, end: { line: 0, character: 3 } }, newText: 'y' }]), 'é y');
});

test("a WorkspaceEdit's changes and documentChanges both become edits by file", () => {
  const edits = editsByFile({
    changes: { 'file:///w/a.c': [{ range: {}, newText: '1' }] },
    documentChanges: [
      { textDocument: { uri: 'file:///w/b%20c.h', version: 1 }, edits: [{ range: {}, newText: '2' }] },
      { kind: 'create', uri: 'file:///w/new' },
    ],
  });
  assert.deepEqual(Object.keys(edits).sort(), ['/w/a.c', '/w/b c.h']);
});

test('edits are written only when every file is in a project', () => {
  const files = new Map([
    ['/p/a.c', 'int add;'],
    ['/p/b.c', 'add();'],
  ]);
  const io = { readFile: (f) => files.get(f), writeFile: (f, t) => files.set(f, t) };
  const edit = { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: '//' };
  assert.match(writeFileEdits({ '/p/a.c': [edit], '/elsewhere/x.c': [edit] }, { folderOf: (f) => (f.startsWith('/p/') ? {} : null), ...io }).error, /Not in a project/);
  assert.equal(files.get('/p/a.c'), 'int add;', 'nothing written');
  assert.deepEqual(writeFileEdits({ '/p/a.c': [edit], '/p/b.c': [edit] }, { folderOf: () => ({}), ...io }), { ok: true, files: 2 });
  assert.equal(files.get('/p/b.c'), '//add();');
});

test("the graph's definitions: the same file first, then the same folder, then functions before variables", () => {
  const items = [
    { name: 'add', label: 'Variable', file: 'lib/other.c', start: 3 },
    { name: 'add', label: 'Function', file: 'src/util.c', start: 10 },
    { name: 'add', label: 'Function', file: 'src/main.c', start: 40 },
    { name: 'add', label: 'File', file: 'add.c', start: 1 },
  ];
  const ranked = rankDefinitions(items, { folder: '/repo', filePath: '/repo/src/main.c' });
  assert.deepEqual(
    ranked.map((r) => `${r.file}:${r.line}`),
    ['/repo/src/main.c:40', '/repo/src/util.c:10', '/repo/lib/other.c:3'],
  );
});

test('Go to Definition through the graph: asks search_graph for the exact name, says when the folder is not indexed', async () => {
  const calls = [];
  const deps = {
    folderOf: () => ({ projectId: 'p', folder: '/repo' }),
    query: async (projectId, folder, tool, args) => {
      calls.push([tool, args]);
      // search_graph's table, as CBM gives it.
      return { cols: ['name', 'label', 'file_path', 'start_line', 'qualified_name'], rows: [['add', 'Function', 'src/util.c', 7, 'src.util.add']] };
    },
  };
  const found = await findDefinitionInGraph(deps, '/repo/src/main.c', 'add');
  assert.deepEqual(calls[0], ['search_graph', { name_pattern: '^add$', limit: 25 }]);
  assert.deepEqual(
    found.locations.map((l) => [l.file, l.line]),
    [['/repo/src/util.c', 7]],
  );
  const notIndexed = await findDefinitionInGraph(
    {
      ...deps,
      query: async () => {
        const e = new Error('not indexed');
        e.code = 'not-indexed';
        throw e;
      },
    },
    '/repo/src/main.c',
    'add',
  );
  assert.equal(notIndexed.error, 'not-indexed');
  assert.equal((await findDefinitionInGraph(deps, '/repo/src/main.c', 'a.b')).error, 'no-symbol');
  assert.equal((await findDefinitionInGraph({ ...deps, folderOf: () => null }, '/tmp/x.c', 'add')).error, 'outside-project');
});

// ── The app's switch ────────────────────────────────────────────────

test('with the language servers switched off nothing starts, whatever the project says', async () => {
  let on = false;
  const children = [];
  const manager = createLspManager({
    projectServers: { folderOf: () => ({ projectId: 'p1', folder: '/code' }), isEnabled: async () => true },
    locate: async () => ({ bin: 'gopls', path: '/bin/gopls', args: [] }),
    send() {},
    log: { info() {} },
    dataDir: '/data',
    spawn: () => {
      const c = fakeChild();
      children.push(c);
      return c;
    },
    env: async () => ({}),
    isOn: () => on,
    setTimer: () => ({}),
    clearTimer: () => {},
  });
  assert.deepEqual(await manager.open({ ownerId: 1, filePath: '/code/a.go' }), { unavailable: 'switched-off' });
  assert.equal(children.length, 0);
  on = true;
  assert.ok((await manager.open({ ownerId: 1, filePath: '/code/a.go' })).sessionId);
});

test('a folder attached while switched off is looked at the first time a server is needed', async () => {
  const db = fakeDb();
  const looked = [];
  const ps = createProjectServers({
    db,
    detect: async (folder) => {
      looked.push(folder);
      return folder === '/late' ? { go: { files: 1, extensions: { '.go': 1 } } } : {};
    },
  });
  await ps.ensureDetected('p1');
  db.rows.folders.push({ projectId: 'p1', path: '/late' });
  assert.equal(await ps.isEnabled('p1', 'go'), true);
  assert.ok(looked.includes('/late'));
  // The Settings tab with the switch off lists the choices without looking at the folders.
  db.rows.folders.push({ projectId: 'p1', path: '/later' });
  await ps.summary('p1', { detect: false });
  assert.ok(!looked.includes('/later'));
});
