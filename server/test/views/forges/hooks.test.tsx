// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hooks the forge views share (src/views/forges/hooks.ts).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useState, type ReactNode } from 'react';
import { useChange, useEvery, usePages, type Change, type Changed, type Pages } from '../../../src/views/forges/hooks';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { List } from '../../../src/ui/list';

async function show(t: TestContext, node: ReactNode): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(createFakeLink(), 'test', {}), { width: 60, height: 6 });
  t.after(() => screen.destroy());
  return screen;
}

test('pages open over one another, swap, and go back with escape as far as the first', async (t) => {
  const seen: { pages?: Pages<string> } = {};
  function Probe() {
    seen.pages = usePages<string>(() => ['list'], true);
    return <text>{`at ${seen.pages.stack.join(' > ')}`}</text>;
  }
  const screen = await show(t, <Probe />);
  await screen.run(() => seen.pages?.back());
  assert.match(await screen.frame(), /at list/);
  assert.deepEqual(screen.hints(), []);
  await screen.run(() => seen.pages?.open('issue'));
  assert.match(await screen.frame(), /at list > issue/);
  assert.deepEqual(screen.hints(), [{ keys: 'esc', label: 'back' }]);
  await screen.run(() => seen.pages?.swap('other'));
  assert.match(await screen.frame(), /at list > other/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), />/);
});

interface ChangeProbeProps {
  readonly after?: (() => void) | undefined;
  readonly seen: { change?: Change };
}

function ChangeProbe({ after, seen }: ChangeProbeProps) {
  seen.change = useChange(after);
  return <text>{seen.change.busy ? 'busy' : 'idle'}</text>;
}

async function sent(screen: Rendered, change: Change | undefined, run: () => Promise<Changed>): Promise<boolean | undefined> {
  const held: { done?: boolean | undefined } = {};
  await screen.run(async () => {
    held.done = await change?.send(run, 'Done.', 'It failed.');
  });
  return held.done;
}

test('a change says what the forge said, or the words given, and runs what comes after', async (t) => {
  const seen: { change?: Change } = {};
  let after = 0;
  const screen = await show(t, <ChangeProbe seen={seen} after={() => (after += 1)} />);
  const said = () => screen.hosts.dialogs.notice.get();
  assert.equal(await sent(screen, seen.change, () => Promise.resolve({ ok: true, message: 'Merged.' })), true);
  assert.deepEqual(said(), { text: 'Merged.', kind: 'info' });
  assert.equal(await sent(screen, seen.change, () => Promise.resolve({})), true);
  assert.deepEqual(said(), { text: 'Done.', kind: 'info' });
  assert.equal(await sent(screen, seen.change, () => Promise.resolve({ ok: false, error: 'No right.' })), false);
  assert.deepEqual(said(), { text: 'No right.', kind: 'error' });
  assert.equal(await sent(screen, seen.change, () => Promise.resolve({ ok: false })), false);
  assert.deepEqual(said(), { text: 'It failed.', kind: 'error' });
  assert.equal(await sent(screen, seen.change, () => Promise.resolve({ error: 'Signed out.' })), false);
  assert.equal(await sent(screen, seen.change, () => Promise.reject(new Error('Gone.'))), false);
  assert.deepEqual(said(), { text: 'Gone.', kind: 'error' });
  assert.equal(after, 6);
});

test('while a change is on its way no other is sent, and nothing has to come after', async (t) => {
  const seen: { change?: Change } = {};
  const screen = await show(t, <ChangeProbe seen={seen} />);
  const waiting: { release?: (answer: Changed) => void } = {};
  const slow = (): Promise<Changed> =>
    new Promise((resolve) => {
      waiting.release = resolve;
    });
  const held: { first?: Promise<boolean> | undefined } = {};
  await screen.run(() => {
    held.first = seen.change?.send(slow, 'Done.', 'It failed.');
  });
  assert.match(await screen.frame(), /busy/);
  let asked = false;
  const second = await sent(screen, seen.change, () => {
    asked = true;
    return Promise.resolve({});
  });
  assert.equal(second, false);
  assert.equal(asked, false);
  await screen.run(() => waiting.release?.({ ok: true }));
  assert.equal(await held.first, true);
  assert.match(await screen.frame(), /idle/);
});

test('useEvery calls while there is a time, and no more once there is none', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let ran = 0;
  const seen: { every?: (ms: number | false) => void } = {};
  function Probe() {
    const [ms, setMs] = useState<number | false>(false);
    seen.every = setMs;
    useEvery(ms, () => (ran += 1));
    return <text>every</text>;
  }
  const screen = await show(t, <Probe />);
  t.mock.timers.tick(1000);
  assert.equal(ran, 0);
  await screen.run(() => seen.every?.(100));
  t.mock.timers.tick(250);
  assert.equal(ran, 2);
  await screen.run(() => seen.every?.(false));
  t.mock.timers.tick(500);
  assert.equal(ran, 2);
});

test('a filtered list keeps its page on the Escape that clears the filter', async (t) => {
  function Probe() {
    const pages = usePages<string>(() => ['list', 'detail'], true);
    return (
      <box flexDirection="column">
        <text>{`at ${pages.stack.join(' > ')}`}</text>
        <List items={['one', 'two']} keyOf={(item) => item} row={(item) => ({ title: item })} focused filterable />
      </box>
    );
  }
  const screen = await show(t, <Probe />);
  await screen.press('/');
  await screen.type('tw');
  await screen.press('escape');
  assert.match(await screen.frame(), /at list > detail/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), />/);
});

test('before a text is asked for, a change on its way is said', async (t) => {
  const seen: { change?: Change } = {};
  const screen = await show(t, <ChangeProbe seen={seen} />);
  assert.equal(seen.change?.ready(), true);
  const waiting: { release?: (answer: Changed) => void } = {};
  await screen.run(() => {
    void seen.change?.send(
      () =>
        new Promise<Changed>((resolve) => {
          waiting.release = resolve;
        }),
      'Done.',
      'It failed.',
    );
  });
  await screen.run(() => assert.equal(seen.change?.ready(), false));
  assert.deepEqual(screen.hosts.dialogs.notice.get(), { text: 'The last change is still on its way.', kind: 'error' });
  await screen.run(() => waiting.release?.({ ok: true }));
});

test('useEvery skips the turns that come while the last read is on its way', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let ran = 0;
  const seen: { busy?: (busy: boolean) => void } = {};
  function Probe() {
    const [busy, setBusy] = useState(true);
    seen.busy = setBusy;
    useEvery(100, () => (ran += 1), busy);
    return <text>every</text>;
  }
  const screen = await show(t, <Probe />);
  t.mock.timers.tick(250);
  assert.equal(ran, 0);
  await screen.run(() => seen.busy?.(false));
  t.mock.timers.tick(100);
  assert.equal(ran, 1);
});
