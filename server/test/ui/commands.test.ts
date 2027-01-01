// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The named commands and their keys after the prefix, the registry of what is offered, and "Keys and shortcuts…".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommandRegistry } from '../../src/ui/command-registry';
import { asKey, COMMANDS, holderOf, keyOf, prefixHints, SHORTCUTS, titleOf, withShortcut } from '../../src/ui/commands';
import { choicesFor, offeredRows, type Command } from '../../src/ui/palette-model';
import { createPreferences } from '../../src/ui/preferences';
import { runAfterPrefix } from '../../src/ui/prefix';
import { askShortcut, showShortcuts } from '../../src/ui/shortcuts-dialog';
import { fakeDialogs } from '../views/support/fakes';

test('each command has its own id, and each first key is one that can be pressed and is no other command’s', () => {
  assert.equal(new Set(COMMANDS.map(({ id }) => id)).size, COMMANDS.length);
  for (const { id, key } of COMMANDS) {
    if (key === undefined) continue;
    assert.equal(asKey(key), key, id);
    assert.equal(holderOf(key, {}), id);
  }
});

test('a command has the key the user gave it, else its first one while no other took it', () => {
  assert.equal(keyOf('zoom', {}), 'z');
  assert.equal(keyOf('zoom', { zoom: 'y' }), 'y');
  assert.equal(keyOf('zoom', { zoom: null }), null);
  assert.equal(keyOf('zoom', { rename: 'z' }), null);
  assert.equal(keyOf('rename', {}), null);
  assert.equal(keyOf('view:x', {}), null);
  assert.equal(holderOf('return', {}), 'command-palette');
  assert.equal(holderOf('y', {}), null);
  assert.equal(titleOf('zoom'), 'Zoom the view');
  assert.equal(titleOf('unknown'), 'unknown');
});

test('a key that something has is refused by its name', () => {
  const give = (id: string, key: string | null) => withShortcut({}, { id, key }, 'ctrl+]');
  assert.deepEqual(give('rename', 'r'), { changes: { rename: 'r' } });
  assert.deepEqual(give('zoom', 'z'), { changes: { zoom: 'z' } });
  assert.deepEqual(give('zoom', null), { changes: { zoom: null } });
  assert.deepEqual(give('rename', 'z'), { taken: 'Zoom the view' });
  assert.deepEqual(give('rename', 'escape'), { taken: 'Cancel' });
  assert.deepEqual(give('rename', '3'), { taken: 'Go to tab' });
  assert.deepEqual(give('rename', 'ctrl+]'), { taken: 'Command palette' });
});

test('a key is written as a pressed one is', () => {
  assert.equal(asKey(' S '), 's');
  assert.equal(asKey('Alt+x'), 'alt+x');
  assert.equal(asKey('shift+ctrl+up'), 'ctrl+shift+up');
  assert.equal(asKey('f5'), 'f5');
  for (const none of ['', 'ab', 'super+x', 'ctrl+', '+']) assert.equal(asKey(none), null, none);
});

test('the stored shortcuts keep what is a key or none', () => {
  assert.equal(SHORTCUTS.read(null), undefined);
  assert.equal(SHORTCUTS.read('x'), undefined);
  assert.deepEqual(SHORTCUTS.read({ zoom: 'y', quit: 1, back: null }), { zoom: 'y', back: null });
});

test('after the prefix the status line says the offered commands that have a key', () => {
  const offered = new Set(['command-palette', 'next-tab', 'previous-tab', 'rename', 'reload']);
  assert.deepEqual(
    prefixHints(offered, { rename: 'r' }).map(({ keys, label }) => `${keys} ${label}`),
    ['space palette', 'n/p tab', '1-9 go to tab', 'r Rename session', 'esc cancel'],
  );
  assert.deepEqual(
    prefixHints(new Set(), {}).map(({ label }) => label),
    ['go to tab', 'cancel'],
  );
});

const command = (id: string, ran: string[]): Command => ({ id, label: titleOf(id), group: 'Shell', run: () => ran.push(id) });

test('the key after the prefix runs the offered command that has it, or goes to a tab', () => {
  const ran: string[] = [];
  const tabs: number[] = [];
  const press = (key: string): void => runAfterPrefix(key, 'ctrl+]', { commands: ['command-palette', 'zoom'].map((id) => command(id, ran)), shortcuts: { zoom: 'y' }, tabAt: (at) => tabs.push(at) });
  for (const key of ['ctrl+]', 'space', 'y', 'z', 'q', '3']) press(key);
  assert.deepEqual([ran, tabs], [['command-palette', 'command-palette', 'zoom'], [2]]);
});

test('the palette lists the offered commands with their keys, but not itself', () => {
  const rows = offeredRows([command('command-palette', []), command('zoom', []), command('reload', [])], {}, 'ctrl+]');
  assert.deepEqual(
    choicesFor(rows, [], '').map(({ detail }) => detail),
    ['Shell · ctrl+] z', 'Shell'],
  );
});

test('the registry keeps what is offered until it is taken back, and asks for menus', () => {
  const registry = createCommandRegistry();
  const take = registry.offer([command('zoom', [])]);
  assert.equal(registry.offered.get().flat().length, 1);
  take();
  assert.equal(registry.offered.get().length, 0);
  const asked: unknown[] = [];
  const leave = registry.offerMenu((target) => asked.push(target));
  registry.openMenu({ sessionId: 's' });
  leave();
  registry.openMenu({ sessionId: 't' });
  assert.deepEqual(asked, [{ sessionId: 's' }]);
});

test('"Keys and shortcuts" lists the keys and gives the chosen command another', async () => {
  const preferences = createPreferences(null);
  const ask = async (...answers: unknown[]) => {
    const dialogs = fakeDialogs(...answers);
    await showShortcuts(dialogs, preferences, 'ctrl+]');
    return dialogs;
  };
  assert.equal((await ask()).asked.length, 1);
  assert.equal((await ask('zoom')).asked.length, 2);
  assert.deepEqual(preferences.get(SHORTCUTS), {});
  assert.deepEqual((await ask('zoom', 'zz')).notices, ['zz is no key']);
  assert.deepEqual((await ask('zoom', 'Q')).notices, ['q is taken: Quit']);
  assert.deepEqual((await ask('zoom', ' y ')).notices, ['Zoom the view: ctrl+] y']);
  assert.deepEqual(preferences.get(SHORTCUTS), { zoom: 'y' });
  const listed = await ask();
  const choices = JSON.stringify(listed.asked[0]?.asked['choices']);
  assert.match(choices, /"id":"zoom","title":"Zoom the view","detail":"ctrl\+] y"/);
  assert.match(choices, /"detail":"in a session · ctrl\+] m"/);
  assert.match(choices, /"id":"reload","title":"Read projects and sessions again","detail":"no key"/);
  const none = fakeDialogs('');
  await askShortcut(none, preferences, { id: 'zoom', prefixKey: 'ctrl+]' });
  assert.equal(none.asked[0]?.asked['initial'], 'y');
  assert.deepEqual(none.notices, ['Zoom the view: no key']);
  assert.deepEqual(preferences.get(SHORTCUTS), { zoom: null });
  assert.equal((await ask('zoom', '')).asked[1]?.asked['initial'], '');
});
