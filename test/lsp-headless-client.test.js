// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';

// The language server client with no window (lsp/headless.ts): a server that is slow, indexing, gone or wrong.

const test = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: turn } = require('node:timers/promises');
const paths = require('../testing/paths');

const { createHeadlessLsp } = require(paths.file('lsp/headless.js'));

test("the windows of Axiboard Server are owners far under the paired devices', which are counted down", () => {
  const { DEVICE_OWNER, SERVER_OWNERS } = require(paths.file('lsp/headless.js'));
  assert.equal(Number.isSafeInteger(SERVER_OWNERS), true);
  assert.equal(SERVER_OWNERS < DEVICE_OWNER - 1_000_000_000, true);
});

/** A manager whose server answers as `reply` says for each request; what reached it is in `sent`. */
function world({ state = 'ready', timeout = 1000, reply = () => ({ result: null }) } = {}) {
  const sent = [];
  let lsp;
  const say = (channel, payload) => lsp.receive(channel, 's1', payload);
  const manager = {
    open: async () => ({ sessionId: 's1', languageId: 'typescript', timeout, state }),
    fromClient: (_owner, _sessionId, text) => {
      const message = JSON.parse(text);
      sent.push(message.method);
      if (!message.method || message.id === undefined) return;
      const body = reply(message.method, say);
      // Before any timer: on a busy computer a short `timeout` would else end a question that has its answer.
      if (body) queueMicrotask(() => say('lsp-message', JSON.stringify({ id: message.id, ...body })));
    },
  };
  lsp = createHeadlessLsp(() => manager);
  const hover = () => lsp.open('/srv/a.ts', 'x', (open) => open.request('textDocument/hover', {}));
  return { lsp, sent, say, hover };
}

const initialized = (method) => (method === 'initialize' ? { result: {} } : null);

test('why no server answers is what the manager says', async () => {
  const lsp = createHeadlessLsp(() => ({ open: async () => ({ unavailable: 'no-server' }) }));
  assert.deepEqual(await lsp.open('/srv/a.xyz', '', async () => 1), { unavailable: { unavailable: 'no-server' } });
});

test('a server that does not answer in time fails the question, and the file is closed', async () => {
  // The start of the server has the same limit: long enough for a busy computer to answer that one in time.
  const w = world({ timeout: 300, reply: initialized });
  await assert.rejects(w.hover(), /took too long/);
  assert.equal(w.sent.at(-1), 'textDocument/didClose');
});

test('a server that fails to start is started again at the next question', async () => {
  let fails = true;
  const w = world({ reply: (method) => (method === 'initialize' && fails ? { error: { message: 'no start' } } : { result: 'ok' }) });
  await assert.rejects(w.hover(), /no start/);
  fails = false;
  assert.deepEqual(await w.hover(), { answer: 'ok' });
  assert.equal(w.sent.filter((method) => method === 'initialize').length, 2);
});

test('a server that is indexing is asked once it is done', async () => {
  const w = world({ state: 'indexing', reply: (method) => ({ result: method === 'initialize' ? { capabilities: {} } : 'found' }) });
  const asked = w.hover();
  for (let i = 0; i < 5; i += 1) await turn();
  assert.equal(w.sent.includes('textDocument/hover'), false);
  w.say('lsp-state', { state: 'indexing' });
  w.say('lsp-state', { state: 'ready' });
  assert.deepEqual(await asked, { answer: 'found' });
});

test('indexing that does not end is waited for no longer than the server has to answer', async () => {
  const w = world({ timeout: 300, reply: () => ({ result: 'found' }) });
  w.lsp.receive('lsp-state', 'nobody', { state: 'ready' });
  await w.hover();
  w.say('lsp-state', { state: 'ready' });
  w.say('lsp-state', { state: 'indexing' });
  assert.deepEqual(await w.hover(), { answer: 'found' });
});

test('a server that stops fails the question it was asked', async () => {
  const w = world({
    reply: (method, say) => {
      if (method === 'initialize') return { result: {} };
      say('lsp-state', { state: 'restarted' });
      return null;
    },
  });
  await assert.rejects(w.hover(), /stopped/);
});

test('what is no answer to a question is ignored', async () => {
  const w = world({
    reply: (method, say) => {
      if (method !== 'initialize') {
        say('lsp-message', '"a word"');
        say('lsp-message', JSON.stringify({ method: 'window/logMessage', params: {} }));
        say('lsp-message', JSON.stringify({ id: 4321, result: 'nobody asked' }));
        say('lsp-state', 'not a state');
      }
      return { result: 'right' };
    },
  });
  assert.deepEqual(await w.hover(), { answer: 'right' });
});

test('a change of a file that is not kept open says nothing to the server', async () => {
  const w = world();
  await w.lsp.change('/srv/a.ts', 'x');
  w.lsp.leave('/srv/a.ts');
  assert.deepEqual(w.sent, []);
});

test('a file closed while its server starts is not opened', async () => {
  const w = world({ reply: () => ({ result: {} }) });
  const followed = w.lsp.follow('/srv/a.ts', 'x');
  w.lsp.leave('/srv/a.ts');
  await assert.rejects(followed, /closed meanwhile/);
  assert.equal(w.sent.includes('textDocument/didOpen'), false);
});
