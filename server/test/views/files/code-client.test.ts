// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The client of a language server over the link: what it tells the server, what it hears, and what a restart, a stop or
// a server that says nothing leaves.
import { isRecord } from '@axiboard/shared/is-record';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientFor, type DocListener, type ServerState } from '../../../src/views/files/code-client';
import { fakeServer, NEVER, SESSION } from './code-fake';

const URI = 'file:///w/a%20b.ts';
const settled = (): Promise<void> => new Promise((done) => setImmediate(done));

interface Heard {
  readonly diagnostics: (readonly unknown[])[];
  readonly states: ServerState[];
  readonly notes: string[];
}

function listener(): { readonly doc: DocListener; readonly heard: Heard } {
  const heard: Heard = { diagnostics: [], states: [], notes: [] };
  const doc: DocListener = {
    diagnostics: (items) => {
      heard.diagnostics.push(items);
    },
    state: (state) => {
      heard.states.push(state);
    },
    note: (message) => {
      heard.notes.push(message);
    },
  };
  return { doc, heard };
}

const methods = (server: ReturnType<typeof fakeServer>): string[] => server.sent.map((one) => one.method);

test('a file opened before the server answers is told of once it does, then each change, and its close', async () => {
  const server = fakeServer();
  const client = clientFor(server.link, SESSION);
  const doc = client.open(URI, 'typescript', 'one', listener().doc);
  doc?.change('two');
  assert.equal(client.open(URI, 'typescript', 'x', listener().doc), null);
  const freed: string[] = [];
  client.whenFree(URI, () => freed.push('kept'));
  client.whenFree(URI, () => freed.push('dropped'))();
  await settled();
  doc?.change('three');
  doc?.change('three');
  doc?.close();
  assert.deepEqual(methods(server), ['initialize', 'initialized', 'textDocument/didOpen', 'textDocument/didChange', 'textDocument/didClose']);
  assert.deepEqual(server.of('textDocument/didOpen')[0]?.params, { textDocument: { uri: URI, languageId: 'typescript', version: 1, text: 'two' } });
  assert.deepEqual(server.of('textDocument/didChange')[0]?.params, { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text: 'three' }] });
  assert.deepEqual(freed, ['kept']);
  assert.deepEqual(Object.keys(client.capabilities()).includes('hoverProvider'), true);
  const again = clientFor(server.link, SESSION).open(URI, 'typescript', 'again', listener().doc);
  again?.close();
  again?.close();
  assert.equal(server.of('textDocument/didOpen').length, 2);
  assert.equal(server.of('textDocument/didClose').length, 2);
  assert.equal(server.of('initialize').length, 1);
});

test('a file closed before the server answers was never told of', async () => {
  const server = fakeServer();
  clientFor(server.link, SESSION).open(URI, 'typescript', 'one', listener().doc)?.close();
  await settled();
  assert.deepEqual(methods(server), ['initialize', 'initialized']);
});

test('a question gets its answer, its error, or ends by itself; a server that did not start refuses', async () => {
  const server = fakeServer({ replies: { 'textDocument/hover': { contents: 'x' }, 'textDocument/definition': new Error('broken'), 'textDocument/references': NEVER } });
  const client = clientFor(server.link, { ...SESSION, timeout: undefined });
  assert.deepEqual(await client.request('textDocument/hover', {}), { contents: 'x' });
  await assert.rejects(client.request('textDocument/definition', {}), /broken/);
  const slow = fakeServer({ replies: { 'textDocument/references': NEVER } });
  await assert.rejects(clientFor(slow.link, SESSION).request('textDocument/references', {}), /too long/);
  assert.equal(slow.of('$/cancelRequest').length, 1);
  const refused = fakeServer({ replies: { initialize: new Error('no') } });
  await assert.rejects(clientFor(refused.link, SESSION).request('textDocument/hover', {}), /did not start/);
  const bare = fakeServer({ replies: { initialize: 'odd' } });
  const odd = clientFor(bare.link, SESSION);
  await settled();
  assert.deepEqual(odd.capabilities(), {});
});

test('what the server says reaches the editor of its file, and a request of the server is refused', async () => {
  const server = fakeServer();
  const client = clientFor(server.link, SESSION);
  const { doc, heard } = listener();
  client.open('file:///w/a.ts', 'typescript', '', doc);
  await settled();
  server.publish([{ message: 'x' }], 'file:///w/%61.ts');
  server.publish([], 'file:///w/other.ts');
  server.say({ method: 'textDocument/publishDiagnostics', params: { uri: 'file:///w/a.ts' } });
  for (const type of [1, 2, 3]) server.say({ method: 'window/showMessage', params: { type, message: `said ${type}` } });
  server.say({ method: 'window/showMessage', params: { type: 1 } });
  server.say({ method: 'window/logMessage' });
  server.say({ id: 9, method: 'window/showDocument' });
  server.say({ id: 12345, result: null });
  server.link.emit('lsp-message', SESSION.sessionId, 'not json');
  server.link.emit('lsp-message', SESSION.sessionId, '3');
  server.link.emit('lsp-message', 'another', '{}');
  server.link.emit('lsp-state', 'another', {});
  server.link.emit('status-update', 'x');
  assert.deepEqual(heard.diagnostics, [[{ message: 'x' }], []]);
  assert.deepEqual(heard.notes, ['said 1', 'said 2']);
  const [refusal] = server.sent.filter((one) => one.method === '');
  assert.ok(isRecord(refusal?.params['error']));
});

test('a server that started again is told of the files, and one that stopped is left', async () => {
  const server = fakeServer({ replies: { 'textDocument/hover': NEVER } });
  const client = clientFor(server.link, SESSION);
  const { doc, heard } = listener();
  client.open(URI, 'typescript', 'text', doc);
  await settled();
  const asked = client.request('textDocument/hover', {});
  await settled();
  server.state('restarted', 'Started again');
  await assert.rejects(asked, /stopped/);
  await settled();
  assert.equal(server.of('initialize').length, 2);
  assert.equal(server.of('textDocument/didOpen').length, 2);
  server.state('indexing', 'Reading');
  server.link.emit('lsp-state', SESSION.sessionId, 'odd');
  server.state('stopped');
  assert.deepEqual(
    heard.states.map((one) => one.state),
    ['restarted', 'indexing', 'undefined', 'stopped'],
  );
  assert.equal(heard.states[1]?.message, 'Reading');
  clientFor(server.link, SESSION);
  await settled();
  assert.equal(server.of('initialize').length, 3);
});

test('a line that is lost is no error of the editor', async () => {
  const server = fakeServer();
  server.link.answer('lsp-send', () => {
    throw new Error('gone');
  });
  await assert.rejects(clientFor(server.link, SESSION).request('textDocument/hover', {}), /did not start/);
});
