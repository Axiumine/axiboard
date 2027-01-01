// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Phone access, tunnels and outside apps, on screen with a fake engine.
import { viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/access/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { PREFIX } from '../../src/ui/prefix';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);

const status = { enabled: true, running: true, port: 47100, clients: [{ id: 'd1' }], tunnels: { ngrok: { configured: true, url: 'wss://n.example' }, cloudflare: { configured: false } } };
const devices = [
  { id: 'd1', name: 'Phone', pairedAt: Date.now(), lastSeenAt: Date.now() },
  { id: 'd2', name: 'Tablet', pairedAt: Date.now() },
];
const pairing = { link: 'axiboard://pair?code=1', expiresAt: Date.now() + 600_000, addresses: ['10.0.0.1'], port: 47100, routes: { ngrok: 'wss://n.example' } };

const phoneLink = (computer: Record<string, unknown> = {}) =>
  createFakeLink({}, { computer: { 'remote-access-status': status, 'remote-access-list-devices': devices, 'remote-access-set-enabled': status, 'remote-access-set-port': status, 'remote-access-start-pairing': pairing, 'remote-access-cancel-pairing': true, 'remote-access-revoke-device': [], ...computer } });

test('phone access shows its state and devices, and takes its keys', async () => {
  const link = phoneLink();
  const screen = await renderView(view('access.phone'), {}, link, { width: 100, height: 40 });
  const frame = await screen.frame();
  assert.match(frame, /On, port 47100/);
  assert.match(frame, /Phone/);
  await screen.press('t');
  assert.deepEqual(link.callsOf('remote-access-set-enabled'), [[false]]);
  await screen.press('p');
  await screen.press('return');
  assert.deepEqual(link.callsOf('remote-access-set-port'), [[47100]]);
  await screen.press('x');
  await screen.press('y');
  assert.deepEqual(link.callsOf('remote-access-revoke-device'), [['d1']]);
  await screen.press('i');
  assert.equal(screen.place().viewId, 'access.tunnels');
  await screen.press('o');
  assert.equal(screen.place().viewId, 'access.apps');
  await screen.destroy();
});

test('a port that cannot be is refused, and a dialog left changes nothing', async () => {
  const link = phoneLink();
  const screen = await renderView(view('access.phone'), {}, link);
  await screen.press('p');
  await screen.type('0');
  await screen.press('return');
  assert.match(await screen.frame(), /Choose a port/);
  await screen.press('p', 'escape');
  await screen.press('x', 'n');
  assert.equal(link.callsOf('remote-access-set-port').length, 0);
  assert.equal(link.callsOf('remote-access-revoke-device').length, 0);
  await screen.destroy();
});

test('a pairing code shows as text until it is used or left', async (context) => {
  const link = phoneLink();
  const screen = await renderView(view('access.phone'), {}, link, { width: 140, height: 50 });
  // What React warns of goes there: a view that changes another while it is drawn is one such warning.
  const warned = context.mock.method(console, 'error', () => undefined);
  await screen.press('a');
  const frame = await screen.frame();
  assert.match(frame, /[▀▄█]/);
  assert.match(frame, /expires in/);
  // The link stays to be selected by hand, as a terminal may drop what is sent to its clipboard.
  assert.match(frame, /axiboard:\/\//);
  assert.match(frame, /select\s+it\s+by\s+hand/);
  assert.match(frame, /From the Internet: n\.example/);
  await screen.press('c');
  await screen.press('escape');
  assert.equal(link.callsOf('remote-access-cancel-pairing').length, 1);
  await screen.press('a');
  link.answer('remote-access-list-devices', [...devices, { id: 'd3', name: 'New phone', pairedAt: Date.now() }]);
  await screen.run(() => new Promise((resolve) => setTimeout(resolve, 2300)));
  assert.match(await screen.frame(), /New phone is paired/);
  assert.deepEqual(
    warned.mock.calls.map((call) => call.arguments.join(' ')).filter((said) => said.includes('Cannot update a component')),
    [],
  );
  await screen.destroy();
});

test('a code that cannot be made says why, and off offers no pairing', async () => {
  const link = phoneLink({ 'remote-access-start-pairing': { error: 'Turn remote access on first' } });
  const screen = await renderView(view('access.phone'), {}, link);
  await screen.press('a');
  assert.match(await screen.frame(), /Turn remote access on first/);
  await screen.destroy();
  const off = phoneLink({ 'remote-access-status': { enabled: false }, 'remote-access-list-devices': [] });
  const shown = await renderView(view('access.phone'), {}, off);
  const frame = await shown.frame();
  assert.match(frame, /Off/);
  assert.match(frame, /No devices paired yet/);
  await shown.destroy();
  const failed = phoneLink({ 'remote-access-status': { enabled: true, error: 'no network' } });
  const broken = await renderView(view('access.phone'), {}, failed);
  assert.match(await broken.frame(), /Could not start: no network/);
  await broken.destroy();
});

test('tunnels are set up and removed', async () => {
  const link = createFakeLink({}, { computer: { 'remote-access-status': status, 'remote-access-list-devices': [], 'remote-tunnel-setup': {}, 'remote-tunnel-remove': { error: 'no' } } });
  const screen = await renderView(view('access.tunnels'), {}, link);
  assert.match(await screen.frame(), /Cloudflare/);
  await screen.press('s');
  await screen.type('token');
  await screen.press('return');
  await screen.type('example.com');
  await screen.press('return');
  await screen.type('ax');
  await screen.press('return');
  assert.deepEqual(link.callsOf('remote-tunnel-setup'), [['cloudflare', { apiToken: 'token', domain: 'example.com', name: 'ax' }]]);
  await screen.press('s', 'escape');
  await screen.press('down', 'x');
  await screen.press('y');
  assert.deepEqual(link.callsOf('remote-tunnel-remove'), [['ngrok', {}]]);
  await screen.press('x', 'n');
  await screen.destroy();
});

const apps = {
  isOn: true,
  hasRemoteAccess: true,
  addresses: [{ tunnel: 'ngrok', url: 'https://n.example', isUp: true }],
  clients: [{ id: 'c1', name: 'Claude web', level: 'read', everyProject: true }],
  projects: [{ id: 'p1', name: 'Web' }],
};

const appsLink = (computer: Record<string, unknown> = {}) =>
  createFakeLink(
    {},
    {
      computer: {
        'external-apps-state': apps,
        'external-apps-set-on': apps,
        'external-apps-add': { token: 'axb_new', client: { id: 'c2', name: 'Phone' } },
        'external-apps-update': { ok: true },
        'external-apps-renew': { token: 'axb_renewed', client: { id: 'c1', name: 'Claude web' } },
        'external-apps-remove': { ok: true },
        ...computer,
      },
    },
  );

test('outside apps: switched, added with its token shown once, renewed and removed', async () => {
  const link = appsLink();
  const screen = await renderView(view('access.apps'), {}, link, { width: 120, height: 40 });
  assert.match(await screen.frame(), /On: apps outside Axiboard/);
  await screen.press('t');
  assert.deepEqual(link.callsOf('external-apps-set-on'), [[false]]);
  await screen.press('n');
  await screen.type('Phone');
  await screen.press('return');
  await screen.press('return');
  await screen.press('n');
  await screen.press('return');
  assert.equal(link.callsOf('external-apps-add').length, 1);
  assert.match(await screen.frame(), /axb_new/);
  await screen.press('c');
  await screen.press('escape');
  await screen.press('e');
  await screen.press('return', 'return', 'n', 'return');
  assert.equal(link.callsOf('external-apps-update').length, 1);
  await screen.press('r', 'y');
  assert.match(await screen.frame(), /axb_renewed/);
  await screen.press('escape', 'x', 'y');
  assert.deepEqual(link.callsOf('external-apps-remove'), [['c1']]);
  await screen.destroy();
});

test('outside apps: leaving the questions does nothing', async () => {
  const link = appsLink();
  const screen = await renderView(view('access.apps'), {}, link);
  await screen.press('n', 'escape');
  await screen.press('e', 'escape');
  await screen.press('r', 'n');
  await screen.press('x', 'n');
  assert.equal(link.calls.filter((call) => call.method !== 'external-apps-state').length, 0);
  await screen.destroy();
});

test('outside apps: off, with none, and no address', async () => {
  const link = appsLink({ 'external-apps-state': { isOn: false } });
  const screen = await renderView(view('access.apps'), {}, link, { width: 120 });
  const frame = await screen.frame();
  assert.match(frame, /Off: no app outside Axiboard/);
  assert.match(frame, /No app yet/);
  assert.match(frame, /set up Cloudflare or ngrok/);
  await screen.destroy();
});

test('a window too small for the code says so, above it', async () => {
  const small = await renderView(view('access.phone'), {}, phoneLink(), { width: 100, height: 12 });
  await small.press('a');
  const warned = await small.frame();
  assert.match(warned, /does not fit here \(\d+ columns, \d+ rows\)/);
  // The key that helps is named where it is seen: what says so under the code is not on the screen.
  assert.match(warned, /press\s+ctrl\+]\s+z\s+when\s+the\s+side\s+bar\s+is\s+in\s+sight/);
  await small.destroy();
  const large = await renderView(view('access.phone'), {}, phoneLink(), { width: 140, height: 50 });
  await large.press('a');
  assert.doesNotMatch(await large.frame(), /does not fit here/);
  await large.destroy();
});

test('the keys that give the code the whole screen are those of the prefix and of the zoom as the user set them', async () => {
  const screen = await renderView(view('access.phone'), {}, phoneLink(), { width: 100, height: 12 });
  await screen.run(() => screen.hosts.stores.preferences.set(PREFIX, 'ctrl+a'));
  await screen.press('a');
  const frame = await screen.frame();
  assert.match(frame, /press\s+ctrl\+a\s+z\s+when/);
  assert.doesNotMatch(frame, /ctrl\+\]/);
  await screen.destroy();
});
