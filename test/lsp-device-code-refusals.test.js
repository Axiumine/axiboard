// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';

// What a paired device is told when the server does not know or cannot rename, and what the code graph adds
// (lsp/device-code.ts, lsp/device-places.ts).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const paths = require('../testing/paths');

const { sha1Hex, MAX_PREVIEW_BYTES } = require(paths.file('project-files.js'));
const { createDeviceCode, noServerNote } = require(paths.file('lsp/device-code.js'));
const { deviceFile, devicePlaces, hoverText, pathOfUri, serverPlaces } = require(paths.file('lsp/device-places.js'));

const range = (line, character) => ({ start: { line, character }, end: { line, character: character + 1 } });

function project(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'device-code-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cart = path.join(root, 'cart.ts');
  fs.writeFileSync(cart, 'const total = 1;\ntotal;\n');
  return { root, cart, version: sha1Hex(fs.readFileSync(cart)) };
}

/** A server with `capabilities` that answers each method with `answers[method]`; an Error is thrown. */
const server = (answers, capabilities = { definitionProvider: true, referencesProvider: true, renameProvider: true }) => ({
  async open(filePath, _text, ask) {
    const request = async (method) => {
      if (answers[method] instanceof Error) throw answers[method];
      return answers[method] ?? null;
    };
    return { answer: await ask({ uri: pathToFileURL(filePath).href, capabilities, request }) };
  },
});

const noServer = { open: async () => ({ unavailable: { unavailable: 'no-server' } }) };
const noGraph = { folderOf: () => null, query: async () => null, readText: async () => null };
const codeOf = (root, lsp, graph = noGraph) => createDeviceCode({ lsp, graph, roots: () => [root] });

test('the graph says where a name is defined and used when the server does not', async (t) => {
  const { root } = project(t);
  const graph = {
    folderOf: () => ({ projectId: 'p', folder: root }),
    query: async (_id, _folder, tool) => (tool === 'search_graph' ? { columns: ['qn', 'name', 'label', 'file_path', 'start_line'], rows: [['cart.total', 'total', 'Variable', 'cart.ts', 1]] } : { rows: [['run', 'Function', 'cart.ts', 2, 2, 'total', 'Variable', 'cart.ts', 1, 1, 2]] }),
    readText: async (file) => fs.readFileSync(file, 'utf8'),
  };
  const answer = await codeOf(root, noServer, graph).symbolAt(root, 'cart.ts', { line: 0, character: 6, word: 'total' });
  assert.deepEqual(
    [answer.definitions.places, answer.usages.places].map((places) => places.map((p) => `${p.relativePath}:${p.line}:${p.character}`)),
    [['cart.ts:0:6'], ['cart.ts:1:0']],
  );
  assert.equal(answer.source, 'graph');
});

test('a name the file no longer has is placed at the start of its line, and no name asks the graph nothing', async (t) => {
  const { root } = project(t);
  let asked = 0;
  const graph = {
    folderOf: () => ({ projectId: 'p', folder: root }),
    query: async () => {
      asked += 1;
      return { columns: ['qn', 'name', 'label', 'file_path', 'start_line'], rows: [['cart.sum', 'sum', 'Function', 'cart.ts', 2]] };
    },
    readText: async () => null,
  };
  const api = codeOf(root, noServer, graph);
  const answer = await api.symbolAt(root, 'cart.ts', { line: 0, character: 0, word: 'sum' });
  assert.deepEqual([answer.definitions.places[0].line, answer.definitions.places[0].character], [1, 0]);
  asked = 0;
  await api.symbolAt(root, 'cart.ts', { line: 0, character: 0 });
  assert.equal(asked, 0);
});

test('a graph that cannot say leaves the places empty, and no usages at all', async (t) => {
  const { root } = project(t);
  const broken = { folderOf: () => null, query: async () => null, readText: async () => null };
  const answer = await codeOf(root, server({ 'textDocument/references': new Error('busy') }), broken).symbolAt(root, 'cart.ts', { line: 0, character: 0, word: 'total' });
  assert.deepEqual(answer.definitions, { places: [], outside: 0 });
  assert.equal('usages' in answer, false);
  assert.equal(answer.hover, '');
});

test('why no server answers is said in words, with the name of the language when there is one', () => {
  assert.equal(noServerNote({ unavailable: 'off', label: 'Go' }), 'The Go language server is off for this project.');
  assert.equal(noServerNote({ unavailable: 'not-installed' }), 'The language server is not installed on the computer.');
  for (const unavailable of ['switched-off', 'outside-project', 'too-many']) assert.match(noServerNote({ unavailable }), /\.$/);
});

test('a rename says why it cannot be made', async (t) => {
  const { root, version } = project(t);
  const at = { line: 0, character: 6, name: 'sum', version };
  const refused = async (lsp, extra = {}, file = 'cart.ts') => (await codeOf(root, lsp).rename(root, file, { ...at, ...extra })).error;
  assert.match(await refused(server({}), {}, 'gone.ts'), /does not exist/);
  assert.match(await refused(server({}), { name: '  ' }), /one line/);
  assert.match(await refused(noServer), /no language server/);
  assert.match(await refused(server({}, {})), /cannot rename/);
  assert.match(await refused(server({ 'textDocument/rename': new Error('no') })), /cannot rename this/);
  assert.match(await refused(server({ 'textDocument/rename': { documentChanges: [{ kind: 'rename' }] } })), /also moves files/);
  assert.match(await refused(server({ 'textDocument/rename': null })), /Nothing to rename/);
  assert.match(await refused(server({ 'textDocument/rename': { changes: {}, documentChanges: [{ textDocument: {}, edits: 'none' }] } })), /Nothing to rename/);
});

const renamed = (file) => ({ 'textDocument/rename': { documentChanges: [{ textDocument: { uri: pathToFileURL(file).href }, edits: [{ range: range(0, 0), newText: 'x' }] }] } });

test('a rename writes no file that is too large, is not UTF-8 or cannot be written', async (t) => {
  const { root, cart, version } = project(t);
  const other = path.join(root, 'other.ts');
  const rename = async () => {
    const api = codeOf(root, server(renamed(other)));
    const at = { line: 0, character: 0, name: 'sum', version };
    const list = await api.rename(root, 'cart.ts', at);
    return (await api.rename(root, 'cart.ts', { ...at, token: list.token })).error;
  };
  fs.writeFileSync(other, Buffer.from([0xff, 0xfe, 0x00]));
  assert.match(await rename(), /not UTF-8/);
  fs.writeFileSync(other, 'a'.repeat(MAX_PREVIEW_BYTES + 1));
  assert.match(await rename(), /too large/);
  fs.writeFileSync(other, 'a');
  fs.chmodSync(other, 0o400);
  assert.match(await rename(), /Could not write/);
  assert.equal(fs.readFileSync(cart, 'utf8'), 'const total = 1;\ntotal;\n');
});

test('a file in two folders of a project is told from the deepest one', (t) => {
  const { root } = project(t);
  fs.mkdirSync(path.join(root, 'web'));
  fs.writeFileSync(path.join(root, 'web', 'a.ts'), '');
  const inner = path.join(root, 'web');
  assert.deepEqual(deviceFile([root, inner], path.join(inner, 'a.ts')), { root: inner, relativePath: 'a.ts' });
});

test('a line that is not there, a file that is gone or very large, and places past the first 200 give no text', (t) => {
  const { root, cart } = project(t);
  const big = path.join(root, 'big.ts');
  fs.writeFileSync(big, 'a\n'.repeat(1_100_000));
  const gone = path.join(root, 'gone.ts');
  fs.writeFileSync(gone, 'x');
  const at = (file, line) => ({ file, line, character: 0 });
  fs.mkdirSync(path.join(root, 'folder.ts'));
  const many = [at(cart, 99), at(big, 0), at(path.join(root, 'folder.ts'), 0), at(gone, 3), ...Array.from({ length: 250 }, () => at(cart, 0))];
  const { places } = devicePlaces([root], many, { file: path.join(root, 'open.ts'), text: '' });
  assert.equal(places.length, 200);
  assert.deepEqual(
    places.slice(0, 5).map((p) => p.text),
    ['', '', '', '', 'const total = 1;'],
  );
});

test('a place is read from any shape a server gives, and nothing from what is no place', () => {
  const uri = pathToFileURL('/srv/a.ts').href;
  assert.deepEqual(serverPlaces({ targetUri: uri, targetSelectionRange: range(2, 3) }), [{ file: path.resolve('/srv/a.ts'), line: 2, character: 3 }]);
  assert.deepEqual(serverPlaces([{ uri, range: { start: {} } }, { uri }, null]), [{ file: path.resolve('/srv/a.ts'), line: 0, character: 0 }]);
  assert.equal(pathOfUri('untitled:1'), '');
  assert.equal(hoverText(null, []), '');
  assert.equal(hoverText({ contents: [{ kind: 'plaintext' }, 7, 'word'] }, []), 'word');
});
