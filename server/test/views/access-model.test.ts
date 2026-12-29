// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and the shapes of phone access, tunnels and the apps outside Axiboard.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appsOf, connectLines, describeClient, levelLabel, missingAddress, newClientOf } from '../../src/views/access/apps-model';
import { qrLines } from '../../src/views/access/qr';
import { connectedIds, countdown, describeAccess, deviceDetail, devicesOf, pairingOf, portOf, refusal, statusOf, tunnelState, TUNNELS } from '../../src/views/access/remote-model';
import { askSpec, NEW_APP } from '../../src/views/access/app-form';
import { fakeDialogs } from './support/fakes';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const base = statusOf({ enabled: true, running: true, port: 47100, clients: [{ id: 'd1' }], tunnels: {} });

test('a QR code is drawn with two modules to a line, inside a light margin', () => {
  const lines = qrLines('axiboard://pair', 2);
  assert.ok(lines.length > 10);
  assert.equal(new Set(lines.map((line) => line.length)).size, 1);
  assert.equal(lines[0], ' '.repeat(lines[0]?.length ?? 0));
  assert.match(lines.join(''), /[█▀▄]/);
  assert.equal(qrLines('x', 0)[0]?.length, 21);
});

test('the status is read field by field, whatever came', () => {
  assert.deepEqual(statusOf(null), { enabled: false, running: false, port: null, error: null, clients: [], paired: 0, tunnels: {} });
  const read = statusOf({ error: 'x', paired: 2, tunnels: { ngrok: { configured: true, running: true, url: 'wss://a', error: 'e', hostname: 'h' }, cloudflare: { url: 1 } } });
  assert.equal(read.error, 'x');
  assert.deepEqual(read.tunnels?.['ngrok'], { configured: true, running: true, url: 'wss://a', error: 'e', hostname: 'h' });
  assert.deepEqual(read.tunnels['cloudflare'], { configured: false, running: false });
});

test('what the access is doing, in words', () => {
  assert.equal(describeAccess(base), 'On, port 47100, 1 device connected');
  assert.equal(describeAccess({ ...base, clients: [{ id: 'a' }, { id: 'b' }, { id: 'a' }] }), 'On, port 47100, 2 devices connected');
  assert.equal(describeAccess({ ...base, clients: [] }), 'On, port 47100');
  assert.equal(describeAccess({ ...base, enabled: false }), 'Off');
  assert.equal(describeAccess({ ...base, running: false }), 'Off');
  assert.equal(describeAccess({ ...base, running: false, error: 'port 47100 is already in use' }), 'waiting: port 47100 is already in use, trying again every few seconds');
  assert.equal(describeAccess({ ...base, running: false, error: 'no network' }), 'Could not start: no network');
  assert.deepEqual([...connectedIds(base)], ['d1']);
});

test('a tunnel says what it is doing', () => {
  const state = (tunnel: object, enabled = true) => tunnelState({ ...base, enabled, tunnels: { ngrok: tunnel } }, 'ngrok').text;
  assert.equal(tunnelState(base, 'ngrok').text, 'Not set up');
  assert.equal(state({ configured: true, error: 'bad token' }), 'bad token');
  assert.equal(state({ configured: true, url: 'wss://a.example' }), 'a.example');
  assert.equal(state({ configured: true, running: true }), 'Connecting…');
  assert.equal(state({ configured: true }), 'Not running');
  assert.equal(state({ configured: true }, false), 'Runs while access is on');
});

test('devices, pairing codes, ports and countdowns', () => {
  const devices = devicesOf([{ id: 'a', name: 'Phone', pairedAt: NOW - 3 * 86_400_000, lastSeenAt: NOW - 300_000 }, { id: 'b', name: 'Tablet', pairedAt: NOW }, 'x']);
  assert.equal(devices.length, 3);
  const [phone, tablet] = devices;
  assert.ok(phone && tablet);
  assert.equal(deviceDetail(phone, false, NOW), 'paired 3d ago, last seen 5m ago');
  assert.equal(deviceDetail(phone, true, NOW), 'paired 3d ago, now');
  assert.equal(deviceDetail(tablet, false, NOW), 'paired just now, never connected');
  assert.equal(devicesOf(null).length, 0);
  assert.equal(refusal({ error: 'no' }), 'no');
  assert.equal(refusal({ error: '' }), null);
  assert.equal(refusal(null), null);
  assert.equal(pairingOf({ error: 'Turn remote access on first' }, new Set()), 'Turn remote access on first');
  assert.equal(pairingOf({}, new Set()), 'The computer gave no pairing link');
  const pairing = pairingOf({ link: 'axiboard://x', expiresAt: NOW, addresses: ['10.0.0.1', 2], port: 1, routes: { ngrok: 'wss://n.example', other: 4 } }, new Set(['a']));
  assert.ok(typeof pairing !== 'string');
  assert.deepEqual(pairing.addresses, ['10.0.0.1']);
  assert.deepEqual(pairing.routes, ['n.example', '']);
  assert.equal(portOf(' 47100 '), 47100);
  for (const bad of ['', '80', '70000', '1.5', 'x']) assert.equal(portOf(bad), 'Choose a port between 1024 and 65535');
  assert.equal(countdown(NOW + 65_000, NOW), '1:05');
  assert.equal(countdown(NOW - 1, NOW), '0:00');
  assert.equal(TUNNELS.length, 2);
});

test('the apps outside Axiboard are read, and each is described', () => {
  const state = appsOf({
    isOn: true,
    hasRemoteAccess: true,
    addresses: [
      { tunnel: 'ngrok', url: 'https://n', isUp: true },
      { tunnel: 'other', url: 'https://c' },
    ],
    clients: [
      { id: 'c1', name: 'A', level: 'plan', readsContent: true, everyProject: false, projectIds: ['p'], createdAt: 1, lastUsedAt: NOW },
      { id: 'c2', name: 'B', level: 'nonsense', everyProject: true },
    ],
    projects: [{ id: 'p', name: 'Web' }],
  });
  assert.equal(state.addresses[1]?.tunnel, 'cloudflare');
  const [first, second] = state.clients;
  assert.ok(first && second);
  assert.equal(describeClient(first, NOW), 'Read and plan · reads what was said · 1 project · last used just now');
  assert.equal(describeClient(second, NOW), 'Read · every project · never used');
  assert.equal(describeClient({ ...second, everyProject: false, projectIds: [] }, NOW), 'Read · 0 projects · never used');
  assert.equal(levelLabel('start'), 'Read, plan and start');
  assert.equal(levelLabel('x'), 'x');
  assert.deepEqual(appsOf(null).clients, []);
});

test('what is missing before an app has an address', () => {
  const state = appsOf({ addresses: [], hasRemoteAccess: true });
  assert.match(missingAddress(state), /set up Cloudflare or ngrok/);
  const address = { tunnel: 'ngrok' as const, url: 'https://n', isUp: false };
  assert.match(missingAddress({ ...state, addresses: [address], hasRemoteAccess: false }), /Phone access is off/);
  assert.equal(missingAddress({ ...state, addresses: [address] }), '');
});

test('a new token is shown with how to connect', () => {
  assert.equal(newClientOf({ ok: true }), null);
  assert.equal(newClientOf({ token: '' }), null);
  const made = newClientOf({ token: 'axb_1', client: { id: 'c', name: 'Claude web' } });
  assert.ok(made);
  const none = connectLines(made, []);
  assert.ok(none.includes('Bearer axb_1'));
  assert.ok(none.some((line) => line.startsWith('There is no address yet')));
  const down = connectLines(made, [{ tunnel: 'ngrok', url: 'https://down', isUp: false }]);
  assert.ok(down.includes('https://down'));
  const up = connectLines(made, [
    { tunnel: 'ngrok', url: 'https://down', isUp: false },
    { tunnel: 'cloudflare', url: 'https://up', isUp: true },
  ]);
  assert.ok(up.some((line) => line.includes('claude mcp add --transport http my-axiboard https://up')));
});

const projects = [
  { id: 'p1', name: 'One' },
  { id: 'p2', name: 'Two' },
];

test('an app is asked one thing after another, with its projects ticked', async () => {
  const dialogs = fakeDialogs(' My app ', 'start', true, 'p:p1', 'p:p2', 'p:p1', 'every', 'every', 'done');
  const spec = await askSpec(dialogs, NEW_APP, projects);
  assert.deepEqual(spec, { name: 'My app', level: 'start', readsContent: true, everyProject: false, projectIds: ['p2'] });
  assert.equal(dialogs.asked[0]?.title, 'Add an app');
  const edit = fakeDialogs('My app', 'read', false, 'done');
  assert.ok(await askSpec(edit, { ...NEW_APP, name: 'My app', everyProject: true }, projects));
  assert.equal(edit.asked[0]?.title, 'Edit the app');
});

test('leaving any question leaves the app', async () => {
  assert.equal(await askSpec(fakeDialogs(), NEW_APP, projects), null);
  assert.equal(await askSpec(fakeDialogs('n'), NEW_APP, projects), null);
  assert.equal(await askSpec(fakeDialogs('n', 'read', false), NEW_APP, projects), null);
});
