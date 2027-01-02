// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language servers' side in the main process: lsp/framing, servers,
// locate, detect, project-servers and manager.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { encodeMessage, MessageReader, SERVERS, serverById, serverForFile, commandArgs, installLine, createProjectServers, fakeDb, makeManager, tick } = require('./helpers/lsp-main-world');
const { parseLoginPath, readLoginPath, searchDirs, findExecutable, locateServer } = require(srcPaths.file('lsp/locate'));
const { countLanguages, detectLanguages, mergeFound } = require(srcPaths.file('lsp/detect'));

const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// ── framing ─────────────────────────────────────────────────────────

test('a message is framed with its length in bytes, UTF-8 included', () => {
  const bytes = encodeMessage({ text: 'è' });
  assert.equal(bytes.toString('utf8'), 'Content-Length: 13\r\n\r\n{"text":"è"}');
});

test('the reader gives whole messages from chunks cut anywhere, and ignores other headers', () => {
  const a = encodeMessage({ id: 1 });
  const b = Buffer.concat([Buffer.from('Content-Type: application/vscode-jsonrpc; charset=utf-8\r\n'), encodeMessage({ id: 2, s: 'ünï' })]);
  const all = Buffer.concat([a, b]);
  const reader = new MessageReader();
  const out = [];
  for (let i = 0; i < all.length; i += 5) out.push(...reader.push(all.subarray(i, i + 5)));
  assert.deepEqual(
    out.map((m) => JSON.parse(m)),
    [{ id: 1 }, { id: 2, s: 'ünï' }],
  );
});

test('a header without Content-Length is refused', () => {
  assert.throws(() => new MessageReader().push(Buffer.from('X-Foo: 1\r\n\r\n{}')), /Content-Length/);
});

// ── the table ───────────────────────────────────────────────────────

test('the table: unique ids, a command and an install hint each, every extension served once', () => {
  const ids = new Set();
  const seen = new Map();
  for (const server of SERVERS) {
    assert.ok(!ids.has(server.id), server.id);
    ids.add(server.id);
    assert.ok(server.commands.length > 0 && server.install && server.label, server.id);
    for (const lang of server.languages) {
      for (const ext of lang.extensions || []) {
        assert.ok(!seen.has(ext), `${ext} in ${server.id} and ${seen.get(ext)}`);
        seen.set(ext, server.id);
      }
    }
  }
  assert.ok(SERVERS.length >= 28, `${SERVERS.length} servers`);
  for (const id of ['typescript', 'python', 'go', 'rust', 'clangd', 'java', 'kotlin', 'csharp', 'php', 'ruby', 'swift', 'dart']) assert.ok(serverById(id), id);
});

test('how to install a server is the line of the system it runs on, or the program page', () => {
  const marksman = serverById('markdown').install;
  assert.equal(installLine(marksman, 'darwin'), 'brew install marksman');
  assert.equal(installLine(marksman, 'linux'), 'https://github.com/artempyanykh/marksman');
  assert.equal(installLine(serverById('clangd').install, 'win32'), 'winget install LLVM.LLVM');
  assert.equal(installLine(marksman), installLine(marksman, process.platform));
  for (const server of SERVERS) {
    for (const platform of ['linux', 'win32', 'freebsd']) {
      const line = installLine(server.install, platform);
      // Homebrew and Xcode are of a Mac.
      assert.ok(line && !/brew|Xcode/.test(line), `${server.id} on ${platform}: ${line}`);
    }
    assert.ok(installLine(server.install, 'darwin'), server.id);
  }
});

test('a file finds its server and languageId by extension or by name', () => {
  assert.deepEqual([serverForFile('/a/b.tsx').server.id, serverForFile('/a/b.tsx').languageId], ['typescript', 'typescriptreact']);
  assert.equal(serverForFile('/a/go.mod').languageId, 'gomod');
  assert.equal(serverForFile('/a/Dockerfile.prod').server.id, 'dockerfile');
  assert.equal(serverForFile('/a/Gemfile').server.id, 'ruby');
  assert.equal(serverForFile('/a/README'), null);
});

test('jdtls gets a data folder of its own for each project', () => {
  const jdtls = serverById('java').commands[0];
  const a = commandArgs(jdtls, { root: '/p/one', dataDir: '/data' });
  const b = commandArgs(jdtls, { root: '/p/two', dataDir: '/data' });
  assert.equal(a[0], '-data');
  assert.ok(a[1].startsWith(path.join('/data', 'jdtls')));
  assert.notEqual(a[1], b[1]);
});

// ── locate ──────────────────────────────────────────────────────────

test("the login shell's PATH is read between its markers, whatever the shell prints around it", async () => {
  const { MARK } = require(srcPaths.file('lsp/locate'));
  assert.equal(parseLoginPath(`welcome!\n${MARK}/a:/b${MARK}\n`), '/a:/b');
  assert.equal(parseLoginPath('nothing'), null);
  const login = await readLoginPath({ shell: '/bin/zsh', platform: 'darwin', run: (file, args, opts, cb) => cb(null, `motd ${MARK}/opt/x/bin:/usr/bin${MARK}`) });
  assert.equal(login, '/opt/x/bin:/usr/bin');
  assert.equal(await readLoginPath({ platform: 'win32' }), null);
});

test("the folders are the login PATH, the app's PATH and the installers' folders, each once", () => {
  const dirs = searchDirs({ login: '/login/bin:/usr/bin', envPath: '/usr/bin:/app/bin', home: '/home/u', platform: 'darwin' });
  assert.deepEqual(dirs.slice(0, 3), ['/login/bin', '/usr/bin', '/app/bin']);
  assert.ok(dirs.includes('/home/u/.cargo/bin') && dirs.includes('/home/u/go/bin') && dirs.includes('/opt/homebrew/bin'));
  assert.equal(dirs.filter((d) => d === '/usr/bin').length, 1);
});

test('on Windows an npm server is its .cmd', () => {
  const found = findExecutable('intelephense', ['C:\\npm'], { platform: 'win32', exists: (f) => f === path.join('C:\\npm', 'intelephense.cmd') });
  assert.equal(found, path.join('C:\\npm', 'intelephense.cmd'));
});

test('the first installed command wins; one that must answer --version is skipped when it does not', async () => {
  const kotlin = serverById('kotlin');
  const got = await locateServer(kotlin, {}, { dirs: ['/bin'], exists: (f) => f === '/bin/kotlin-language-server' });
  assert.deepEqual(got, { bin: 'kotlin-language-server', path: '/bin/kotlin-language-server', args: [] });
  const rust = serverById('rust');
  const shim = await locateServer(rust, {}, { dirs: ['/cargo'], exists: () => true, run: (f, a, o, cb) => cb(new Error('no component')) });
  assert.equal(shim, null);
  const real = await locateServer(rust, {}, { dirs: ['/cargo'], exists: () => true, run: (f, a, o, cb) => cb(null, 'rust-analyzer 1.0') });
  assert.equal(real.path, '/cargo/rust-analyzer');
});

// ── detect ──────────────────────────────────────────────────────────

test('languages are counted from the files, without dependency folders', () => {
  const found = countLanguages(['src/a.ts', 'src/b.tsx', 'node_modules/x/index.js', 'lib/c.py', 'Dockerfile', 'README']);
  assert.deepEqual(found.typescript, { files: 2, extensions: { '.ts': 1, '.tsx': 1 } });
  assert.deepEqual(found.python, { files: 1, extensions: { '.py': 1 } });
  assert.deepEqual(found.dockerfile, { files: 1, extensions: { Dockerfile: 1 } });
  assert.equal(found.javascript, undefined);
});

test('a folder without git is walked, skipping the folders that do not matter', async () => {
  const dir = tmp('ax-lsp-detect-');
  try {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.mkdirSync(path.join(dir, 'target'));
    fs.writeFileSync(path.join(dir, 'src', 'main.rs'), '');
    fs.writeFileSync(path.join(dir, 'target', 'gen.rs'), '');
    fs.writeFileSync(path.join(dir, 'Cargo.toml'), '');
    const found = await detectLanguages(dir, { run: (cmd, args, opts, cb) => cb(new Error('not a repository')) });
    assert.deepEqual(found.rust, { files: 1, extensions: { '.rs': 1 } });
    assert.deepEqual(found.toml, { files: 1, extensions: { '.toml': 1 } });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('two detections add up', () => {
  assert.deepEqual(mergeFound({ go: { files: 1, extensions: { '.go': 1 } } }, { go: { files: 2, extensions: { '.go': 2 } } }), { go: { files: 3, extensions: { '.go': 3 } } });
});

test('a file belongs to the deepest project folder it is in; a file elsewhere to none', () => {
  const ps = createProjectServers({ db: fakeDb(), detect: async () => ({}) });
  assert.deepEqual(ps.folderOf('/code/app/sub/x.ts'), { projectId: 'p1', folder: '/code/app/sub' });
  assert.deepEqual(ps.folderOf('/code/app/y.ts'), { projectId: 'p1', folder: '/code/app' });
  assert.deepEqual(ps.folderOf('/work/p2/notes.md'), { projectId: 'p2', folder: '/work/p2' });
  assert.equal(ps.folderOf('/code/application/z.ts'), null, 'a sibling with a common prefix is not inside');
  assert.equal(ps.folderOf('/tmp/z.ts'), null);
});

test('detection turns on the servers found, once per folder, and never turns back on one turned off', async () => {
  const db = fakeDb();
  const looked = [];
  const detect = async (folder) => {
    looked.push(folder);
    return folder === '/code/app' ? { typescript: { files: 3, extensions: { '.ts': 3 } } } : {};
  };
  const ps = createProjectServers({ db, detect });
  assert.equal(await ps.isEnabled('p1', 'typescript'), true);
  assert.equal(await ps.isEnabled('p1', 'python'), false);
  assert.deepEqual(looked.sort(), ['/code/app', '/code/app/sub', '/work/p1']);
  ps.setEnabled('p1', 'typescript', false);
  await ps.ensureDetected('p1', ['/code/app', '/new/folder']);
  assert.deepEqual(looked.filter((f) => f === '/code/app').length, 1, 'a folder is looked at once');
  assert.equal(await ps.isEnabled('p1', 'typescript'), false, "the user's choice stays");
  await ps.redetect('p1');
  assert.equal(await ps.isEnabled('p1', 'typescript'), false, 'also after Detect again');
  assert.deepEqual(ps.setEnabled('p1', 'nope', true), { error: 'Unknown language server: nope' });
});

test('the summary lists every server, the ones found first, with whether each is installed', async () => {
  const db = fakeDb();
  const ps = createProjectServers({
    db,
    detect: async (folder) => (folder === '/code/app' ? { python: { files: 2, extensions: { '.py': 2 } }, go: { files: 9, extensions: { '.go': 9 } } } : {}),
    locate: async (server) => (server.id === 'go' ? { bin: 'gopls', path: '/go/bin/gopls' } : null),
  });
  const rows = await ps.summary('p1');
  assert.equal(rows.length, SERVERS.length);
  assert.deepEqual(
    rows.slice(0, 2).map((r) => [r.id, r.enabled, r.installed]),
    [
      ['go', true, true],
      ['python', true, false],
    ],
  );
  assert.equal(rows[0].path, '/go/bin/gopls');
  assert.equal(rows[1].install, serverById('python').install);
  assert.ok(
    rows.every((row) => typeof row.install === 'string' && row.install),
    'each row has a line, or a page',
  );
});

test('why there is no server: no language, outside a project, off, not installed', async () => {
  assert.equal((await makeManager().manager.open({ ownerId: 1, filePath: '/code/x.unknown' })).unavailable, 'no-server');
  assert.equal((await makeManager().manager.open({ ownerId: 1, filePath: '/tmp/x.go' })).unavailable, 'outside-project');
  assert.equal((await makeManager({ enabled: false }).manager.open({ ownerId: 1, filePath: '/code/x.go' })).unavailable, 'off');
  const missing = await makeManager({ located: null }).manager.open({ ownerId: 1, filePath: '/code/x.go' });
  assert.equal(missing.unavailable, 'not-installed');
  assert.equal(missing.install, serverById('go').install);
});

test('one process per window, folder and server; started in the folder', async () => {
  const { manager, children } = makeManager();
  const a = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  const b = await manager.open({ ownerId: 1, filePath: '/code/b.go' });
  const c = await manager.open({ ownerId: 2, filePath: '/code/c.go' });
  assert.equal(a.sessionId, b.sessionId);
  assert.notEqual(a.sessionId, c.sessionId);
  assert.equal(children.length, 2);
  assert.equal(children[0].opts.cwd, '/code');
  assert.equal(a.languageId, 'go');
  assert.equal(a.rootUri, 'file:///code');
});

test("the client's initialize is completed; nothing before it reaches a restarted server", async () => {
  const { manager, children, sent } = makeManager();
  const { sessionId } = await manager.open({ ownerId: 1, filePath: '/code/a.go' });
  manager.fromClient(1, sessionId, JSON.stringify({ jsonrpc: '2.0', method: 'textDocument/didChange', params: {} }));
  manager.fromClient(1, sessionId, JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { capabilities: { textDocument: { diagnostic: {}, hover: {} } } } }));
  await tick();
  const [init] = children[0].received;
  assert.equal(children[0].received.length, 1, 'the early didChange was dropped');
  assert.equal(init.method, 'initialize');
  assert.equal(init.params.processId, process.pid);
  assert.deepEqual(init.params.workspaceFolders, [{ uri: 'file:///code', name: 'code' }]);
  assert.equal(init.params.capabilities.textDocument.diagnostic, undefined, 'no pull diagnostics');
  assert.ok(init.params.capabilities.textDocument.hover);
  assert.equal(init.params.capabilities.workspace.configuration, true);
  // Its answer makes the server ready, and goes on to the window.
  children[0].reply({ jsonrpc: '2.0', id: 0, result: { capabilities: {} } });
  await tick();
  assert.ok(sent.some(([owner, ch, id, st]) => owner === 1 && ch === 'lsp-state' && id === sessionId && st.state === 'ready'));
  assert.ok(sent.some(([, ch, , text]) => ch === 'lsp-message' && JSON.parse(text).id === 0));
  // Another window's message is not this session's.
  manager.fromClient(2, sessionId, JSON.stringify({ jsonrpc: '2.0', method: 'x', params: {} }));
  await tick();
  assert.equal(children[0].received.length, 1);
});
