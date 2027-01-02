// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The interfaces agents showed with show_ui, kept as <data dir>/genui/<id>.json
// (src/main/genui-store.ts), and the IPC that reads one (src/main/ipc/genui.ts).
const srcPaths = require('../testing/paths');
const { afterEach, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const store = require(srcPaths.file('genui-store'));
const ipc = require(srcPaths.file('ipc/genui'));

let dataDir;
let before;
beforeEach(() => {
  before = process.env.AXIBOARD_DATA_DIR;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'genui-store-'));
  process.env.AXIBOARD_DATA_DIR = dataDir;
});
afterEach(() => {
  if (before === undefined) delete process.env.AXIBOARD_DATA_DIR;
  else process.env.AXIBOARD_DATA_DIR = before;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const input = (extra = {}) => ({ sessionId: 's1', projectId: 'p1', title: 'Pick one', source: 'root = Stack([])', ...extra });
const dir = () => path.join(dataDir, 'genui');
const age = (id, days) => {
  const at = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  fs.utimesSync(path.join(dir(), `${id}.json`), at, at);
};

test('a saved record has a 10-character id of letters and digits, and is read back whole', () => {
  const record = store.save(input());
  assert.match(record.id, /^[A-Za-z0-9]{10}$/);
  assert.deepEqual({ ...record, id: undefined, createdAt: undefined }, { ...input(), id: undefined, createdAt: undefined });
  assert.ok(Math.abs(record.createdAt - Date.now()) < 5000);
  assert.deepEqual(store.get(record.id), record);
  assert.ok(fs.existsSync(path.join(dir(), `${record.id}.json`)));
});

test('a project of null is kept as null, and every record has an id of its own', () => {
  const records = Array.from({ length: 50 }, () => store.save(input({ projectId: null })));
  assert.equal(new Set(records.map((r) => r.id)).size, 50);
  assert.equal(store.get(records[0].id).projectId, null);
});

test('get answers null for an unknown id, and never reads a path that is not an id', () => {
  const { id } = store.save(input());
  fs.writeFileSync(path.join(dataDir, 'secret.json'), JSON.stringify({ id: 'secret', sessionId: 'x', projectId: null, title: 't', source: 's', createdAt: 1 }));
  assert.equal(store.get('Zz9Zz9Zz9Z'), null);
  for (const bad of ['', '../secret', '../../secret', `${id}.json`, `${id}/`, id.slice(1), `${id}A`, 'abc def ghi', id + '\0', '..%2f..%2fsecret', undefined, null, 5, {}, ['a'.repeat(10)]]) {
    assert.equal(store.get(bad), null, JSON.stringify(bad));
  }
  assert.equal(store.isGenUiId(id), true);
  assert.equal(store.isGenUiId('../secret'), false);
});

test('a file that is not a record of its own id reads as null', () => {
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(path.join(dir(), 'AAAAAAAAAA.json'), 'not json');
  fs.writeFileSync(path.join(dir(), 'BBBBBBBBBB.json'), JSON.stringify({ id: 'CCCCCCCCCC', sessionId: 's', projectId: null, title: 't', source: 's', createdAt: 1 }));
  fs.writeFileSync(path.join(dir(), 'DDDDDDDDDD.json'), JSON.stringify({ id: 'DDDDDDDDDD', title: 't' }));
  for (const id of ['AAAAAAAAAA', 'BBBBBBBBBB', 'DDDDDDDDDD']) assert.equal(store.get(id), null, id);
});

test('prune deletes the records older than 30 days and keeps the others', () => {
  const old = store.save(input());
  const recent = store.save(input());
  const edge = store.save(input());
  age(old.id, 31);
  age(recent.id, 2);
  age(edge.id, 29);
  assert.equal(store.prune(), 1);
  assert.equal(store.get(old.id), null);
  assert.deepEqual([store.get(recent.id)?.id, store.get(edge.id)?.id], [recent.id, edge.id]);
});

test('prune keeps the newest 500 and nothing else of the folder is touched', () => {
  fs.mkdirSync(dir(), { recursive: true });
  const now = Date.now();
  for (let i = 0; i < 503; i += 1) {
    const id = `N${String(i).padStart(9, '0')}`;
    fs.writeFileSync(path.join(dir(), `${id}.json`), JSON.stringify({ id, sessionId: 's', projectId: null, title: 't', source: 's', createdAt: now }));
    const at = new Date(now - i * 1000);
    fs.utimesSync(path.join(dir(), `${id}.json`), at, at);
  }
  fs.writeFileSync(path.join(dir(), 'notes.txt'), 'mine');
  assert.equal(store.prune(), 3);
  const left = fs.readdirSync(dir()).filter((name) => name.endsWith('.json'));
  assert.equal(left.length, 500);
  assert.ok(left.includes('N000000000.json') && left.includes('N000000499.json'));
  for (const gone of ['N000000500', 'N000000501', 'N000000502']) assert.equal(store.get(gone), null);
  assert.ok(fs.existsSync(path.join(dir(), 'notes.txt')));
});

test('prune without a folder does nothing', () => {
  assert.equal(store.prune(), 0);
});

test('a record that is gone while the folder is read is left out, and one that cannot be deleted stays for the next start', (t) => {
  const old = store.save(input());
  const stuck = store.save(input());
  const gone = store.save(input());
  age(old.id, 31);
  age(stuck.id, 31);
  const stat = fs.statSync;
  const unlink = fs.unlinkSync;
  t.mock.method(fs, 'statSync', (file, ...rest) => {
    if (String(file).endsWith(`${gone.id}.json`)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return stat.call(fs, file, ...rest);
  });
  t.mock.method(fs, 'unlinkSync', (file, ...rest) => {
    if (String(file).endsWith(`${stuck.id}.json`)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    return unlink.call(fs, file, ...rest);
  });
  assert.equal(store.prune(), 1);
  assert.equal(fs.existsSync(path.join(dir(), `${stuck.id}.json`)), true);
  assert.equal(fs.existsSync(path.join(dir(), `${old.id}.json`)), false);
  assert.equal(fs.existsSync(path.join(dir(), `${gone.id}.json`)), true);
});

test('with no data folder named the records are kept in the .axiboard folder of the home folder', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'genui-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  delete process.env.AXIBOARD_DATA_DIR;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  const record = store.save(input());
  assert.equal(fs.existsSync(path.join(home, '.axiboard', 'genui', `${record.id}.json`)), true);
  assert.deepEqual(store.get(record.id), record);
});

test('getGenUi: the handler of get-gen-ui answers the record, or null', () => {
  const handlers = new Map();
  ipc.register({ handle: (channel, fn) => handlers.set(channel, fn), on() {} }, { get: store.get });
  const record = store.save(input());
  const handler = handlers.get('get-gen-ui');
  assert.deepEqual(handler({}, record.id), record);
  assert.equal(handler({}, '../x'), null);
  assert.equal(handler({}), null);
});

test('registering the handler prunes the old records', () => {
  const old = store.save(input());
  const recent = store.save(input());
  age(old.id, 40);
  ipc.register({ handle() {}, on() {} }, { get: store.get, prune: store.prune });
  assert.equal(store.get(old.id), null);
  assert.equal(store.get(recent.id)?.id, recent.id);
  ipc.register({ handle() {}, on() {} }, { get: store.get });
});

test('a paired device reads an interface by its id: what it draws and its session, and null when it is not kept', async () => {
  require(srcPaths.file('src/main/remote-genui.ts'));
  const { createRemoteApi } = require(srcPaths.file('src/main/remote-api.ts'));
  const api = createRemoteApi({ getHandler: () => null });
  const ask = async (id) => (await api.call('get-gen-ui', [id], { device: { id: 'phone' } })).result;
  const { id } = store.save({ sessionId: 's1', projectId: 'p1', title: 'Form', source: 'root = Card()' });
  assert.deepEqual(await ask(id), { title: 'Form', source: 'root = Card()', sessionId: 's1' });
  assert.equal(await ask('../../etc'), null);
  assert.match((await api.call('get-gen-ui', ['x'.repeat(41)], null)).error, /Wrong parameter/);
});

test('getGenUi is a member of window.api that invokes get-gen-ui with the id', () => {
  const { API_TABLE } = require(srcPaths.file('src/common/ipc/api-table.ts'));
  assert.deepEqual(API_TABLE.getGenUi, { kind: 'invoke', channel: 'get-gen-ui', args: ['id'] });
});
