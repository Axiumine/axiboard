// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star: due after an hour of use, asked of GitHub only then, put away by its two buttons.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { useOfferedCommands } from '../../../src/ui/command-registry';
import { useStore } from '../../../src/ui/store';
import { useWaiting } from '../../../src/ui/waiting';
import { SupportFront } from '../../../src/views/support/front';
import { STAR_BOX, STAR_STEP_MS } from '../../../src/views/support/use-star';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { assertInOrder } from '../../support/in-order';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const HOUR = 60 * STAR_STEP_MS;

/** The box where the side bar would draw it, and the commands offered for it. */
function Foot(): ReactNode {
  const foot = useStore(useWaiting().foot);
  const commands = useOfferedCommands();
  return (
    <box flexDirection="column" width={40}>
      {foot}
      <text>{commands.map(({ id }) => id).join(',')}</text>
    </box>
  );
}

interface Shown extends Rendered {
  /** `minutes` more go by. */
  readonly minutes: (minutes: number) => Promise<void>;
  /** Runs a command of the palette. */
  readonly command: (id: string) => Promise<void>;
  readonly used: () => number;
}

async function open(t: TestContext, link: FakeLink, used = HOUR - STAR_STEP_MS): Promise<Shown> {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const hosts = createHosts(link, 'sessions.start', {});
  hosts.stores.preferences.set(STAR_BOX, { usageMs: used, hiddenUntil: 0, settled: false });
  const screen = await renderInShell(
    <>
      <SupportFront />
      <Foot />
    </>,
    hosts,
  );
  t.after(screen.destroy);
  return {
    ...screen,
    minutes: async (minutes) => {
      for (let minute = 0; minute < minutes; minute += 1) await screen.run(() => t.mock.timers.tick(STAR_STEP_MS));
    },
    command: async (id) => {
      const offered = hosts.stores.commands.offered.get().flat();
      await screen.run(() => offered.find((one) => one.id === id)?.run());
    },
    used: () => hosts.stores.preferences.get(STAR_BOX).usageMs,
  };
}

const engine = (star: unknown): FakeLink => createFakeLink({}, { computer: { 'get-github-star': star } });

const BOX = /Enjoying Axiboard\?[\s\S]*A star on GitHub helps others find it\.[\s\S]*Star on GitHub/;

test('after an hour of use GitHub is asked once, and the box shows', async (t) => {
  const link = engine('not-starred');
  const screen = await open(t, link, HOUR - 2 * STAR_STEP_MS);
  await screen.minutes(1);
  assert.deepEqual(link.callsOf('get-github-star'), []);
  await screen.minutes(2);
  assert.equal(link.callsOf('get-github-star').length, 1);
  const frame = await screen.frame();
  assert.match(frame, BOX);
  assert.match(frame, /github\.com\/Axiumine\/axiboard/);
  assert.match(frame, /star-axiboard,close-star-box/);
});

test('a terminal that lost the focus is no time of use', async (t) => {
  const screen = await open(t, engine('not-starred'), 0);
  await screen.run(() => screen.setup.renderer.emit('blur'));
  await screen.minutes(2);
  assert.equal(screen.used(), 0);
  await screen.run(() => screen.setup.renderer.emit('focus'));
  await screen.minutes(1);
  assert.equal(screen.used(), STAR_STEP_MS);
});

test('a second window counts nothing', async (t) => {
  const link = { ...engine('not-starred'), second: true };
  const screen = await open(t, link);
  await screen.minutes(1);
  assert.equal(screen.used(), HOUR - STAR_STEP_MS);
});

test('the × puts it away for a month', async (t) => {
  const screen = await open(t, engine('not-starred'));
  await screen.minutes(1);
  await screen.click('×');
  assert.doesNotMatch(await screen.frame(), BOX);
  await screen.minutes(2);
  assert.doesNotMatch(await screen.frame(), /star-axiboard/);
});

test('the command closes it too', async (t) => {
  const screen = await open(t, engine('not-starred'));
  await screen.minutes(1);
  await screen.command('close-star-box');
  assert.doesNotMatch(await screen.frame(), BOX);
});

test('asking for the star shows the address, and a yes copies it and puts the box away', async (t) => {
  const screen = await open(t, engine('not-starred'));
  await screen.minutes(1);
  await screen.click('★ Star on GitHub');
  // The dialog wraps its sentence.
  assertInOrder(await screen.frame(), 'Open this address', 'in a browser:', 'https://github.com/Axiumine/axiboard');
  await screen.press('n');
  assert.match(await screen.frame(), BOX);
  await screen.command('star-axiboard');
  await screen.press('y');
  assert.match(await screen.frame(), /Sent to the clipboard|cannot copy/);
  assert.doesNotMatch(await screen.frame(), BOX);
});

test('with no account to tell, asking for it once is the last time', async (t) => {
  const screen = await open(t, engine('no-account'));
  await screen.minutes(1);
  await screen.command('star-axiboard');
  await screen.press('y');
  assert.equal(screen.hosts.stores.preferences.get(STAR_BOX).settled, true);
});

test('a star that is there settles it', async (t) => {
  const screen = await open(t, engine('starred'));
  await screen.minutes(1);
  assert.equal(screen.hosts.stores.preferences.get(STAR_BOX).settled, true);
  assert.doesNotMatch(await screen.frame(), BOX);
});

test('an account GitHub does not answer for is asked again after an hour', async (t) => {
  const link = engine(() => Promise.reject(new Error('offline')));
  const screen = await open(t, link);
  await screen.minutes(1);
  await screen.minutes(2);
  assert.equal(link.callsOf('get-github-star').length, 1);
  await screen.minutes(60);
  assert.equal(link.callsOf('get-github-star').length, 2);
});

test('while GitHub has not answered it is not asked twice', async (t) => {
  const link = engine(() => new Promise(() => undefined));
  const screen = await open(t, link);
  await screen.minutes(3);
  assert.equal(link.callsOf('get-github-star').length, 1);
});
