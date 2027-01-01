// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's shortcuts as a terminal names them, both ways, and the command on one that was pressed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commandOnKey, desktopKeysOf, terminalKeyOf, useDesktopShortcuts } from '../../src/ui/desktop-keys';
import type { Command } from '../../src/ui/palette-model';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

test('a desktop shortcut is the key a terminal sends for it, or none', () => {
  assert.equal(terminalKeyOf('Alt+KeyN'), 'alt+n');
  assert.equal(terminalKeyOf('Ctrl+Shift+BracketLeft'), 'ctrl+shift+[');
  assert.equal(terminalKeyOf('Alt+Digit3'), 'alt+3');
  assert.equal(terminalKeyOf('F5'), 'f5');
  assert.equal(terminalKeyOf('Ctrl+Alt+ArrowLeft'), 'ctrl+alt+left');
  // No terminal has a Cmd key, names a key it does not know, or tells ctrl+i from tab.
  assert.equal(terminalKeyOf('Cmd+KeyN'), null);
  assert.equal(terminalKeyOf('Ctrl+NumpadAdd'), null);
  assert.equal(terminalKeyOf('Ctrl+KeyI'), null);
  assert.equal(terminalKeyOf(null), null);
});

test('a pressed key is written as the desktop writes a shortcut', () => {
  assert.equal(desktopKeysOf('alt+n'), 'Alt+KeyN');
  assert.equal(desktopKeysOf('ctrl+shift+['), 'Ctrl+Shift+BracketLeft');
  assert.equal(desktopKeysOf('ctrl+3'), 'Ctrl+Digit3');
  assert.equal(desktopKeysOf('f12'), 'F12');
  assert.equal(desktopKeysOf('alt+pagedown'), 'Alt+PageDown');
  assert.equal(desktopKeysOf('alt+è'), null);
});

test("the command on a pressed key is an offered one with that desktop key, the user's or its first", () => {
  const command = (id: string): Command => ({ id, label: id, group: 'G', run: () => undefined });
  const offered = [command('view:x'), command('stop'), command('session-overview')];
  assert.equal(commandOnKey('alt+k', { stop: 'Alt+KeyK' }, offered)?.id, 'stop');
  assert.equal(commandOnKey('ctrl+shift+g', {}, offered)?.id, 'session-overview');
  assert.equal(commandOnKey('alt+z', {}, offered), undefined);
});

test('what the user changed is read from the computer, and again when it changes', async () => {
  const link = createFakeLink({}, { computer: { 'get-shortcuts': { stop: 'Alt+KeyK', nothing: 'Alt+KeyX' } } });
  function Shown() {
    return <text>{`changes ${JSON.stringify(useDesktopShortcuts())}`}</text>;
  }
  const screen = await renderInShell(<Shown />, createHosts(link, 'x.y', {}), { width: 80, height: 5 });
  assert.match(await screen.frame(), /changes {"stop":"Alt\+KeyK"}/);
  link.answer('get-shortcuts', {});
  await screen.run(() => link.emit('shortcuts-changed', {}));
  assert.match(await screen.frame(), /changes {}/);
  await screen.destroy();
});
