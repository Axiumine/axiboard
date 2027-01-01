// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Shortcuts on screen: the keys of each row, what its letters do and the recording of a key.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHORTCUTS } from '../../../src/ui/commands';
import { PREFIX } from '../../../src/ui/prefix';
import { VIEWS } from '../../../src/views/shortcuts/index';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { viewOf } from '../knowledge/screen';

const view = viewOf(VIEWS, 'shortcuts.settings');

async function show() {
  const link = createFakeLink({}, { computer: { 'get-shortcuts': {}, 'set-shortcut': { ok: true }, 'reset-shortcuts': { ok: true } } });
  const screen = await renderView(view, {}, link, { width: 100, height: 30 });
  const asked = () => screen.hosts.dialogs.asked.get()[0];
  const reply = (value: string | null): Promise<void> =>
    screen.run(() => {
      const dialog = asked();
      if (dialog?.kind === 'pick' || dialog?.kind === 'prompt') dialog.answer(value);
    });
  const kept = () => screen.hosts.stores.preferences.get(SHORTCUTS);
  return { ...screen, link, asked, reply, kept };
}

test('it lists the prefix and the commands with their keys', async () => {
  const screen = await show();
  assert.match(await screen.frame(), /A key on its own is the desktop's shortcut too[\s\S]*Prefix key +ctrl\+\]\s[\s\S]*New, for where you are +ctrl\+\] d/);
  await screen.press('return');
  assert.equal(screen.asked()?.title, 'Prefix key');
  await screen.reply('ctrl+a');
  assert.equal(screen.hosts.stores.preferences.get(PREFIX), 'ctrl+a');
  assert.match(await screen.frame(), /Prefix key +ctrl\+a/);
  await screen.press('shift+r');
  assert.equal(screen.asked()?.title, 'Reset all shortcuts?');
  await screen.press('n');
  await screen.destroy();
});

test('a letter records the key after the prefix or the one on its own, and escape cancels', async () => {
  const screen = await show();
  await screen.press('j', 'c');
  assert.match(await screen.frame(), /Press the key for "New, for where you are", pressed after ctrl\+\]\. Esc cancels\./);
  await screen.press('y');
  assert.deepEqual(screen.kept(), { new: 'y' });
  await screen.press('o');
  assert.match(await screen.frame(), /Press the keys for "New, for where you are"/);
  await screen.press('alt+n');
  assert.equal(screen.asked()?.title, 'Use here?');
  await screen.press('y');
  assert.deepEqual(screen.link.callsOf('set-shortcut'), [['new', 'Alt+KeyN', true]]);
  await screen.press('c', 'escape');
  assert.doesNotMatch(await screen.frame(), /Esc cancels/);
  await screen.press('x');
  assert.deepEqual(screen.kept(), { new: null });
  await screen.press('r');
  assert.deepEqual(screen.kept(), {});
  await screen.destroy();
});

test('enter and a right click offer what can be done with a command', async () => {
  const screen = await show();
  await screen.press('j', 'return');
  const first = screen.asked();
  assert.deepEqual(first?.kind === 'pick' && first.choices.map((choice) => choice.title), ['Change the key after the prefix', 'Change the key on its own', 'Remove', 'Reset']);
  await screen.reply('after');
  await screen.press('y');
  assert.deepEqual(screen.kept(), { new: 'y' });
  await screen.rightClick('New, for where you are');
  await screen.reply('alone');
  assert.match(await screen.frame(), /an F key/);
  await screen.press('escape');
  await screen.press('return');
  await screen.reply('remove');
  assert.deepEqual(screen.kept(), { new: null });
  await screen.press('return');
  await screen.reply('reset');
  assert.deepEqual(screen.kept(), {});
  await screen.press('return');
  await screen.reply(null);
  // A command only the terminal has takes a key after the prefix alone.
  await screen.press('end', 'o');
  assert.match(await screen.frame(), /Only the key after the prefix/);
  await screen.press('return');
  const own = screen.asked();
  assert.deepEqual(own?.kind === 'pick' && own.choices.map((choice) => choice.title), ['Change the key after the prefix', 'Remove', 'Reset']);
  await screen.reply(null);
  await screen.destroy();
});

test('with the keyboard elsewhere, no key is recorded', async () => {
  const link = createFakeLink({}, { computer: { 'get-shortcuts': {} } });
  const screen = await renderView(view, {}, link, { width: 100, height: 30, focused: false });
  await screen.rightClick('New, for where you are');
  await screen.run(() => {
    const [dialog] = screen.hosts.dialogs.asked.get();
    if (dialog?.kind === 'pick') dialog.answer('after');
  });
  assert.doesNotMatch(await screen.frame(), /Esc cancels/);
  await screen.press('y');
  assert.deepEqual(screen.hosts.stores.preferences.get(SHORTCUTS), {});
  await screen.destroy();
});

test('after enter the filter is left as it is, and the letters act on the command again', async () => {
  const screen = await show();
  await screen.press('/');
  await screen.type('for where');
  await screen.press('return');
  await screen.reply(null);
  await screen.press('x');
  assert.deepEqual(screen.kept(), { new: null });
  assert.match(await screen.frame(), /\/ for where[\s\S]*› +New, for where you are/);
  await screen.destroy();
});
