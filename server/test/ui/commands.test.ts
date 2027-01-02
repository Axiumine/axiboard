// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The named commands and their keys after the prefix, the registry of what is offered, and "Keys and shortcuts…".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommandRegistry } from '../../src/ui/command-registry';
import { asKey, COMMANDS, holderOf, keyOf, prefixHints, SHORTCUTS, titleOf, withShortcut } from '../../src/ui/commands';
import { choicesFor, offeredRows, type Command } from '../../src/ui/palette-model';
import { createPreferences } from '../../src/ui/preferences';
import { DEFAULT_PREFIX, PREFIX, runAfterPrefix } from '../../src/ui/prefix';
import { askPrefix, askShortcut } from '../../src/ui/shortcuts-dialog';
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
  assert.equal(keyOf('resume', {}), null);
  assert.equal(keyOf('view:x', {}), null);
  assert.equal(holderOf('return', {}), 'command-palette');
  assert.equal(holderOf('y', {}), 'voice');
  assert.equal(holderOf('r', {}), null);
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
    ['space palette', 'n/p tab', '1-9 go to tab', 'r rename', 'esc cancel'],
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

test('a key asked by its name is kept, and one that cannot be said', async () => {
  const preferences = createPreferences(null);
  const ask = async (answer: string | null) => {
    const dialogs = fakeDialogs(answer);
    await askShortcut(dialogs, preferences, { id: 'zoom', prefixKey: 'ctrl+]' });
    return dialogs;
  };
  assert.deepEqual((await ask(null)).notices, []);
  assert.deepEqual((await ask('zz')).notices, ['zz is no key']);
  assert.deepEqual((await ask('ctrl+i')).notices, ['Most terminals cannot tell ctrl+i from tab']);
  assert.deepEqual((await ask('Q')).notices, ['q is taken: Quit']);
  assert.deepEqual((await ask(' r ')).notices, ['Zoom the view: ctrl+] r']);
  assert.deepEqual(preferences.get(SHORTCUTS), { zoom: 'r' });
  const none = await ask('');
  assert.equal(none.asked[0]?.asked['initial'], 'r');
  assert.deepEqual(none.notices, ['Zoom the view: no key']);
  assert.deepEqual(preferences.get(SHORTCUTS), { zoom: null });
  assert.equal((await ask(null)).asked[0]?.asked['initial'], '');
});

test('a letter with shift reads as its capital among the keys after the prefix', () => {
  assert.deepEqual(
    prefixHints(new Set(['stop', 'zoom', 'focus-pane-up']), {}).map(({ keys, label }) => `${keys} ${label}`),
    ['1-9 go to tab', 'z zoom', 'K stop', 'ctrl+↑ pane', 'esc cancel'],
  );
});

test('with nothing typed the palette lists what was used last and the commands, and places once typed', () => {
  const run = (): void => undefined;
  const commands: Command[] = [
    { id: 'zoom', label: 'Zoom the view', group: 'Shell', run },
    { id: 'project:p', label: 'field-notes', group: 'Go to project', jump: 'project', run },
    { id: 'session:s', label: 'Notes of the day', group: 'Go to session · field-notes', jump: 'session', run },
  ];
  const ids = (query: string, recent: string[] = []) => choicesFor(commands, recent, query).map(({ id }) => id);
  assert.deepEqual(ids(''), ['zoom']);
  assert.deepEqual(ids('', ['session:s']), ['session:s', 'zoom']);
  assert.deepEqual(ids('>'), ['zoom']);
  assert.deepEqual(ids('notes'), ['session:s', 'project:p']);
  assert.deepEqual(ids('>zoom'), ['zoom']);
  assert.deepEqual(ids('>!'), ['session:s']);
  assert.deepEqual(ids('>! day'), ['session:s']);
});

test("a prefix that is the tmux's own around the program is taken, and said", async () => {
  const preferences = createPreferences(null);
  const dialogs = fakeDialogs('ctrl+b');
  await askPrefix(dialogs, preferences, 'ctrl+b');
  assert.deepEqual(dialogs.notices, ['tmux takes ctrl+b first: press it twice here, or choose another prefix in Settings › Shortcuts']);
  assert.equal(preferences.get(PREFIX), 'ctrl+b');
});

test('a key the terminal needs is refused as the prefix, in words, and the prefix stays', async () => {
  const preferences = createPreferences(null);
  const dialogs = fakeDialogs('Ctrl+D');
  await askPrefix(dialogs, preferences);
  assert.deepEqual(dialogs.notices, ['ctrl+d cannot be the prefix: the programs in a terminal need it to end their input']);
  assert.equal(preferences.get(PREFIX), DEFAULT_PREFIX);
});
