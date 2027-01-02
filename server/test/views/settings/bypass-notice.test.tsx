// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notice that Claude runs in Bypass mode, under the side bar: who is told, and what its two buttons do.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { App, createAppHosts } from '../../../src/ui/app';
import { useOfferedCommands } from '../../../src/ui/command-registry';
import type { ViewDefinition } from '../../../src/ui/contract';
import { useStore } from '../../../src/ui/store';
import { useWaiting } from '../../../src/ui/waiting';
import { BypassNoticeFront } from '../../../src/views/settings/bypass-notice';
import { createDemoLink } from '../../support/demo-data';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { draw } from '../../support/harness';
import { assertInOrder } from '../../support/in-order';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

/** The notice where the side bar would draw it, and the commands offered for it. */
function Foot(): ReactNode {
  const notice = useStore(useWaiting().notice);
  const commands = useOfferedCommands();
  return (
    <box flexDirection="column" width={40}>
      {notice}
      <text>{commands.map(({ id }) => id).join(',')}</text>
    </box>
  );
}

const engine = (due: unknown, end: unknown = null): FakeLink => createFakeLink({}, { computer: { 'get-bypass-notice': due, 'end-bypass-notice': end } });

async function open(t: TestContext, link: FakeLink) {
  const hosts = createHosts(link, 'sessions.start', {});
  const screen = await renderInShell(
    <>
      <BypassNoticeFront />
      <Foot />
    </>,
    hosts,
  );
  t.after(screen.destroy);
  const command = async (id: string): Promise<void> => {
    const offered = hosts.stores.commands.offered.get().flat();
    await screen.run(() => offered.find((one) => one.id === id)?.run());
  };
  return { ...screen, command };
}

const isShown = async (screen: Rendered): Promise<boolean> => (await screen.frame()).includes('Claude runs in Bypass mode');

test('an install in Bypass is told so, and keeping the mode puts the notice away', async (t) => {
  const link = engine(true);
  const screen = await open(t, link);
  assertInOrder(await screen.frame(), 'Claude runs in Bypass mode', 'It runs every command', 'Nothing has', 'changed.', '[Keep Bypass]', '[Review…]', 'Keyboard: ctrl+] space,', 'then type', 'Bypass.', 'keep-bypass,review-bypass');
  // The box says what presses its buttons: the keyboard does not reach them there.
  await screen.click('[Keep Bypass]');
  assert.equal(await isShown(screen), false);
  assert.equal(link.callsOf('end-bypass-notice').length, 1);
  assert.doesNotMatch(await screen.frame(), /keep-bypass/);
});

test('the command keeps it too, also when the computer cannot note it', async (t) => {
  const screen = await open(
    t,
    engine(true, () => Promise.reject(new Error('read-only'))),
  );
  await screen.command('keep-bypass');
  assert.equal(await isShown(screen), false);
});

test('Review opens the settings of the CLIs on the permission mode, and a change of it is read again', async (t) => {
  const link = engine(true);
  const screen = await open(t, link);
  const review = { viewId: 'settings.settings', target: { focusOn: { tab: 'agents', row: 'permissionMode' } } };
  await screen.click('[Review…]');
  assert.deepEqual(screen.place(), review);
  await screen.run(() => screen.hosts.navigation.navigation.open('sessions.list', {}));
  await screen.command('review-bypass');
  assert.deepEqual(screen.place(), review);
  assert.equal(await isShown(screen), true);
  link.answer('get-bypass-notice', false);
  await screen.run(() => link.emit('global-settings-changed', { changed: ['permissionMode'] }));
  assert.equal(await isShown(screen), false);
});

for (const [name, due] of [
  ['who is not in Bypass, or has answered', false],
  ['an engine that does not say', () => Promise.reject(new Error('no'))],
] as const) {
  test(`nothing is said to ${name}`, async (t) => {
    const screen = await open(t, engine(due));
    assert.equal(await isShown(screen), false);
    assert.doesNotMatch(await screen.frame(), /bypass/);
  });
}

test('it stands under the side bar', async () => {
  const views: ViewDefinition[] = [{ id: 'alerts.questions', title: 'Alerts', scope: 'app', component: () => <text>body</text>, front: BypassNoticeFront }];
  const link = createDemoLink();
  link.answer('get-bypass-notice', true);
  const screen = await draw(<App link={link} views={views} hosts={createAppHosts(views)} quit={() => undefined} />, { width: 120, height: 40 });
  assertInOrder(await screen.frame(), 'harbor-app', 'Claude runs in Bypass mode', '[Keep Bypass]');
  await screen.destroy();
});
