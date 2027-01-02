// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Lens for a paired device (src/main/remote-lens.ts), over a Lens that is made up: a server of this computer alone. What a
// device can reach through it is that server and nothing else.
const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const paths = require('../testing/paths');

const { install } = require(paths.file('src/main/ipc-registry'));
const { createRemoteApi } = require(paths.file('src/main/remote-api'));
const { lensGone } = require(paths.file('src/main/remote-lens'));

const PHONE = { device: { id: 'phone', name: 'Phone' } };
const TABLET = { device: { id: 'tablet', name: 'Tablet' } };
/** Too random to be made smaller: it comes in more than one piece. */
const LARGE = crypto.randomBytes(1_200_000);

afterEach(() => {
  lensGone(PHONE);
  lensGone(TABLET);
});

async function setup(t, state = {}) {
  const heard = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (piece) => (body += piece));
    req.on('end', () => {
      heard.push([req.method, req.url, body, req.headers['content-type'] ?? null]);
      if (req.url === '/large') return res.end(LARGE);
      if (req.url === '/moved') return res.writeHead(302, { Location: 'http://127.0.0.1:1/' }).end();
      if (req.url === '/none') return res.writeHead(204).end();
      res.writeHead(req.url === '/missing' ? 404 : 200, { 'Content-Type': 'application/json' }).end('{"a":1}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn), on() {} };
  install(ipcMain);
  const set = [];
  ipcMain.handle('knowledge-lens', (_event, projectId, folder, workspace) => (folder === '/other' ? { error: 'Not a folder of this project' } : { ok: true, enabled: true, reachable: true, port, base: `http://127.0.0.1:${port}/`, url: 'not for a device', project: 'shop', workspace: workspace ?? 'galaxy', ...state }));
  ipcMain.handle('set-knowledge-config', (_event, ...args) => (set.push(args), { ok: true }));
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (client, method, ...params) => {
    const { result, error } = await api.call(method, params, client);
    return error ?? result;
  };
  return { call, heard, set, port };
}
const textOf = ({ base64 }) => zlib.gunzipSync(Buffer.from(base64, 'base64')).toString();

test('it is opened for a folder of a project, and a device is told no address', async (t) => {
  const { call, port } = await setup(t);
  assert.deepEqual(await call(PHONE, 'open-lens', 'p', '/demo/shop', 'adr'), { enabled: true, reachable: true, port, project: 'shop', workspace: 'adr' });
  assert.equal((await call(PHONE, 'open-lens', 'p', '/demo/shop')).workspace, 'galaxy');
  assert.deepEqual(await call(PHONE, 'open-lens', 'p', '/other'), { error: 'Not a folder of this project' });
  assert.match(await call(PHONE, 'open-lens', 'p', 'relative'), /Wrong parameter 2/);
});

test('what the page asks for is asked here, and comes back compressed', async (t) => {
  const { call, heard } = await setup(t);
  await call(PHONE, 'open-lens', 'p', '/demo/shop');
  const answer = await call(PHONE, 'ask-lens', { method: 'GET', path: '/api/tree?project=shop' });
  assert.deepEqual([answer.status, answer.type, answer.id, textOf(answer)], [200, 'application/json', null, '{"a":1}']);
  await call(PHONE, 'ask-lens', { method: 'POST', path: '/rpc', body: '{"id":1}' });
  assert.equal((await call(PHONE, 'ask-lens', { method: 'GET', path: '/missing', body: null })).status, 404);
  const none = await call(PHONE, 'ask-lens', { method: 'DELETE', path: '/none' });
  assert.deepEqual([none.status, none.type, textOf(none)], [204, '', '']);
  assert.deepEqual(heard.slice(0, 2), [
    ['GET', '/api/tree?project=shop', '', null],
    ['POST', '/rpc', '{"id":1}', 'application/json'],
  ]);
});

test('a path leads to the Lens alone, and no redirect is followed', async (t) => {
  const { call, heard } = await setup(t);
  await call(PHONE, 'open-lens', 'p', '/demo/shop');
  for (const path of ['//example.com/', '/\\\\example.com/', 'http://127.0.0.1:1/', 'api', '', '/'.padEnd(8193, 'x')]) assert.match(await call(PHONE, 'ask-lens', { method: 'GET', path }), /Wrong parameter 1/, path.slice(0, 30));
  assert.match(await call(PHONE, 'ask-lens', { method: 'PUT', path: '/' }), /Wrong parameter 1/);
  assert.match(await call(PHONE, 'ask-lens', { method: 'GET', path: '/', headers: {} }), /Wrong parameter 1/);
  assert.deepEqual(heard, []);
  // What the address of a page does with a tab in it: the path of one that leads elsewhere.
  assert.deepEqual(await call(PHONE, 'ask-lens', { method: 'GET', path: '/\t/example.com/' }), { error: 'Not an address of the Lens' });
  assert.match((await call(PHONE, 'ask-lens', { method: 'GET', path: '/moved' })).error, /^The Lens did not answer: /);
});

test('a large answer is read in pieces, once, by the device that asked', async (t) => {
  const { call } = await setup(t);
  await call(PHONE, 'open-lens', 'p', '/demo/shop');
  await call(TABLET, 'open-lens', 'p', '/demo/shop');
  const first = await call(PHONE, 'ask-lens', { method: 'GET', path: '/large' });
  assert.ok(first.id && first.size > 1_000_000);
  assert.match((await call(TABLET, 'read-lens-piece', first.id, 0)).error, /no longer there/);
  const pieces = [Buffer.from(first.base64, 'base64')];
  for (let read = pieces[0].length; read < first.size; read += pieces.at(-1).length) pieces.push(Buffer.from((await call(PHONE, 'read-lens-piece', first.id, read)).base64, 'base64'));
  assert.ok(pieces.length > 2);
  assert.ok(zlib.gunzipSync(Buffer.concat(pieces)).equals(LARGE));
  assert.match((await call(PHONE, 'read-lens-piece', first.id, 0)).error, /no longer there/);
});

test('answers that nobody reads do not pile up, and go after a minute', async (t) => {
  const { call } = await setup(t);
  await call(PHONE, 'open-lens', 'p', '/demo/shop');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ids = [];
  for (let at = 0; at < 24; at++) ids.push((await call(PHONE, 'ask-lens', { method: 'GET', path: '/large' })).id);
  assert.match((await call(PHONE, 'ask-lens', { method: 'GET', path: '/large' })).error, /Too many answers/);
  t.mock.timers.tick(60_001);
  assert.match((await call(PHONE, 'read-lens-piece', ids[0], 0)).error, /no longer there/);
  assert.ok((await call(PHONE, 'ask-lens', { method: 'GET', path: '/large' })).id);
});

test('nothing is asked before it is opened, when it does not answer, or once the device went', async (t) => {
  const { call, heard } = await setup(t, { reachable: false, project: null });
  const ask = () => call(PHONE, 'ask-lens', { method: 'GET', path: '/' });
  assert.equal((await ask()).isClosed, true);
  assert.deepEqual([(await call(PHONE, 'open-lens', 'p', '/demo/shop')).project, (await ask()).isClosed], [null, true]);
  const other = await setup(t);
  await other.call(PHONE, 'open-lens', 'p', '/demo/shop');
  const { id } = await other.call(PHONE, 'ask-lens', { method: 'GET', path: '/large' });
  lensGone(PHONE);
  assert.equal((await other.call(PHONE, 'ask-lens', { method: 'GET', path: '/' })).isClosed, true);
  assert.match((await other.call(PHONE, 'read-lens-piece', id, 0)).error, /no longer there/);
  assert.deepEqual(heard, []);
});

test('a device turns it on with the setting of its own page, and with no other', async (t) => {
  const { call, set } = await setup(t);
  assert.deepEqual(await call(PHONE, 'turn-on-lens'), { ok: true });
  assert.deepEqual(set, [['ui_enabled', 'true']]);
  assert.match(await call(PHONE, 'turn-on-lens', 'false'), /Wrong parameters/);
});

test('a failure with no words of its own is told as it is, and an answer past what a device takes is refused', async (t) => {
  const { call } = await setup(t);
  await call(PHONE, 'open-lens', 'p', '/demo/shop');
  const ask = () => call(PHONE, 'ask-lens', { method: 'GET', path: '/' });
  const fetched = t.mock.method(globalThis, 'fetch', () => Promise.reject('the socket closed'));
  assert.equal((await ask()).error, 'The Lens did not answer: the socket closed');
  // One piece that says it is past the limit: nothing of that size is made here.
  fetched.mock.mockImplementation(async () => ({ body: [{ byteLength: 64 * 1024 * 1024 + 1 }], status: 200, headers: new Headers() }));
  assert.equal((await ask()).error, 'The Lens did not answer: The answer of the Lens is too large for a device');
});
