// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Send (sent-center.ts): whom one can send to, what each gets, and why a send
// does not go.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { SentCenter } = require(paths.file('sent-center'));
const { SentFiles } = require(paths.file('sent-files'));
const { NotificationCenter, NotificationStore } = require(paths.file('notification-center'));
const { DESKTOP } = require(paths.file('shared/src/send-model'));

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sent-center-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'sent');
  const db = memoryDatabase();
  const files = new SentFiles({ db, dir });
  const store = new NotificationStore(db, files);
  const [events, shown, told, lists] = [[], [], [], []];
  const center = new NotificationCenter({
    store, emit: (...event) => events.push(event), settings: () => ({ notifyAgents: true, notificationsArchiveDays: 0, notificationsDeleteDays: 0 }),
    about: () => ({ session: '', project: null }), isSeen: () => false, show: (alert, click) => shown.push({ ...alert, click }), close: key => shown.push({ closed: key }),
    alerts: { standing: () => [], read: () => undefined }, openSession: () => false, openList: () => lists.push('opened'), now: () => 5000,
  });
  const devices = [{ id: 'phone', name: 'Phone', takesSent: true }, { id: 'tablet', name: 'Tablet', takesSent: true }, { id: 'old', name: 'Old phone' }];
  const sent = new SentCenter({ files, center: () => center, desktopName: 'Studio', devices: () => devices, online: () => ['phone'], tell: (device, item) => told.push([device, item]) });
  const bring = (owner, name) => files.take(owner, name, { upload: `upload-of-${name}-000000`, offset: 0, size: 1, base64: 'YQ==', last: true }).file;
  return { home, dir, files, store, center, sent, devices, events, shown, told, lists, bring };
}

const boxOf = (h, device) => h.center.page('unread', null, device).items;

test('everyone but the sender can be sent to, and it shows who is there and who is too old', (t) => {
  const { sent } = setup(t);
  const desktop = { id: DESKTOP, name: 'Studio', online: true, ready: true };
  const phone = { id: 'phone', name: 'Phone', online: true, ready: true };
  const tablet = { id: 'tablet', name: 'Tablet', online: false, ready: true };
  const old = { id: 'old', name: 'Old phone', online: false, ready: false };
  assert.deepEqual(sent.targets(DESKTOP), [phone, tablet, old]);
  assert.deepEqual(sent.targets('phone'), [desktop, tablet, old]);
});

test('from a phone to all: each gets a line of its own, and the computer shows it', (t) => {
  const h = setup(t);
  const file = h.bring('phone', 'a.pdf');
  assert.deepEqual(h.sent.send('phone', { to: 'all', text: ' Look at\nthis ', files: [file.id] }), { sent: 2 });
  const [here] = boxOf(h, DESKTOP);
  const [there] = boxOf(h, 'tablet');
  assert.deepEqual([here.kind, here.title, here.body, here.files, here.sessionId, here.lastAt], ['sent', 'From Phone', 'Look at\nthis', [file], '', 5000]);
  assert.notEqual(here.id, there.id);
  assert.deepEqual(h.told, [['tablet', there]]);
  assert.deepEqual([boxOf(h, 'phone'), boxOf(h, 'old')], [[], []]);
  assert.deepEqual([h.shown[0].title, h.shown[0].body, h.shown[0].key], ['From Phone', 'Look at this · a.pdf', `notification:${here.id}`]);
  const one = { unread: 1, read: 0, archived: 0 };
  assert.deepEqual(h.events, [['notifications-changed', { unread: 0, read: 0, archived: 0 }, { [DESKTOP]: one, tablet: one }]]);
});

test('read on one device, it is still to be read on the other', (t) => {
  const h = setup(t);
  h.sent.send('phone', { to: 'all', text: 'Hi', files: [] });
  const [there] = boxOf(h, 'tablet');
  assert.deepEqual(h.center.move([there.id], 'read'), { counts: { unread: 1, read: 0, archived: 0 } }, 'it is not the computer\'s to read');
  assert.deepEqual(h.center.move([there.id], 'read', 'tablet'), { counts: { unread: 0, read: 1, archived: 0 } });
  assert.equal(boxOf(h, DESKTOP).length, 1);
});

test('the system notification opens the list, where it waits to be read', (t) => {
  const h = setup(t);
  h.sent.send('phone', { to: [DESKTOP], text: 'Hi', files: [] });
  h.shown[0].click();
  assert.deepEqual(h.lists, ['opened']);
  const [here] = boxOf(h, DESKTOP);
  h.center.move([here.id], 'read');
  assert.deepEqual(h.shown[1], { closed: `notification:${here.id}` });
});

test('only to the devices chosen, each once', (t) => {
  const h = setup(t);
  assert.deepEqual(h.sent.send('phone', { to: ['tablet', 'tablet'], text: 'Hi', files: [] }), { sent: 1 });
  assert.equal(h.shown.length, 0);
  assert.equal(boxOf(h, 'tablet').length, 1);
});

test('why it does not go', (t) => {
  const h = setup(t);
  const why = outgoing => h.sent.send('phone', { to: 'all', text: 'Hi', files: [], ...outgoing }).error;
  assert.equal(why({ text: ' ' }), 'Write something or add a file');
  assert.equal(why({ to: [] }), 'Choose who to send it to');
  assert.equal(why({ to: ['phone'] }), 'One of these devices is not paired any more', 'nobody sends to themselves');
  assert.equal(why({ to: ['tablet', 'old'] }), 'The app on Old phone has to be updated to receive this');
  assert.equal(why({ files: ['nothing'] }), 'A file did not arrive. Try again.');
  h.devices.splice(0, 2);
  assert.equal(h.sent.send(DESKTOP, { to: 'all', text: 'Hi', files: [] }).error, 'There is no device to send it to');
  assert.deepEqual([h.told, h.events], [[], []]);
});

test('a device removed while it sends has no name any more', (t) => {
  const h = setup(t);
  h.sent.send('gone', { to: [DESKTOP], text: 'Hi', files: [] });
  assert.equal(boxOf(h, DESKTOP)[0].title, 'From a device');
});

test('from this computer, with its files', async (t) => {
  const h = setup(t);
  const source = path.join(h.home, 'a.txt');
  fs.writeFileSync(source, 'hello');
  assert.deepEqual(await h.sent.sendFromHere({ to: 'all', text: '', paths: [source] }), { sent: 2 });
  const [item] = boxOf(h, 'phone');
  assert.deepEqual([item.title, item.files[0].name, item.files[0].size], ['From Studio', 'a.txt', 5]);
  assert.equal(h.shown.length, 0, 'not to itself');
});

test('a send from here that does not go leaves no file', async (t) => {
  const h = setup(t);
  const source = path.join(h.home, 'a.txt');
  fs.writeFileSync(source, 'hello');
  const send = outgoing => h.sent.sendFromHere({ to: 'all', text: '', paths: [source], ...outgoing });
  assert.match((await send({ to: ['nobody'] })).error, /not paired/);
  assert.match((await send({ paths: [source, h.home] })).error, /is not a file/);
  const copyIn = h.files.copyIn.bind(h.files);
  h.files.copyIn = async (...args) => { const file = await copyIn(...args); h.devices.length = 0; return file; };
  assert.match((await send()).error, /not paired/, 'removed while its file was copied');
  assert.deepEqual(fs.readdirSync(h.dir), []);
});
