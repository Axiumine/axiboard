// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hooks of what the shell keeps: commands and menus offered by a view, a preference, a draft; and the keys of a
// command changed in the shell itself.
import { MouseButtons } from '@opentui/core/testing';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState } from 'react';
import { App, createAppHosts } from '../../src/ui/app';
import { useCommands, useContextMenu, useOfferedCommands, useOpenMenu } from '../../src/ui/command-registry';
import { SHORTCUTS } from '../../src/ui/commands';
import type { ViewDefinition } from '../../src/ui/contract';
import { useDraft } from '../../src/ui/drafts';
import { useKeys } from '../../src/ui/hooks';
import { preference, usePreference } from '../../src/ui/preferences';
import { VIEWS as SHORTCUT_VIEWS } from '../../src/views/shortcuts/index';
import { createDemoLink } from '../support/demo-data';
import { createFakeLink } from '../support/fake-link';
import { draw } from '../support/harness';
import { createHosts, renderInShell } from '../support/render-view';

const COLUMNS = preference<number>('test.columns', 3, (value) => (typeof value === 'number' ? value : undefined));

function probe(ran: string[], menus: unknown[]) {
  return function Probe() {
    const [label, setLabel] = useState<string | null>('First');
    const [columns, setColumns] = usePreference(COLUMNS);
    const [draft, write, clear] = useDraft('field');
    useCommands(label === null ? [] : [{ id: 'one', label, group: 'G', run: () => ran.push(label) }]);
    useContextMenu((target) => menus.push(target));
    const openMenu = useOpenMenu();
    const offered = useOfferedCommands();
    useKeys(true, [
      { key: 'l', run: () => setLabel('Second') },
      { key: 'n', run: () => setLabel(null) },
      { key: 'c', run: () => setColumns(columns + 1) },
      { key: 'w', run: () => write('abc') },
      { key: 'x', run: clear },
      { key: 'm', run: () => openMenu({ sessionId: 's' }) },
    ]);
    return <text>{`columns ${columns} draft [${draft}] offers ${offered.map((one) => one.label).join()}`}</text>;
  };
}

test('a view offers commands and menus for as long as it is there, and keeps a preference and a draft', async () => {
  const ran: string[] = [];
  const menus: unknown[] = [];
  const Probe = probe(ran, menus);
  const hosts = createHosts(createFakeLink(), 'x.y', {});
  const screen = await renderInShell(<Probe />, hosts, { width: 80, height: 6 });
  assert.match(await screen.frame(), /columns 3 draft \[] offers First/);
  const first = hosts.stores.commands.offered.get().flat();
  await screen.press('l', 'c', 'w', 'm');
  assert.match(await screen.frame(), /columns 4 draft \[abc] offers Second/);
  assert.deepEqual([hosts.stores.preferences.get(COLUMNS), hosts.stores.drafts.read('field'), menus], [4, 'abc', [{ sessionId: 's' }]]);
  // The run called is the latest one given, and none once it is offered no more.
  await screen.run(() => first[0]?.run());
  await screen.press('x', 'n');
  await screen.run(() => first[0]?.run());
  assert.match(await screen.frame(), /draft \[] offers *$/m);
  assert.deepEqual(ran, ['Second']);
  await screen.destroy();
});

const Nothing = (): null => null;
const VIEWS: ViewDefinition[] = [{ id: 'overview.all', title: 'Overview', scope: 'app', component: Nothing }, ...SHORTCUT_VIEWS];

test('"Keys and shortcuts" opens the page, and a key changed there is the palette’s and the status line’s', async () => {
  const hosts = createAppHosts(VIEWS);
  const screen = await draw(<App link={createDemoLink()} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width: 120, height: 30 });
  await screen.press('ctrl+]', 'h');
  assert.match(await screen.frame(), /Prefix key[\s\S]*New, for where you are/);
  await screen.run(() => hosts.preferences.set(SHORTCUTS, { zoom: 'y' }));
  await screen.press('ctrl+]');
  assert.match(await screen.frame(), /y zoom/);
  await screen.press('y');
  assert.doesNotMatch(await screen.frame(), /≡ Axiboard/);
  await screen.press('ctrl+]', 'space');
  await screen.type('Zoom the view');
  assert.match(await screen.frame(), /Zoom the view +Shell · ctrl\+] y/);
  // The palette has no menu of its own: a right click chooses, as a left one.
  const frame = await screen.frame();
  const y = frame.split('\n').findIndex((line) => line.includes('Shell · ctrl+] y'));
  const x = frame.split('\n')[y]?.indexOf('Zoom the view') ?? 0;
  await screen.run(() => screen.setup.mockMouse.click(x, y, MouseButtons.RIGHT));
  assert.match(await screen.frame(), /≡ Axiboard/);
  await screen.destroy();
});

test('a desktop key the terminal sends runs its command from anywhere, and the palette keeps what it ran', async () => {
  const hosts = createAppHosts(VIEWS);
  const link = createDemoLink();
  link.answer('get-shortcuts', { zoom: 'Alt+KeyZ', 'command-palette': 'Alt+KeyP' });
  const screen = await draw(<App link={link} views={VIEWS} hosts={hosts} quit={() => undefined} />, { width: 120, height: 30 });
  await screen.press('alt+p');
  assert.match(await screen.frame(), /Go to or run/);
  await screen.type('Read projects');
  await screen.press('return');
  assert.deepEqual(hosts.preferences.kept.get()['paletteRecent'], ['reload']);
  await screen.press('alt+x');
  assert.match(await screen.frame(), /≡ Axiboard/);
  await screen.destroy();
});
