// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// list_devices and send_to_devices (manage/device-tools.ts): an agent sends the
// user text and files, to the devices it names. A session sends any file, from
// its folder or absolute; an app outside Axiboard (external/client-files.ts)
// only those in the projects it sees. sent-center.test.js has the send itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');
const { APP, addSession, createManageApp, createWorld } = require('../testing/manage-app');
const { createExternalApp } = require('../testing/external-app');

const { TOOLS } = require(srcPaths.file('session-control-tools'));
const { createDeviceTools } = require(srcPaths.file('src/main/manage/device-tools'));
const { ABSENT_APP } = require(srcPaths.file('session-control-guards'));

const PHONE = { id: 'p1', name: 'Phone', online: true, ready: true };
const TABLET = { id: 't1', name: 'Tablet', online: false, ready: true };
const OLD = { id: 'o1', name: 'Old phone', online: false, ready: false };

function worldWith(...devices) {
  const world = createWorld();
  world.devices = devices;
  return world;
}

/** What was sent, without who sent it. */
const outgoing = (world) => world.sends.map(([, sent]) => sent);

test('an agent sees the devices, who is there and whose app is too old', async () => {
  const { use } = createManageApp(worldWith(PHONE, TABLET, OLD));
  assert.deepEqual(await use('list_devices'), [PHONE, TABLET, OLD]);
});

test('it sends to the devices it names, by name or by id, each once', async () => {
  const world = worldWith(PHONE, TABLET, OLD);
  const { use } = createManageApp(world);
  assert.deepEqual(await use('send_to_devices', { to: ['phone'], text: 'Look' }), { sentTo: ['Phone'] });
  assert.deepEqual(await use('send_to_devices', { to: [' Tablet ', 't1', 'p1'], text: 'Look' }), { sentTo: ['Tablet', 'Phone'], offline: ['Tablet'] });
  assert.deepEqual(world.sends, [
    ['lead', { to: ['p1'], text: 'Look', paths: [] }],
    ['lead', { to: ['t1', 'p1'], text: 'Look', paths: [] }],
  ]);
});

test('"all" is every device that can receive', async () => {
  const world = worldWith(PHONE, TABLET, OLD);
  const { use, refused } = createManageApp(world);
  assert.deepEqual(await use('send_to_devices', { to: ['All'], text: 'Look' }), { sentTo: ['Phone', 'Tablet'], offline: ['Tablet'] });
  world.devices = [OLD];
  assert.equal(await refused('send_to_devices', { to: ['all'], text: 'Look' }), 'No device of the user can receive this: the app on them has to be updated.');
});

test('a device that is not there, or is not the only one with its name, is not guessed', async () => {
  const world = worldWith(PHONE, TABLET, { ...PHONE, id: 'p2', name: 'phone' });
  const { refused, use } = createManageApp(world);
  assert.equal(await refused('send_to_devices', { to: ['Watch'], text: 'Look' }), 'There is no device "Watch". The devices are: Phone, Tablet, phone.');
  assert.equal(await refused('send_to_devices', { to: ['Phone'], text: 'Look' }), 'More than one device is called "Phone": give the id that list_devices has.');
  assert.deepEqual(world.sends, []);
  assert.deepEqual(await use('send_to_devices', { to: ['p2'], text: 'Look' }), { sentTo: ['phone'] });
  world.devices = [];
  assert.equal(await refused('send_to_devices', { to: ['all'], text: 'Look' }), 'The user has no other device paired with Axiboard.');
});

test("a session's files are from its folder, from the home folder or absolute, each once", async () => {
  const world = worldWith(PHONE);
  const { use } = createManageApp(world);
  await use('send_to_devices', { to: ['Phone'], files: ['out/a.pdf', '/tmp/b.png', path.join(APP, 'out/a.pdf'), '~/c.txt'] });
  assert.deepEqual(outgoing(world), [{ to: ['p1'], text: '', paths: [path.resolve(APP, 'out/a.pdf'), path.resolve('/tmp/b.png'), path.join(os.homedir(), 'c.txt')] }]);
});

test('a session without a folder gives full paths', async () => {
  const sent = [];
  const devices = {
    targets: () => [PHONE],
    send: async (...args) => {
      sent.push(args);
      return { sent: 1 };
    },
  };
  const send = (files) => createDeviceTools({ app: { devices }, reads: { rowOf: () => ({ projectPath: null }) } }).send_to_devices({ id: 's1' }, { to: ['p1'], files });
  assert.throws(() => send(['a.pdf']), /This session has no folder: give full paths\./);
  assert.deepEqual(await send(['/tmp/x/../b.png']), { sentTo: ['Phone'] });
  assert.deepEqual(sent, [['s1', { to: ['p1'], text: '', paths: [path.normalize('/tmp/b.png')] }]]);
});

test('the agent hears why it did not go', async () => {
  const world = worldWith(PHONE);
  world.sendAnswer = { error: 'a.pdf is larger than 500 MB' };
  const { refused } = createManageApp(world);
  assert.equal(await refused('send_to_devices', { to: ['Phone'], files: ['a.pdf'] }), 'a.pdf is larger than 500 MB');
});

test('the arguments have the limits of Send', async () => {
  const world = worldWith(PHONE);
  const { refused } = createManageApp(world);
  assert.equal(await refused('send_to_devices', { text: 'Look' }), '"to" must be a list of 1 to 50 devices, each by its name or id from list_devices, or ["all"].');
  assert.equal(await refused('send_to_devices', { to: [], text: 'Look' }), '"to" must be a list of 1 to 50 devices, each by its name or id from list_devices, or ["all"].');
  assert.equal(await refused('send_to_devices', { to: ['Phone'], text: 'x'.repeat(10_001) }), '"text" must be text of 0 to 10000 characters.');
  assert.equal(await refused('send_to_devices', { to: ['Phone'], files: Array.from({ length: 21 }, (_, i) => `${i}.txt`) }), '"files" must be a list of 1 to 20 paths, each of 1 to 4096 characters.');
  assert.deepEqual(world.sends, []);
});

test('send_message keeps its own words for "to"', () => {
  assert.equal(TOOLS.find(({ name }) => name === 'send_message').inputSchema.properties.to.type, 'string');
});

test('a control without the app has no devices to send to', () => {
  assert.throws(() => ABSENT_APP.devices.targets(), /not connected/);
});

// --- Apps outside Axiboard ---

/** Projects in real folders: "App", which the app sees, with "Hidden" inside it, which it does not; and a file out of both. */
function realProjects(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-devices-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const app = path.join(home, 'app');
  const hidden = path.join(app, 'hidden');
  fs.mkdirSync(hidden, { recursive: true });
  for (const file of [path.join(app, 'a.pdf'), path.join(hidden, 'h.txt'), path.join(home, 'secret.txt')]) fs.writeFileSync(file, 'x');
  fs.symlinkSync(path.join(home, 'secret.txt'), path.join(app, 'link.txt'));
  fs.symlinkSync(app, path.join(home, 'alias'));
  const world = worldWith(PHONE, TABLET);
  world.projects = [
    { id: 'app', name: 'App', root: path.join(home, 'alias'), status: 'active' },
    { id: 'shop', name: 'Hidden', root: hidden, status: 'active' },
  ];
  world.folders = { app: [{ path: path.join(home, 'gone'), mode: 'in-place' }] };
  addSession(world, 'inside', { folder: app });
  return { home, app, hidden, world, external: createExternalApp({}, { world }) };
}

test('an app outside sends text to the devices it names', async () => {
  const world = worldWith(PHONE, TABLET);
  const app = createExternalApp({}, { world });
  assert.deepEqual(await app.use('list_devices'), [PHONE, TABLET]);
  assert.deepEqual(await app.use('send_to_devices', { to: ['Tablet'], text: 'Look' }), { sentTo: ['Tablet'], offline: ['Tablet'] });
  assert.deepEqual(world.sends, [[`client:${app.client.id}`, { to: ['t1'], text: 'Look', paths: [] }]]);
});

test('and files of the projects it sees, by where they really are', async (t) => {
  const { home, app, world, external } = realProjects(t);
  const real = fs.realpathSync.native(path.join(app, 'a.pdf'));
  await external.use('send_to_devices', { to: ['Phone'], files: [path.join(app, 'a.pdf'), path.join(home, 'alias', 'a.pdf')] });
  assert.deepEqual(outgoing(world), [{ to: ['p1'], text: '', paths: [real] }]);
});

test('no other file, and the answer does not tell whether it is there', async (t) => {
  const { home, app, hidden, world, external } = realProjects(t);
  const others = [path.join(home, 'secret.txt'), path.join(app, 'link.txt'), path.join(hidden, 'h.txt'), path.join(app, 'missing.pdf'), path.join(home, 'nothing.txt'), path.join(app, '..', 'secret.txt'), 'a.pdf', '~/a.pdf'];
  for (const file of others) {
    assert.equal(await external.refused('send_to_devices', { to: ['Phone'], text: 'Look', files: [path.join(app, 'a.pdf'), file] }), `There is no file ${JSON.stringify(file)} in the projects you may see. Give its absolute path: list_projects has the folders.`, file);
  }
  assert.deepEqual(world.sends, []);
  external.change({ everyProject: true, projectIds: [] });
  await external.use('send_to_devices', { to: ['Phone'], files: [path.join(hidden, 'h.txt')] });
  assert.equal(world.sends.length, 1);
});

test('only an app that may start sessions sends, or learns the names of the devices', async () => {
  for (const level of ['read', 'plan']) {
    const app = createExternalApp({ level }, { world: worldWith(PHONE) });
    assert.equal(await app.refused('list_devices'), 'Unknown tool: list_devices.');
    assert.equal(await app.refused('send_to_devices', { to: ['Phone'], text: 'Look' }), 'Unknown tool: send_to_devices.');
  }
});
