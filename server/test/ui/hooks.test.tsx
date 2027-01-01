// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hooks every view uses (src/ui/hooks.ts), on OpenTUI's test renderer with an engine that is made up.
import { testRender } from '@opentui/react/test-utils';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, useState, type ReactNode } from 'react';
import type { Link, LinkEvent } from '../../src/link/link';
import type { KeyBinding } from '../../src/ui/contract';
import { keyName, messageOf, ShellContext, useKeys, useLoaded, useShell, type Loaded, type Shell } from '../../src/ui/hooks';

interface Fake {
  readonly shell: Shell;
  readonly listeners: Set<(event: LinkEvent) => void>;
  /** The keys the status line shows now. */
  readonly shown: KeyBinding[][];
  readonly emit: (event: LinkEvent) => void;
}

function fakeShell(keysFree = true): Fake {
  const listeners = new Set<(event: LinkEvent) => void>();
  const shown: KeyBinding[][] = [];
  const link: Link = {
    request: () => Promise.reject(new Error('not used')),
    computer: () => Promise.reject(new Error('not used')),
    onEvent: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    has: () => true,
  };
  const shell: Shell = {
    link,
    dialogs: { confirm: () => Promise.resolve(false), prompt: () => Promise.resolve(null), pick: () => Promise.resolve(null), notice: () => undefined },
    navigation: { open: () => undefined, close: () => undefined, follow: () => undefined },
    keysFree,
    showKeys: (bindings) => {
      const mine = [...bindings];
      shown.push(mine);
      return () => {
        shown.splice(shown.indexOf(mine), 1);
      };
    },
  };
  return { shell, listeners, shown, emit: (event) => act(() => listeners.forEach((listener) => listener(event))) };
}

async function render(fake: Fake, node: ReactNode) {
  const setup = await testRender(<ShellContext.Provider value={fake.shell}>{node}</ShellContext.Provider>, { width: 40, height: 6 });
  const settle = async (): Promise<string> => {
    await act(() => new Promise<void>((done) => setImmediate(done)));
    await setup.renderOnce();
    return setup.captureCharFrame();
  };
  return { ...setup, settle, close: () => act(() => setup.renderer.destroy()) };
}

/** A read that the test answers when it wants, one promise for each call. */
function reads() {
  const calls: { resolve: (value: string) => void; reject: (error: unknown) => void }[] = [];
  const read = (): Promise<string> => new Promise((resolve, reject) => calls.push({ resolve, reject }));
  return { calls, read };
}

test('outside the shell useShell says so', async () => {
  function Probe() {
    try {
      useShell();
      return <text>inside</text>;
    } catch (error) {
      return <text>{messageOf(error)}</text>;
    }
  }
  const setup = await testRender(<Probe />, { width: 60, height: 3 });
  await setup.renderOnce();
  assert.match(setup.captureCharFrame(), /This view is outside the shell/);
  act(() => setup.renderer.destroy());
});

test('messageOf takes the message of an error, and anything else as text', () => {
  assert.equal(messageOf(new Error('broken')), 'broken');
  assert.equal(messageOf('plain'), 'plain');
});

test('useLoaded reads, reads again on its events, keeps what it read after an error, and drops a late answer', async () => {
  const fake = fakeShell();
  const { calls, read } = reads();
  let last: Loaded<string> | undefined;
  function View({ name }: { readonly name: string }) {
    last = useLoaded(name, read, ['database-changed']);
    return <text>{`${last.data ?? '-'} ${last.error ?? ''} ${last.loading ? 'loading' : 'done'}`}</text>;
  }
  const view = await render(fake, <View name="a" />);
  assert.match(await view.settle(), /- {2}loading/);

  calls[0]?.resolve('first');
  assert.match(await view.settle(), /first {2}done/);

  fake.emit({ event: 'factory-changed', args: [] });
  assert.equal(calls.length, 1);
  fake.emit({ event: 'database-changed', args: [] });
  assert.equal(calls.length, 2);
  calls[1]?.reject(new Error('gone'));
  assert.match(await view.settle(), /first gone done/);

  act(() => last?.reload());
  act(() => last?.reload());
  calls[2]?.resolve('late');
  assert.match(await view.settle(), /first gone loading/);
  calls[3]?.resolve('new');
  assert.match(await view.settle(), /new {2}done/);

  view.close();
  assert.equal(fake.listeners.size, 0);
});

test('useLoaded shows nothing of the old key while the new one is read, and keeps no data when that fails', async () => {
  const fake = fakeShell();
  const { calls, read } = reads();
  const state: { change?: (name: string) => void } = {};
  function View() {
    const [name, setName] = useState('a');
    state.change = setName;
    const { data, error } = useLoaded(name, read);
    return <text>{`${data ?? '-'} ${error ?? ''}`}</text>;
  }
  const view = await render(fake, <View />);
  calls[0]?.resolve('of-a');
  assert.match(await view.settle(), /of-a/);
  act(() => state.change?.('b'));
  assert.doesNotMatch(await view.settle(), /of-a/);
  calls[1]?.reject('no b');
  assert.match(await view.settle(), /- no b/);
  view.close();
});

test('keyName writes the modifiers before the name', () => {
  assert.equal(keyName({ name: 'j', ctrl: false, shift: false, meta: false }), 'j');
  assert.equal(keyName({ name: 's', ctrl: true, shift: true, meta: true }), 'ctrl+alt+shift+s');
});

function Keys({ focused, bindings }: { readonly focused: boolean; readonly bindings: readonly KeyBinding[] }) {
  useKeys(focused, bindings);
  return <text>keys</text>;
}

test('a focused view gets its keys and shows them, and only its own', async () => {
  const fake = fakeShell();
  let ran = 0;
  const view = await render(
    fake,
    <Keys
      focused
      bindings={[
        { key: 'j', label: 'down', run: () => (ran += 1) },
        { key: 'k', run: () => undefined },
      ]}
    />,
  );
  assert.deepEqual(
    fake.shown.map((bindings) => bindings.map(({ key }) => key)),
    [['j', 'k']],
  );
  await act(async () => {
    view.mockInput.pressKey('j');
    view.mockInput.pressKey('x');
    await view.flush();
  });
  assert.equal(ran, 1);
  view.close();
  assert.deepEqual(fake.shown, []);
});

test('a view without the keyboard, or under a dialog, takes no key', async () => {
  for (const [focused, keysFree] of [
    [false, true],
    [true, false],
  ] as const) {
    const fake = fakeShell(keysFree);
    let ran = 0;
    const view = await render(fake, <Keys focused={focused} bindings={[{ key: 'j', run: () => (ran += 1) }]} />);
    await act(async () => {
      view.mockInput.pressKey('j');
      await view.flush();
    });
    assert.equal(ran, 0);
    assert.deepEqual(fake.shown, []);
    view.close();
  }
});
