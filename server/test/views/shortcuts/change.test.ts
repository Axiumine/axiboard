// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Changing the keys of a command, with the desktop's rules and words, and the rows of Settings › Shortcuts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHORTCUTS } from '../../../src/ui/commands';
import { createPreferences } from '../../../src/ui/preferences';
import { PREFIX } from '../../../src/ui/prefix';
import { removeKeys, resetAll, resetKeys, setAfterPrefix, setAlone, type KeysDeps } from '../../../src/views/shortcuts/change';
import { keysText, shortcutRows, type CommandRow } from '../../../src/views/shortcuts/rows';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs } from '../support/fakes';

const row = (id: string): CommandRow => {
  const found = shortcutRows().find((one) => one.key === id);
  return found?.kind === 'command' ? found : assert.fail(`no row ${id}`);
};

function setup(replies: unknown[] = [], computer: Partial<Record<'set-shortcut' | 'reset-shortcuts', unknown>> = {}) {
  const link = createFakeLink({}, { computer: { 'set-shortcut': { ok: true }, 'reset-shortcuts': { ok: true }, ...computer } });
  const dialogs = fakeDialogs(...replies);
  const preferences = createPreferences(null);
  const deps: KeysDeps = { link, dialogs, preferences };
  return { deps, link, dialogs, preferences, sent: () => link.callsOf('set-shortcut'), kept: () => preferences.get(SHORTCUTS) };
}

test('the rows are the prefix, the desktop’s groups that a terminal can run, then the terminal’s own', () => {
  const rows = shortcutRows();
  const heads = rows.filter((one) => one.kind === 'head').map((one) => one.title);
  assert.deepEqual(heads, ['New', 'Session', 'Project', 'Project tabs', 'App', 'Terminal']);
  assert.equal(rows[0]?.kind, 'prefix');
  assert.equal(new Set(rows.map((one) => one.key)).size, rows.length);
  for (const left of ['dictate', 'session-window', 'detach-sidebar', 'new-untitled-file'])
    assert.equal(
      rows.some((one) => one.key === left),
      false,
      left,
    );
  assert.equal(row('stop').desktop, 'stop');
  assert.deepEqual([row('voice').title, row('voice').desktop, keysText(row('voice'), { prefixKey: 'ctrl+]', after: {}, desktop: {} }).startsWith('ctrl+] y · ')], ['Voice', 'voice', true]);
  assert.equal(row('zoom').desktop, null);
});

test('a row says both keys, and one no terminal sends', () => {
  const kept = { prefixKey: 'ctrl+]', after: {}, desktop: {} };
  assert.equal(keysText(row('session-overview'), kept), 'ctrl+] g · Ctrl+Shift+G');
  assert.equal(keysText(row('reload'), kept), 'no key');
  assert.equal(keysText(row('stop'), { ...kept, after: { stop: null }, desktop: { stop: 'Cmd+KeyS' } }), 'Win+S (not in a terminal)');
});

test('a key after the prefix is kept; one that is taken is asked about, or said', async () => {
  const { deps, dialogs, kept } = setup([false, true]);
  await setAfterPrefix(deps, row('reload'), 'r');
  assert.deepEqual(kept(), { reload: 'r' });
  await setAfterPrefix(deps, row('reload'), 'wrong');
  await setAfterPrefix(deps, row('reload'), 'ctrl+i');
  await setAfterPrefix(deps, row('reload'), '3');
  await setAfterPrefix(deps, row('reload'), 'return');
  assert.deepEqual(dialogs.notices, ['wrong is no key', 'Most terminals cannot tell ctrl+i from tab', '3 is taken: Go to tab', 'enter is taken: Command palette']);
  await setAfterPrefix(deps, row('reload'), 'z');
  assert.deepEqual(kept(), { reload: 'r' });
  await setAfterPrefix(deps, row('reload'), 'z');
  assert.deepEqual(kept(), { reload: 'z', zoom: null });
  assert.equal(dialogs.asked.at(-1)?.asked['text'], 'ctrl+] z is the shortcut of “Zoom the view”.');
});

test('a key on its own is kept by the computer, with the desktop’s refusals and questions', async () => {
  const { deps, dialogs, sent } = setup([false, true, true]);
  const stop = { id: 'stop' as const, changes: {} };
  await setAlone(deps, stop, 'alt+è');
  await setAlone(deps, stop, 'ctrl+i');
  await setAlone(deps, stop, 'k');
  assert.deepEqual(dialogs.notices, ['This is not a combination of keys.', 'Most terminals cannot tell ctrl+i from tab', 'Hold Ctrl or Alt with a key.']);
  await setAlone(deps, { id: 'stop', changes: { stop: 'Alt+KeyK' } }, 'alt+k');
  // Taken from a program in a terminal: asked, and left.
  await setAlone(deps, stop, 'alt+k');
  assert.deepEqual(sent(), []);
  await setAlone(deps, stop, 'alt+k');
  assert.match(String(dialogs.asked.at(-1)?.asked['text']), /In a terminal Alt\+K goes to the program/);
  assert.deepEqual(sent(), [['stop', 'Alt+KeyK', true]]);
  // Another command's, and nothing a terminal program wants.
  await setAlone(deps, stop, 'ctrl+shift+g');
  assert.equal(dialogs.asked.at(-1)?.asked['text'], 'Ctrl+Shift+G is the shortcut of “Session Overview”.');
  // Nothing to ask of a free one.
  await setAlone(deps, stop, 'ctrl+shift+u');
  assert.deepEqual(sent().at(-1), ['stop', 'Ctrl+Shift+KeyU', false]);
});

test('a command takes its own first key back, with nothing to ask', async () => {
  const { deps, dialogs, sent } = setup();
  await setAlone(deps, { id: 'session-overview', changes: { 'session-overview': 'Ctrl+Shift+KeyU' } }, 'ctrl+shift+g');
  assert.deepEqual(sent(), [['session-overview', 'Ctrl+Shift+KeyG', false]]);
  assert.deepEqual([dialogs.asked, dialogs.notices], [[], []]);
});

test('the prefix is no key of a command on its own: it is heard first', async () => {
  const { deps, dialogs, preferences, sent } = setup();
  preferences.set(PREFIX, 'ctrl+o');
  await setAlone(deps, { id: 'stop', changes: {} }, 'ctrl+o');
  assert.deepEqual(dialogs.notices, ['ctrl+o is the prefix key.']);
  assert.deepEqual(sent(), []);
});

test('what the computer refuses is said, and keys that are another’s are asked for', async () => {
  let turn = 0;
  const answer = () => {
    turn += 1;
    if (turn === 1) return { ok: false, error: 'Axiboard has no such command.' };
    if (turn === 2 || turn === 4) return { ok: false, usedBy: 'fork' };
    if (turn === 5) throw new Error('gone');
    return { ok: true };
  };
  const { deps, dialogs, sent } = setup([true, false], { 'set-shortcut': answer });
  const stop = { id: 'stop' as const, changes: {} };
  await setAlone(deps, stop, 'ctrl+shift+u');
  await setAlone(deps, stop, 'ctrl+shift+u');
  assert.deepEqual(sent().at(-1), ['stop', 'Ctrl+Shift+KeyU', true]);
  await setAlone(deps, stop, 'ctrl+shift+u');
  await setAlone(deps, stop, 'ctrl+shift+u');
  assert.equal(sent().length, 5);
  assert.deepEqual(dialogs.notices, ['Axiboard has no such command.', 'gone']);
});

test('a key is taken away, and of two the chosen one', async () => {
  const { deps, dialogs, preferences, sent, kept } = setup(['after', 'alone', null]);
  await removeKeys(deps, row('reload'), {});
  assert.deepEqual(kept(), {});
  await removeKeys(deps, row('zoom'), {});
  assert.deepEqual(kept(), { zoom: null });
  preferences.set(SHORTCUTS, {});
  await removeKeys(deps, row('session-overview'), {});
  assert.deepEqual(kept(), { 'session-overview': null });
  preferences.set(SHORTCUTS, {});
  await removeKeys(deps, row('session-overview'), {});
  assert.deepEqual(sent(), [['session-overview', null, false]]);
  await removeKeys(deps, row('session-overview'), {});
  assert.equal(sent().length, 1);
  assert.equal(dialogs.asked.length, 3);
  // Only the key on its own is left.
  preferences.set(SHORTCUTS, { 'session-overview': null });
  await removeKeys(deps, row('session-overview'), {});
  assert.equal(sent().length, 2);
});

test('a command goes back to its first keys, and all of them after a yes, but the agents’', async () => {
  const { deps, link, preferences, sent, kept } = setup([false, true]);
  preferences.set(SHORTCUTS, { zoom: 'y', 'agent-action:a': 'r' });
  await resetKeys(deps, row('zoom'), {});
  assert.deepEqual(kept(), { 'agent-action:a': 'r' });
  await resetKeys(deps, row('stop'), {});
  assert.deepEqual(sent(), []);
  await resetKeys(deps, row('stop'), { stop: 'Alt+KeyK' });
  await resetKeys(deps, row('session-overview'), { 'session-overview': null });
  assert.deepEqual(sent(), [
    ['stop', null, false],
    ['session-overview', 'Ctrl+Shift+KeyG', false],
  ]);
  preferences.set(SHORTCUTS, { zoom: 'y', 'agent-action:a': 'r' });
  await resetAll(deps);
  assert.equal(link.callsOf('reset-shortcuts').length, 0);
  await resetAll(deps);
  assert.equal(link.callsOf('reset-shortcuts').length, 1);
  assert.deepEqual(kept(), { 'agent-action:a': 'r' });
});

test('a first key another command got meanwhile is asked back, and kept by it on a no', async () => {
  const { deps, dialogs, preferences, kept } = setup([false, true]);
  preferences.set(SHORTCUTS, { 'new-project': 'shift+k' });
  await resetKeys(deps, row('stop'), {});
  assert.deepEqual(kept(), { 'new-project': 'shift+k' });
  await resetKeys(deps, row('stop'), {});
  assert.deepEqual(kept(), { 'new-project': null });
  assert.match(JSON.stringify(dialogs.asked), /ctrl\+\] shift\+k is the shortcut of “New project”/);
});

test('a command with no first key after the prefix is left with none, and nothing is asked', async () => {
  const { deps, dialogs, preferences, kept } = setup();
  preferences.set(SHORTCUTS, { resume: 'y' });
  await resetKeys(deps, row('resume'), {});
  assert.deepEqual(kept(), {});
  assert.deepEqual(dialogs.asked, []);
});
