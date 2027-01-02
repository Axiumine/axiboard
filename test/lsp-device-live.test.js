// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';

// The files a paired device keeps open at their language servers (remote-code.ts, lsp/device-live.ts, lsp/device-sessions.ts,
// lsp/headless.ts): one server of its own, what is typed, what the server says, and the end of it all with the connection.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setImmediate: turn } = require('node:timers/promises');
const paths = require('../testing/paths');

const { createCodeMethods } = require(paths.file('remote-code.js'));
const { DeviceSessions } = require(paths.file('lsp/device-sessions.js'));

const CAPABILITIES = { completionProvider: { triggerCharacters: ['.'] }, signatureHelpProvider: { triggerCharacters: ['('] }, hoverProvider: true };
const settle = async () => {
  for (let i = 0; i < 12; i += 1) await turn();
};

/** A computer with a project, and a manager of servers that answer as `reply` says. */
function world(t, { reply = () => null, open, capabilities = CAPABILITIES } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'device-live-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'shop');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'cart.ts'), 'one\ntwo\n');
  for (let i = 0; i < 13; i += 1) fs.writeFileSync(path.join(root, `f${i}.ts`), 'x\n');
  const sent = [];
  const closed = [];
  const servers = { says: { initialize: () => ({ capabilities }) } };
  const sessions = new DeviceSessions(() => manager);
  const say = (owner, channel, payload) => sessions.receive(owner, channel, `s${owner}`, payload);
  const manager = {
    open: open ?? (async ({ ownerId }) => ({ sessionId: `s${ownerId}`, languageId: 'typescript', timeout: 2000, state: 'ready' })),
    closeOwner: (owner) => closed.push(owner),
    fromClient: (owner, _id, text) => {
      const message = JSON.parse(text);
      sent.push({ owner, ...message });
      if (message.id === undefined || !message.method) return;
      const result = servers.says[message.method]?.(message.params) ?? reply(message.method, message.params);
      if (result !== undefined) queueMicrotask(() => say(owner, 'lsp-message', JSON.stringify({ id: message.id, result })));
    },
  };
  const { methods, gone } = createCodeMethods({ sessions, graph: {}, formatter: { format: async ({ text }) => ({ formatted: text.toUpperCase() }) }, roots: () => [root] });
  const device = () => {
    const events = [];
    return { events, send: (message) => events.push(message) };
  };
  const texts = (owner = -1) => sent.filter((m) => m.owner === owner && /did(Open|Change)$/.test(m.method)).map((m) => m.params.textDocument.text ?? m.params.contentChanges[0].text);
  return { base, root, sent, closed, say, methods, gone, device, texts, servers, uri: (name) => pathToFileURL(path.join(root, name)).href };
}

test('a file a device shows is open at a server of its own, with what is typed in it', async (t) => {
  const w = world(t);
  const phone = w.device();
  const { id, can } = await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  assert.deepEqual(can, { completion: ['.'], signature: ['('] });
  assert.deepEqual(w.methods['change-code-file'](phone, id, { from: 4, to: 7, insert: '2', length: 6 }), { ok: true });
  await settle();
  assert.deepEqual(w.texts(), ['one\ntwo\n', 'one\n2\n']);
  // An edit of another text: the whole of it is asked for, and nothing is guessed.
  for (const edit of [
    { from: 0, to: 0, insert: 'x', length: 3 },
    { from: 9, to: 2, insert: '', length: 6 },
    { from: 0, to: 99, insert: '', length: 0 },
  ])
    assert.deepEqual(w.methods['change-code-file'](phone, id, edit), { ok: false, needsText: true });
  w.methods['change-code-file'](phone, id, { text: 'all' });
  await settle();
  assert.equal(w.texts().at(-1), 'all');
  assert.equal(w.methods['close-code-file'](phone, id), true);
  await settle();
  assert.equal(w.sent.at(-1).method, 'textDocument/didClose');
  assert.equal(w.methods['close-code-file'](phone, id), false);
  assert.equal(w.methods['change-code-file'](phone, id, { text: 'x' }).ok, false);
  assert.equal(await w.methods['get-code-completions'](phone, id, { line: 0, character: 0 }), null);
  assert.equal(await w.methods['get-code-signature'](phone, id, { line: 0, character: 0 }), null);
});

test('what the server finds is told to that device alone, with no path of the computer', async (t) => {
  const w = world(t);
  const [phone, tablet] = [w.device(), w.device()];
  const { id } = await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  const other = await w.methods['open-code-file'](tablet, w.root, 'cart.ts');
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
  const say = (uri, diagnostics) => w.say(-1, 'lsp-message', JSON.stringify({ method: 'textDocument/publishDiagnostics', params: { uri, diagnostics } }));
  say(w.uri('cart.ts'), [{ range, severity: 2, message: `not in ${w.base}/secret/lib.ts`, source: 'ts', code: 7 }, { message: 'bare' }, 3]);
  assert.deepEqual(phone.events, [
    {
      event: 'code-problems',
      args: [
        id,
        [
          { ...range, severity: 'warning', message: 'not in (outside the project)', source: 'ts' },
          { start: { line: 0, character: 0 }, end: { line: 0, character: 0 }, severity: 'error', message: 'bare' },
        ],
      ],
    },
  ]);
  assert.deepEqual(tablet.events, []);
  assert.notEqual(other.id, id);
  // A file it has not open, and a notification of another kind.
  say(w.uri('f1.ts'), []);
  say('not a uri', null);
  w.say(-1, 'lsp-message', JSON.stringify({ method: 'window/showMessage', params: {} }));
  w.say(-1, 'lsp-message', JSON.stringify({ method: 'textDocument/publishDiagnostics' }));
  assert.equal(phone.events.length, 1);
});

test('the suggestions and the signature are for the text of now, and a question that is late is not asked', async (t) => {
  const w = world(t);
  const phone = w.device();
  const { id } = await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  w.servers.says['textDocument/completion'] = () => [{ label: 'twice' }, { label: 'other' }];
  w.servers.says['textDocument/signatureHelp'] = () => ({ signatures: [{ label: 'f(a)', parameters: [{ label: 'a' }] }] });
  const [late, now] = await Promise.all([w.methods['get-code-completions'](phone, id, { line: 1, character: 1 }), w.methods['get-code-completions'](phone, id, { line: 1, character: 2 })]);
  assert.equal(late, null);
  assert.deepEqual(now, { from: 0, items: [{ label: 'twice' }], isPartial: false });
  assert.equal(w.sent.filter(({ method }) => method === 'textDocument/completion').length, 1);
  await w.methods['get-code-completions'](phone, id, { line: 9, character: 0, trigger: '.' });
  assert.deepEqual(w.sent.at(-1).params.context, { triggerKind: 2, triggerCharacter: '.' });
  assert.deepEqual(await w.methods['get-code-signature'](phone, id, { line: 0, character: 1 }), { label: 'f(a)', active: [2, 3], others: 0 });
  await w.methods['get-code-signature'](phone, id, { line: 0, character: 1, trigger: '(' });
  assert.equal(w.sent.at(-1).params.context.triggerCharacter, '(');
});

test('a question about the saved text leaves the one being written as it is', async (t) => {
  const w = world(t);
  const phone = w.device();
  const { id } = await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  w.methods['change-code-file'](phone, id, { text: 'typed' });
  await w.methods['get-code-symbol'](phone, w.root, 'cart.ts', { line: 0, character: 0 });
  assert.deepEqual(w.texts(), ['one\ntwo\n', 'typed', 'one\ntwo\n', 'typed']);
});

test('a server that starts again is given the files back, and one that stopped at the next question', async (t) => {
  const w = world(t);
  const phone = w.device();
  const { id } = await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  w.say(-1, 'lsp-state', { state: 'restarted' });
  w.say(-1, 'lsp-state', null);
  await settle();
  assert.equal(w.sent.filter(({ method }) => method === 'textDocument/didOpen').length, 2);
  w.say(-1, 'lsp-state', { state: 'stopped' });
  w.methods['close-code-file'](phone, id);
  await settle();
  assert.equal(w.sent.filter(({ method }) => method === 'textDocument/didClose').length, 0, 'nobody is there to be told');
});

test('the servers of a device stop when it goes, also one that was starting', async (t) => {
  let start;
  const w = world(t);
  const phone = w.device();
  await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  w.gone(phone);
  w.gone(w.device());
  assert.deepEqual(w.closed, [-1]);
  assert.match((await w.methods['open-code-file'](phone, w.root, 'cart.ts')).note, /switched off/);

  const slow = world(t, { open: () => new Promise((resolve) => (start = resolve)) });
  const tablet = slow.device();
  const opened = slow.methods['open-code-file'](tablet, slow.root, 'cart.ts');
  slow.gone(tablet);
  start({ sessionId: 's-1', languageId: 'typescript', timeout: 100, state: 'ready' });
  assert.equal((await opened).id, undefined);
  assert.deepEqual(slow.closed, [-1, -1]);
});

test('a file is shown once, no more than a dozen are, and why there is no server is said', async (t) => {
  const w = world(t);
  const phone = w.device();
  const first = await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  const second = await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  assert.equal(w.methods['change-code-file'](phone, first.id, { text: 'x' }).ok, false);
  assert.equal(w.methods['change-code-file'](phone, second.id, { text: 'x' }).ok, true);
  for (let i = 0; i < 11; i += 1) assert.ok((await w.methods['open-code-file'](phone, w.root, `f${i}.ts`)).id);
  assert.match((await w.methods['open-code-file'](phone, w.root, 'f12.ts')).error, /Too many/);
  assert.equal((await w.methods['open-code-file'](phone, w.root, '../other.ts')).ok, false);

  const none = world(t, { open: async () => ({ unavailable: 'no-server' }) });
  assert.deepEqual(await none.methods['open-code-file'](none.device(), none.root, 'cart.ts'), { ok: true, note: 'There is no language server for this kind of file.' });
  const broken = world(t, {
    open: async () => {
      throw new Error('spawn /opt/tool ENOENT');
    },
  });
  assert.deepEqual(await broken.methods['open-code-file'](broken.device(), broken.root, 'cart.ts'), { ok: true, note: 'The language server did not start.' });
});

test('a server that can do neither is not asked for suggestions or signatures by itself', async (t) => {
  const w = world(t, { capabilities: {} });
  assert.deepEqual((await w.methods['open-code-file'](w.device(), w.root, 'cart.ts')).can, {});
  const bare = world(t, { capabilities: { completionProvider: {}, signatureHelpProvider: true } });
  assert.deepEqual((await bare.methods['open-code-file'](bare.device(), bare.root, 'cart.ts')).can, { completion: [], signature: [] });
});

test('a file closed while its server answers is not written to it again', async (t) => {
  const w = world(t);
  const phone = w.device();
  const { id } = await w.methods['open-code-file'](phone, w.root, 'cart.ts');
  w.servers.says['textDocument/completion'] = () => {
    w.methods['close-code-file'](phone, id);
    return [];
  };
  await w.methods['get-code-completions'](phone, id, { line: 0, character: 0 });
  await settle();
  assert.deepEqual(w.sent.map(({ method }) => method).slice(-2), ['textDocument/completion', 'textDocument/didClose']);
});

test('a text is formatted for the file it is of', async (t) => {
  const w = world(t);
  assert.deepEqual(await w.methods['format-code-file'](w.device(), w.root, 'cart.ts', { text: 'a\n', insertSpaces: true, size: 2 }), { ok: true, text: 'A\n' });
});
