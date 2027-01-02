// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';

// Code intelligence for a paired device: the client with no window (lsp/headless.ts), what it may be told of
// places and words (lsp/device-places.ts) and the answers and the rename (lsp/device-code.ts).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const paths = require('../testing/paths');

const { sha1Hex } = require(paths.file('project-files.js'));
const { createDeviceCode, noServerNote } = require(paths.file('lsp/device-code.js'));
const { createHeadlessLsp, DEVICE_OWNER } = require(paths.file('lsp/headless.js'));
const { withoutPaths, hoverText, deviceFile, OUTSIDE } = require(paths.file('lsp/device-places.js'));

const sha1 = (text) => sha1Hex(Buffer.from(text));
const range = (line, character) => ({ start: { line, character }, end: { line, character: character + 7 } });

function project(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'device-code-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'fernwood-shop');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(base, 'elsewhere'));
  fs.writeFileSync(path.join(root, 'src', 'cart.ts'), 'import { toCents } from "./money";\ntoCents(1);\n');
  fs.writeFileSync(path.join(root, 'src', 'money.ts'), 'export const toCents = 1;\n');
  fs.writeFileSync(path.join(base, 'elsewhere', 'lib.ts'), 'secret\n');
  return { base, root, outside: path.join(base, 'elsewhere', 'lib.ts') };
}

/** A language server that answers from `answers`, by method. */
function fakeLsp(answers, capabilities = { hoverProvider: true, definitionProvider: true, referencesProvider: true, renameProvider: true }) {
  const asked = [];
  return {
    asked,
    async open(filePath, text, ask) {
      const open = {
        uri: pathToFileURL(filePath).href,
        capabilities,
        request: async (method, params) => {
          asked.push({ method, params, text });
          const answer = answers[method];
          if (answer instanceof Error) throw answer;
          return answer ?? null;
        },
      };
      return { answer: await ask(open) };
    },
  };
}

const noGraph = { folderOf: () => null, query: async () => null, readText: async () => null };
const code = (root, lsp, graph = noGraph) => createDeviceCode({ lsp, graph, roots: () => [root] });

test('a symbol: hover and places of the project, what is outside only counted', async (t) => {
  const { root, outside } = project(t);
  const money = pathToFileURL(path.join(root, 'src', 'money.ts')).href;
  const lsp = fakeLsp({
    'textDocument/hover': { contents: { kind: 'markdown', value: '```ts\nconst toCents: 1\n```\nFrom ' + outside } },
    'textDocument/definition': [{ targetUri: money, targetRange: range(0, 13) }],
    'textDocument/references': [
      { uri: pathToFileURL(path.join(root, 'src', 'cart.ts')).href, range: range(1, 0) },
      { uri: pathToFileURL(outside).href, range: range(0, 0) },
      { uri: 'jdt://contents/x.class', range: range(0, 0) },
    ],
  });
  const answer = await code(root, lsp).symbolAt(root, 'src/cart.ts', { line: 1, character: 2, word: 'toCents', text: 'import x;\nunsaved\n' });
  assert.equal(answer.ok, true);
  assert.equal(answer.hover, `const toCents: 1\nFrom ${OUTSIDE}`);
  assert.deepEqual(answer.definitions, { places: [{ root, relativePath: 'src/money.ts', line: 0, character: 13, text: 'export const toCents = 1;' }], outside: 0 });
  // The open file's lines are the device's unsaved ones.
  assert.deepEqual(answer.usages, { places: [{ root, relativePath: 'src/cart.ts', line: 1, character: 0, text: 'unsaved' }], outside: 2 });
  assert.equal(answer.canRename, true);
  assert.equal(lsp.asked[0].text, 'import x;\nunsaved\n');
  assert.ok(!JSON.stringify(answer).includes('elsewhere'), 'no path outside the project is sent');
});

test('only a text file of a project folder is asked about', async (t) => {
  const { base, root, outside } = project(t);
  const api = code(root, fakeLsp({}));
  const at = { line: 0, character: 0 };
  assert.match((await api.symbolAt(base, 'elsewhere/lib.ts', at)).error, /Not a folder of a project/);
  assert.match((await api.symbolAt(root, '../elsewhere/lib.ts', at)).error, /does not exist/);
  fs.symlinkSync(outside, path.join(root, 'link.ts'));
  assert.match((await api.symbolAt(root, 'link.ts', at)).error, /does not exist/);
  assert.equal(deviceFile([root], path.join(root, 'link.ts')), null);
  assert.match((await api.symbolAt(root, 'src', at)).error, /not a text file/);
});

test('with no server the code graph answers, and why is said', async (t) => {
  const { root } = project(t);
  const lsp = { open: async () => ({ unavailable: { unavailable: 'not-installed', label: 'Python' } }) };
  const graph = {
    folderOf: () => ({ projectId: 'p', folder: root }),
    query: async () => {
      throw new Error('not indexed');
    },
    readText: async () => null,
  };
  const answer = await code(root, lsp, graph).symbolAt(root, 'src/cart.ts', { line: 1, character: 0, word: 'toCents' });
  assert.equal(answer.source, 'graph');
  assert.equal(answer.note, 'The Python language server is not installed on the computer.');
  assert.deepEqual(answer.definitions, { places: [], outside: 0 });
  assert.equal(answer.canRename, false);
  assert.equal(noServerNote({ unavailable: 'no-server' }), 'There is no language server for this kind of file.');
});

function renameFixture(t, extra = {}) {
  const made = project(t);
  const cart = path.join(made.root, 'src', 'cart.ts');
  const money = path.join(made.root, 'src', 'money.ts');
  const changes = {
    [pathToFileURL(cart).href]: [{ range: range(1, 0), newText: 'toCent' }],
    [pathToFileURL(money).href]: [{ range: range(0, 13), newText: 'toCent' }],
    ...extra,
  };
  const lspAnswer = { changes };
  const lsp = fakeLsp({ 'textDocument/rename': lspAnswer });
  return { ...made, lspAnswer, cart, money, api: code(made.root, lsp), version: sha1(fs.readFileSync(cart, 'utf8')) };
}

test('a rename: first the files it changes, then the same ones written', async (t) => {
  const { root, cart, money, api, version } = renameFixture(t);
  const at = { line: 1, character: 0, name: 'toCent', version };
  const list = await api.rename(root, 'src/cart.ts', at);
  assert.deepEqual(
    list.files.map((f) => f.relativePath),
    ['src/cart.ts', 'src/money.ts'],
  );
  assert.match(fs.readFileSync(money, 'utf8'), /toCents/, 'nothing is written before the yes');
  assert.match((await api.rename(root, 'src/cart.ts', { ...at, token: 'f'.repeat(64) })).error, /changed meanwhile/);
  const done = await api.rename(root, 'src/cart.ts', { ...at, token: list.token });
  assert.equal(done.applied, true);
  assert.match(fs.readFileSync(cart, 'utf8'), /\ntoCent\(1\)/);
  assert.match(fs.readFileSync(money, 'utf8'), /const toCent =/);
});

test('a rename is refused for a stale file, a bad name and a change outside the project', async (t) => {
  const { root, outside, api, version } = renameFixture(t);
  const at = { line: 1, character: 0, name: 'toCent', version };
  assert.match((await api.rename(root, 'src/cart.ts', { ...at, version: 'a'.repeat(40) })).error, /changed on the computer/);
  assert.match((await api.rename(root, 'src/cart.ts', { ...at, name: 'a\nb' })).error, /one line/);
  const far = renameFixture(t, { [pathToFileURL(outside).href]: [{ range: range(0, 0), newText: 'x' }] });
  const refused = await far.api.rename(far.root, 'src/cart.ts', { ...at, version: far.version });
  assert.match(refused.error, /outside the project/);
  assert.ok(!refused.error.includes('elsewhere'));
});

test('a rename outside the project is made for a device that lists those files, after its token alone', async (t) => {
  const outsideEdit = (outside) => ({ [pathToFileURL(outside).href]: [{ range: range(0, 0), newText: 'x' }] });
  const { root, outside, lspAnswer, api, version } = renameFixture(t);
  Object.assign(lspAnswer.changes, outsideEdit(outside));
  const before = fs.readFileSync(outside, 'utf8');
  const at = { line: 1, character: 0, name: 'toCent', version, outside: true };
  const list = await api.rename(root, 'src/cart.ts', at);
  assert.deepEqual(
    list.outside.map(({ path: file, edits }) => [path.basename(file), edits]),
    [['lib.ts', 1]],
  );
  assert.equal(fs.readFileSync(outside, 'utf8'), before, 'nothing is written before the yes');
  // The token of the list is no way around for a device that does not show it.
  assert.match((await api.rename(root, 'src/cart.ts', { ...at, outside: false, token: list.token })).error, /outside the project/);
  assert.equal(fs.readFileSync(outside, 'utf8'), before);
  assert.equal((await api.rename(root, 'src/cart.ts', { ...at, token: list.token })).applied, true);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'x\n');
});

test('a rename that makes a file is left to the computer', async (t) => {
  const { root, lspAnswer, api, version } = renameFixture(t);
  lspAnswer.documentChanges = [{ kind: 'create', uri: pathToFileURL(path.join(root, 'new.ts')).href }];
  assert.match((await api.rename(root, 'src/cart.ts', { line: 1, character: 0, name: 'toCent', version, outside: true })).error, /makes or deletes files/);
});

test('what a symbol is tied to comes from the server, else from the code graph', async (t) => {
  const { root, outside } = project(t);
  const money = path.join(root, 'src', 'money.ts');
  const at = { line: 1, character: 0, word: 'toCents' };
  const able = { implementationProvider: true, typeDefinitionProvider: true };
  const there = [
    { uri: pathToFileURL(money).href, range: range(0, 13) },
    { uri: pathToFileURL(outside).href, range: range(0, 0) },
  ];
  const asked = code(root, fakeLsp({ 'textDocument/implementation': there, 'textDocument/typeDefinition': there[0] }, able));
  const found = { places: [{ root, relativePath: 'src/money.ts', line: 0, character: 13, text: 'export const toCents = 1;' }], outside: 1 };
  assert.deepEqual(await asked.related(root, 'src/cart.ts', { ...at, relation: 'implementations' }), { ok: true, found });
  assert.deepEqual(await asked.related(root, 'src/cart.ts', { ...at, relation: 'type' }), { ok: true, found: { ...found, outside: 0 } });
  // No server has a question for what a symbol implements, and this graph knows nothing.
  assert.deepEqual(await asked.related(root, 'src/cart.ts', { ...at, relation: 'supers' }), { ok: true, note: 'It implements or extends nothing.' });
  assert.match((await code(root, fakeLsp({}, {})).related(root, 'src/cart.ts', { ...at, relation: 'type' })).note, /needs a language server/);
  const failing = code(root, fakeLsp({ 'textDocument/implementation': new Error('no') }, able));
  assert.match((await failing.related(root, 'src/cart.ts', { line: 1, character: 0, relation: 'implementations' })).note, /No implementation/);
  const gone = code(root, { open: async () => Promise.reject(new Error('stopped')) });
  assert.match((await gone.related(root, 'src/cart.ts', { ...at, relation: 'implementations' })).note, /No implementation/);
  assert.equal((await gone.related(root, 'src/none.ts', { ...at, relation: 'type' })).error, 'The file does not exist');
});

test('the code graph says what implements a symbol, and how many use each one of a file', async (t) => {
  const { root } = project(t);
  const edge = ['toCents', 'Function', 'src/cart.ts', 2, 2, 'toCents', 'Class', 'src/money.ts', 1, 1, 1];
  const graph = (rows) => ({ folderOf: () => ({ projectId: 'p', folder: root }), query: async () => ({ columns: rows[0].map((_, i) => `c${i}`), rows }), readText: async (file) => fs.readFileSync(file, 'utf8') });
  const api = code(root, fakeLsp({}, {}), graph([edge]));
  const answer = await api.related(root, 'src/money.ts', { line: 0, character: 13, word: 'toCents', relation: 'implementations' });
  assert.deepEqual(
    answer.found?.places.map(({ relativePath }) => relativePath),
    ['src/cart.ts'],
  );
  const counts = code(root, fakeLsp({}, {}), graph([['toCents', 'Function', 1, 'CALLS', 3]]));
  assert.deepEqual(await counts.usageCounts(root, 'src/money.ts'), { symbols: [{ name: 'toCents', line: 1, users: 3, implementers: 0 }] });
  const out = code(root, fakeLsp({}, {}), { ...graph([edge]), folderOf: () => null });
  assert.deepEqual(await out.usageCounts(root, 'src/money.ts'), { symbols: [] });
});

test('paths are taken off any text', () => {
  const text = 'module "/srv/shop/src/a" and /usr/local/lib/x.d.ts, C:\\Tools\\lib\\y, ~/notes/a.md, https://example.org/docs/a';
  assert.equal(withoutPaths(text, ['/srv/shop'], '/home/nobody'), `module "src/a" and ${OUTSIDE}, ${OUTSIDE}, ${OUTSIDE}, https://example.org/docs/a`);
  assert.equal(hoverText({ contents: ['one', { language: 'ts', value: 'two' }] }, []), 'one\n\ntwo');
});

test('the client with no window initializes once, opens the file for one question and closes it', async () => {
  const sent = [];
  let lsp;
  const manager = {
    open: async ({ ownerId }) => {
      assert.equal(ownerId, DEVICE_OWNER);
      return { sessionId: 'lsp-1', languageId: 'typescript', timeout: 1000, state: 'starting' };
    },
    fromClient: (_owner, sessionId, text) => {
      const message = JSON.parse(text);
      sent.push(message.method ?? `answer ${message.id}`);
      if (message.id === undefined || !message.method) return;
      const reply = (body) => setImmediate(() => lsp.receive('lsp-message', sessionId, JSON.stringify({ id: message.id, ...body })));
      if (message.method === 'initialize') reply({ result: { capabilities: { hoverProvider: true } } });
      else if (message.method === 'textDocument/hover') {
        lsp.receive('lsp-message', sessionId, JSON.stringify({ id: 99, method: 'window/showDocument' }));
        reply({ result: 'ok' });
      } else reply({ error: { message: 'no' } });
    },
  };
  lsp = createHeadlessLsp(() => manager);
  const ask = () => lsp.open('/srv/a.ts', 'text', (open) => open.request('textDocument/hover', {}));
  assert.deepEqual(await Promise.all([ask(), ask()]), [{ answer: 'ok' }, { answer: 'ok' }]);
  assert.equal(sent.filter((m) => m === 'initialize').length, 1);
  assert.deepEqual(sent.slice(0, 6), ['initialize', 'initialized', 'textDocument/didOpen', 'textDocument/hover', 'answer 99', 'textDocument/didClose']);
  await assert.rejects(
    lsp.open('/srv/a.ts', '', (open) => open.request('textDocument/other', {})),
    /no/,
  );
  // A server that stopped is started again from initialize.
  lsp.receive('lsp-state', 'lsp-1', { state: 'stopped' });
  await ask();
  assert.equal(sent.filter((m) => m === 'initialize').length, 2);
});
