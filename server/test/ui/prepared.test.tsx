// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A yes in two keys: prepared, then given by Enter alone, and dropped once it is for nothing on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { useKeys } from '../../src/ui/hooks';
import { Prepared, usePrepared, type Yes } from '../../src/ui/prepared';
import { createStore, useStore, type Store } from '../../src/ui/store';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

interface Shown {
  readonly id: string;
  readonly focused: boolean;
}

interface Probe {
  readonly shown: Store<Shown>;
  readonly given: string[];
  yes: Yes | null;
}

function Request({ probe }: Readonly<{ probe: Probe }>): ReactNode {
  const { id, focused } = useStore(probe.shown);
  const yes = usePrepared(id, focused);
  probe.yes = yes;
  useKeys(focused, [{ key: 'y', label: 'allow', run: () => yes.prepare(`Allow ${id}?`, () => probe.given.push(id)) }]);
  return (
    <box flexDirection="column">
      <text>the request</text>
      <Prepared yes={yes} />
    </box>
  );
}

const WORDS = /Allow one\? Enter allows it, any other key goes back/;

async function open() {
  const probe: Probe = { shown: createStore<Shown>({ id: 'one', focused: true }), given: [], yes: null };
  const screen = await renderInShell(<Request probe={probe} />, createHosts(createFakeLink(), 'x.y', {}), { width: 80, height: 20 });
  const show = (part: Partial<Shown>): Promise<void> => screen.run(() => probe.shown.set((was) => ({ ...was, ...part })));
  return { screen, probe, show };
}

test('Enter gives what was prepared, and only that request', async () => {
  const { screen, probe } = await open();
  await screen.press('return');
  await screen.press('y');
  assert.match(await screen.frame(), WORDS);
  assert.deepEqual(probe.given, []);
  await screen.press('return');
  assert.deepEqual(probe.given, ['one']);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.destroy();
});

test('another request, or the keyboard gone elsewhere, drops it', async () => {
  const { screen, probe, show } = await open();
  await screen.press('y');
  await show({ id: 'two' });
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  await show({ id: 'one' });
  await screen.press('y');
  await show({ focused: false });
  await show({ focused: true });
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.deepEqual(probe.given, []);
  await screen.destroy();
});

test('one asked while a dialog still has the keyboard, as from the list of keys, waits for Enter after it', async () => {
  const { screen, probe } = await open();
  await screen.run(() => {
    void screen.hosts.dialogs.dialogs.confirm({ title: 'Keys', text: 'Which?' });
  });
  await screen.run(() => probe.yes?.prepare('Allow one?', () => probe.given.push('one')));
  await screen.run(() => {
    const [asked] = screen.hosts.dialogs.asked.get();
    assert.ok(asked?.kind === 'confirm');
    asked.answer(false);
  });
  assert.match(await screen.frame(), WORDS);
  await screen.press('return');
  assert.deepEqual(probe.given, ['one']);
  await screen.destroy();
});
