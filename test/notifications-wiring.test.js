// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center and Send put together as the app does
// (app/notifications-wiring.ts): what a phone calls of them (remote-sent.ts,
// remote-notifications.ts) and what the computer's windows do (ipc/sent.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createRemoteApi } = require(paths.file('remote-api'));
const { createDeviceTools } = require(paths.file('src/main/manage/device-tools'));
const { createNotifications } = require(paths.file('app/notifications-wiring'));
const { DESKTOP } = require(paths.file('shared/src/send-model'));

const PIECE = { upload: 'abcdefabcdefabcdef', offset: 0, size: 5, base64: Buffer.from('hello').toString('base64'), last: true };

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sent-wiring-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const devices = [
    { id: 'phone', name: 'Phone' },
    { id: 'tablet', name: 'Tablet' },
  ];
  const told = [];
  const asked = [];
  const answers = { open: { filePaths: [] }, save: { canceled: true } };
  const handlers = {};
  const windows = { page: 'window of page' };
  const { createCenter, phoneMethods, agentSends } = createNotifications(
    {
      handle: (channel, fn) => {
        handlers[channel] = fn;
      },
    },
    {
      db: memoryDatabase(),
      sentDir: path.join(home, 'sent'),
      desktopName: 'Studio',
      remote: () => ({
        auth: {
          devices: () => devices,
          changeDevice: (id, change) =>
            Object.assign(
              devices.find((device) => device.id === id),
              change,
            ),
        },
        server: { status: () => ({ clients: [{ id: 'phone', name: 'Phone' }] }), sendTo: (...args) => told.push(args) },
      }),
      dialog: {
        showOpenDialog: async (win, options) => {
          asked.push([win, options]);
          return answers.open;
        },
        showSaveDialog: async (win, options) => {
          asked.push([win, options]);
          return answers.save;
        },
      },
      BrowserWindow: { fromWebContents: (page) => windows[page] ?? null },
      downloads: () => path.join(home, 'Downloads'),
    },
  );
  const make = () =>
    createCenter({
      emit() {},
      settings: () => ({ notifyAgents: true }),
      about: () => ({}),
      isSeen: () => false,
      show() {},
      close() {},
      alerts: { standing: () => [], read() {} },
      openSession: () => false,
      openList() {},
    });
  const api = createRemoteApi({ getHandler: () => null, localMethods: phoneMethods });
  /** As one of the two calls it; what it gets back, as it decodes it. */
  const as =
    (id) =>
    (method, ...params) =>
      api.call(method, params, { device: devices.find((device) => device.id === id) });
  const ask = (channel, ...args) => handlers[channel]({ sender: 'page' }, ...args);
  return { home, make, agentSends, devices, told, asked, answers, windows, phone: as('phone'), tablet: as('tablet'), ask };
}

test('a phone sends a file to another, which downloads it', async (t) => {
  const { phone, tablet, told, make } = setup(t);
  assert.match((await phone('get-notifications', 'unread')).error, /not ready yet/);
  make();
  await tablet('get-notifications', 'unread', null, true);
  assert.deepEqual(
    (await phone('get-send-targets')).result.map((target) => [target.id, target.online, target.ready]),
    [
      [DESKTOP, true, true],
      ['tablet', false, true],
    ],
  );
  const {
    result: { file },
  } = await phone('upload-sent-file-chunk', 'a.txt', PIECE);
  assert.deepEqual(await phone('send-notification', { to: ['tablet'], text: 'Look', files: [file.id] }), { result: { sent: 1 } });
  const {
    result: {
      items: [item],
      counts,
    },
  } = await tablet('get-notifications', 'unread', null, true);
  assert.deepEqual([item.title, item.body, item.files, counts.unread], ['From Phone', 'Look', [file], 1]);
  assert.deepEqual(told, [['tablet', 'notification-sent', [item]]]);
  const { result: piece } = await tablet('read-sent-file-chunk', file.id, 0);
  assert.deepEqual([piece.ok, piece.size, piece.base64], [true, 5, PIECE.base64]);
  assert.match((await phone('read-sent-file-chunk', file.id, 0)).result.error, /no longer available/, 'it was not sent to it');
});

test('an app from before Send is sent nothing, and shown nothing of it', async (t) => {
  const { phone, tablet, devices, make } = setup(t);
  make();
  await tablet('get-notifications', 'unread');
  assert.equal(devices[1].takesSent, undefined);
  assert.match((await phone('send-notification', { to: ['tablet'], text: 'Look', files: [] })).result.error, /has to be updated/);
  // The phone that was updated, then put back to an older app.
  await tablet('get-notifications', 'unread', null, true);
  assert.equal(devices[1].takesSent, true);
  await phone('send-notification', { to: ['tablet'], text: 'Look', files: [] });
  const none = { unread: 0, read: 0, archived: 0 };
  assert.deepEqual((await tablet('get-notifications', 'unread')).result, { items: [], counts: none, more: false });
  assert.deepEqual((await tablet('move-all-notifications', 'unread', 'read', 9e15)).result, { counts: none });
  assert.deepEqual((await tablet('delete-all-notifications', 'unread', 9e15)).result, { counts: none });
  assert.equal((await tablet('get-notifications', 'unread', null, true)).result.items.length, 1, 'still there for the newer app');
});

test("a phone reads, archives and deletes its own, and no other's", async (t) => {
  const { phone, tablet, devices, make } = setup(t);
  make();
  for (const device of devices) device.takesSent = true;
  await phone('send-notification', { to: ['tablet', DESKTOP], text: 'One', files: [] });
  await phone('send-notification', { to: ['tablet'], text: 'Two', files: [] });
  const ids = (await tablet('get-notifications', 'unread', null, true)).result.items.map((item) => item.id);
  assert.equal((await phone('move-notifications', ids, 'read')).result.counts.read, 0);
  assert.deepEqual((await tablet('move-notifications', [ids[0]], 'read')).result.counts, { unread: 1, read: 1, archived: 0 });
  assert.deepEqual((await tablet('move-all-notifications', 'unread', 'archived', 9e15, true)).result.counts, { unread: 0, read: 1, archived: 1 });
  assert.deepEqual((await tablet('delete-notifications', [ids[1]])).result.counts, { unread: 0, read: 1, archived: 0 });
  assert.deepEqual((await tablet('delete-all-notifications', 'read', 9e15, true)).result.counts, { unread: 0, read: 0, archived: 0 });
});

test('what a phone asks is checked', async (t) => {
  const { phone, home } = setup(t);
  const good = { to: 'all', text: 'Hi', files: [] };
  for (const [method, ...params] of [
    ['upload-sent-file-chunk', 'x'.repeat(256), PIECE],
    ['upload-sent-file-chunk', 'a', null],
    ['upload-sent-file-chunk', 'a', { ...PIECE, upload: '../x' }],
    ['upload-sent-file-chunk', 'a', { ...PIECE, offset: -1 }],
    ['upload-sent-file-chunk', 'a', { ...PIECE, size: 'big' }],
    ['upload-sent-file-chunk', 'a', { ...PIECE, base64: 'no!' }],
    ['upload-sent-file-chunk', 'a', { ...PIECE, last: 1 }],
    ['upload-sent-file-chunk', 'a', { ...PIECE, more: 1 }],
    ['upload-sent-file-chunk', 'a', { upload: PIECE.upload }],
    ['upload-sent-file-chunk', 'a', { offset: 0 }],
    ['upload-sent-file-chunk', 'a', { ...PIECE, base64: 5 }],
    ['send-notification', 'Hi'],
    ['send-notification', { ...good, to: 'some' }],
    ['send-notification', { ...good, to: [1] }],
    ['send-notification', { ...good, text: 'x'.repeat(10_001) }],
    ['send-notification', { ...good, files: Array(21).fill('a') }],
    ['send-notification', { ...good, from: 'me' }],
    ['send-notification', { to: 'all', text: 'Hi' }],
    ['read-sent-file-chunk', 5, 0],
    ['read-sent-file-chunk', 'a', 0.5],
    ['get-send-targets', 1],
    ['get-notifications', 'unread', null, 'yes'],
  ])
    assert.match((await phone(method, ...params)).error, /^Wrong parameter/, `${method} ${JSON.stringify(params).slice(0, 80)}`);
  assert.equal(fs.existsSync(path.join(home, 'sent')), false);
  assert.deepEqual(await phone('upload-sent-file-chunk', 'a', { upload: PIECE.upload, offset: 0, size: null, base64: null, last: null, abort: true }), { result: { ok: true } });
});

test('the computer chooses files, or has them dropped, and is told which cannot go', async (t) => {
  const { home, ask, asked, answers, windows } = setup(t);
  const file = path.join(home, 'a.txt');
  const large = path.join(home, 'film.mp4');
  fs.writeFileSync(file, 'hello');
  fs.writeFileSync(large, '');
  fs.truncateSync(large, 500 * 1024 * 1024 + 1);
  assert.deepEqual(await ask('choose-files-to-send'), [], 'closed without a choice');
  answers.open = { filePaths: [file] };
  assert.deepEqual(await ask('choose-files-to-send'), [{ path: file, name: 'a.txt', size: 5, problem: '' }]);
  assert.equal(asked[1][0], 'window of page');
  assert.deepEqual(asked[1][1].properties, ['openFile', 'multiSelections']);
  const dropped = await ask('describe-files-to-send', [large, home, path.join(home, 'gone'), 'relative', 5]);
  assert.deepEqual(
    dropped.map((one) => one.problem),
    ['film.mp4 is larger than 500 MB', `${path.basename(home)} is a folder: send its files, or a zip of it`, 'gone cannot be read'],
  );
  assert.deepEqual(await ask('describe-files-to-send', 'all'), []);
  delete windows.page;
  assert.deepEqual(await ask('choose-files-to-send'), [], 'its window closed meanwhile');
});

test('the computer sends, and saves what it gets where the user says', async (t) => {
  const { home, ask, asked, answers, phone, devices, windows, make } = setup(t);
  make();
  devices[0].takesSent = true;
  const source = path.join(home, 'a.txt');
  fs.writeFileSync(source, 'hello');
  assert.deepEqual(
    (await ask('get-send-targets')).map((target) => target.id),
    ['phone', 'tablet'],
  );
  assert.deepEqual(await ask('send-notification', { to: ['phone'], text: '', paths: [source] }), { sent: 1 });
  const {
    result: { file },
  } = await phone('upload-sent-file-chunk', 'a:b?.txt', PIECE);
  await phone('send-notification', { to: [DESKTOP], text: '', files: [file.id] });
  assert.equal((await ask('get-notifications', 'unread')).items[0].files[0].name, 'a:b?.txt');
  assert.deepEqual(await ask('save-sent-file', file.id), { canceled: true });
  assert.equal(asked[0][1].defaultPath, path.join(home, 'Downloads', 'a_b_.txt'), 'a name every system takes');
  const target = path.join(home, 'saved.txt');
  answers.save = { canceled: false, filePath: target };
  assert.deepEqual(await ask('save-sent-file', file.id), { saved: target });
  assert.equal(fs.readFileSync(target, 'utf8'), 'hello');
  answers.save = { canceled: false, filePath: path.join(home, 'missing', 'saved.txt') };
  assert.match((await ask('save-sent-file', file.id)).error, /^a:b\?\.txt was not saved: /);
  assert.deepEqual(await ask('save-sent-file', 'nothing'), { error: 'This file is no longer available' });
  delete windows.page;
  assert.deepEqual(await ask('save-sent-file', file.id), { canceled: true }, 'its window closed meanwhile');
});

test('an agent sends to the devices, never to this computer', async (t) => {
  const { home, phone, agentSends, devices, make } = setup(t);
  make();
  devices[0].takesSent = true;
  const source = path.join(home, 'a.txt');
  fs.writeFileSync(source, 'hello');
  assert.deepEqual(
    agentSends.targets().map(({ id, ready }) => [id, ready]),
    [
      ['phone', true],
      ['tablet', false],
    ],
  );
  assert.deepEqual(await agentSends.send('s1', { to: ['phone'], text: 'Look', paths: [source] }), { sent: 1 });
  const {
    result: {
      items: [item],
    },
  } = await phone('get-notifications', 'unread', null, true);
  assert.deepEqual([item.title, item.body, item.files[0].name], ['From A session on Studio', 'Look', 'a.txt']);
  // The whole way, from the agent's tool to the bytes on the phone.
  const tools = createDeviceTools({ app: { devices: agentSends }, reads: { rowOf: () => ({ projectPath: home }) } });
  assert.deepEqual(await tools.send_to_devices({ id: 's1' }, { to: ['Phone'], files: ['a.txt'] }), { sentTo: ['Phone'] });
  const {
    result: {
      items: [latest],
    },
  } = await phone('get-notifications', 'unread', null, true);
  const { result: piece } = await phone('read-sent-file-chunk', latest.files[0].id, 0);
  assert.equal(Buffer.from(piece.base64, 'base64').toString(), 'hello');
  await assert.rejects(tools.send_to_devices({ id: 's1' }, { to: ['Tablet'], text: 'Look' }), /has to be updated/);
  await assert.rejects(tools.send_to_devices({ id: 's1' }, { to: ['Phone'], files: ['missing.txt'] }), /ENOENT/);
  assert.match((await agentSends.send('s1', { to: [DESKTOP], text: 'Look', paths: [] })).error, /not paired/);
});
