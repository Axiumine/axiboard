// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first steps by themselves: at the first start only, once, and closed by going anywhere else.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useStore } from '../../../src/ui/store';
import { FirstStepsFront } from '../../../src/views/first-steps/front';
import { createFakeLink, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import { createHosts, renderInShell, type Hosts } from '../../support/render-view';

function Fronted({ hosts }: Readonly<{ hosts: Hosts }>) {
  const { top } = useStore(hosts.navigation.places);
  return <FirstStepsFront target={top.target} />;
}

const engine = (computer: NonNullable<FakeLinkOptions['computer']>): FakeLink => createFakeLink({}, { computer });

async function start(t: TestContext, link: FakeLink) {
  const hosts = createHosts(link, 'sessions.start', {});
  const screen = await renderInShell(<Fronted hosts={hosts} />, hosts);
  t.after(screen.destroy);
  return screen;
}

test('a new install is shown them, and going elsewhere closes them', async (t) => {
  const link = engine({ 'get-first-steps': 'all', 'end-first-steps': null });
  const screen = await start(t, link);
  assert.deepEqual(screen.place(), { viewId: 'first-steps.steps', target: { focusOn: { first: 'start' } } });
  assert.deepEqual(link.callsOf('end-first-steps'), []);
  await screen.run(() => screen.hosts.navigation.jump('sessions.list', {}));
  assert.equal(link.callsOf('end-first-steps').length, 1);
  await screen.run(() => screen.hosts.navigation.jump('sessions.start', {}));
  assert.equal(link.callsOf('end-first-steps').length, 1);
});

test('an engine that cannot note the end changes nothing on screen', async (t) => {
  const link = engine({
    'get-first-steps': 'all',
    'end-first-steps': () => Promise.reject(new Error('read-only')),
  });
  const screen = await start(t, link);
  await screen.run(() => screen.hosts.navigation.jump('sessions.list', {}));
  assert.equal(screen.place().viewId, 'sessions.list');
});

for (const [name, answer] of [
  ['who has seen them', null],
  ['an install from before, which has only the voice new to it', 'voice'],
  ['an engine that does not say', () => Promise.reject(new Error('no'))],
] as const) {
  test(`nothing is shown to ${name}`, async (t) => {
    const screen = await start(t, engine({ 'get-first-steps': answer }));
    assert.equal(screen.place().viewId, 'sessions.start');
  });
}

test('a second window never opens them', async (t) => {
  const link = { ...engine({ 'get-first-steps': 'all' }), second: true };
  await start(t, link);
  assert.deepEqual(link.callsOf('get-first-steps'), []);
});
