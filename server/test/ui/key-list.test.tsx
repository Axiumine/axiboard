// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every key of the view as a list: what opens it, what it holds, and that each runs from there.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useRef, useState, type ReactNode } from 'react';
import { App, createAppHosts } from '../../src/ui/app';
import type { KeyBinding, ViewDefinition } from '../../src/ui/contract';
import { createDialogHost } from '../../src/ui/dialog-store';
import { useKeys, useTyping } from '../../src/ui/hooks';
import { listKeys } from '../../src/ui/key-list';
import { TerminalBox, type TerminalHandle } from '../../src/ui/terminal-box';
import { createDemoLink } from '../support/demo-data';
import { draw, type Screen } from '../support/harness';

const ran: string[] = [];
const typed: string[] = [];

function Many(): ReactNode {
  const [count, setCount] = useState(0);
  const [typing, setTyping] = useState(false);
  useTyping(typing);
  const named = ['commit everything', 'discard the change', 'edit the file', 'fetch the branches', 'history of the repository', 'ignore the file'];
  useKeys(true, [
    { key: 'a', label: 'add one', run: () => setCount(count + 1) },
    { key: 's', label: 'say the count', run: () => ran.push(`count ${count}`) },
    ...named.map((label): KeyBinding => ({ key: label.charAt(0), label, run: () => ran.push(label) })),
    { key: 'w', label: 'write', run: () => setTyping(true) },
    { key: 'x', run: () => ran.push('no name') },
  ]);
  return <text>{`many ${count}`}</text>;
}

/** A view of a terminal alone, which gets every key. */
function Terminal(): ReactNode {
  const handle = useRef<TerminalHandle>(null);
  return <TerminalBox focused handle={handle} onInput={(data) => typed.push(data)} onResize={() => undefined} />;
}

/** A view with a "?" of its own. */
function Own(): ReactNode {
  useKeys(true, [{ key: '?', label: 'own help', run: () => ran.push('own') }]);
  return <text>own</text>;
}

const shown = new Set<Screen>();

afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
  ran.length = 0;
  typed.length = 0;
});

async function open(component: ViewDefinition['component']) {
  const views: ViewDefinition[] = [{ id: 'overview.all', title: 'Many', scope: 'app', component }];
  const hosts = createAppHosts(views);
  const screen = await draw(<App link={createDemoLink()} views={views} hosts={hosts} quit={() => undefined} />, { width: 80, height: 30 });
  shown.add(screen);
  await screen.press('tab');
  const asked = () => hosts.dialogs.asked.get()[0];
  const listed = (): string[] => {
    const one = asked();
    return one?.kind === 'pick' && one.title === 'Keys of this view' ? one.choices.map((choice) => `${choice.detail ?? ''} ${choice.title}`) : [];
  };
  /** Chooses one of the list by what it is called. */
  const choose = async (label: string): Promise<void> => {
    await screen.type(label);
    await screen.press('return');
  };
  return { ...screen, hosts, asked, listed, choose };
}

const ALL = ['a add one', 's say the count', 'c commit everything', 'd discard the change', 'e edit the file', 'f fetch the branches', 'h history of the repository', 'i ignore the file', 'w write'];

test('the keys with no room on the status line are all listed by a click on "…", and run from there', async () => {
  const screen = await open(Many);
  const lines = (await screen.frame()).split('\n');
  const y = lines.findIndex((line) => line.includes('ctrl+] menu'));
  const x = lines[y]?.indexOf('…') ?? -1;
  assert.ok(x > 0);
  await screen.run(() => screen.setup.mockMouse.click(x, y));
  assert.deepEqual(screen.listed(), ALL);
  await screen.choose('ignore');
  assert.deepEqual(ran, ['ignore the file']);
});

test('"?" lists them, and each runs with what the view holds by then', async () => {
  const screen = await open(Many);
  await screen.press('a', '?');
  assert.deepEqual(screen.listed(), ALL);
  await screen.choose('say the');
  assert.deepEqual(ran, ['count 1']);
  await screen.press('?', 'escape');
  assert.equal(screen.asked(), undefined);
  assert.deepEqual(ran, ['count 1']);
});

test('the list opens after the prefix and from the palette, with the keys of the view and not the palette’s', async () => {
  const screen = await open(Many);
  await screen.press('ctrl+]');
  assert.match(await screen.frame(), /\? view keys/);
  await screen.press('?');
  assert.deepEqual(screen.listed(), ALL);
  await screen.press('escape', 'ctrl+]', 'space');
  await screen.choose('Keys of this view');
  assert.deepEqual(screen.listed(), ALL);
});

test('a field that is written takes "?" as text', async () => {
  const screen = await open(Many);
  await screen.press('w', '?');
  assert.equal(screen.asked(), undefined);
});

test('a terminal takes "?", and after the prefix a view with no key says so', async () => {
  const screen = await open(Terminal);
  await screen.press('?');
  assert.equal(screen.asked(), undefined);
  assert.match(typed.join(''), /\?/);
  await screen.press('ctrl+]', '?');
  assert.match(await screen.frame(), /No keys here but those after the prefix/);
});

test('a view with a "?" of its own keeps it', async () => {
  const screen = await open(Own);
  await screen.press('?');
  assert.deepEqual([ran, screen.asked()], [['own'], undefined]);
});

test('a list left runs nothing', async () => {
  const host = createDialogHost();
  const done = listKeys(host.dialogs, [{ key: 'return', label: 'open', run: () => ran.push('open') }]);
  const [one] = host.asked.get();
  assert.ok(one?.kind === 'pick');
  assert.deepEqual(one.choices, [{ id: '0', title: 'open', detail: 'enter' }]);
  one.answer(null);
  await done;
  assert.deepEqual(ran, []);
});
