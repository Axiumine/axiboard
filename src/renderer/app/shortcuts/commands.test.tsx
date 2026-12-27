// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands a shortcut can run (src/common/shortcuts/commands.ts): their
// first keys on each system, the user's over them, and who holds a combination.
import { expect, test } from 'vitest';
import { COMMANDS, GROUPS, bindingsFor, holderOf, keysFor, readChanges } from '../../../common/shortcuts/commands';
import { isKeys, refusal, usedByTerminal } from '../../../common/shortcuts/keys';

const ids: readonly string[] = COMMANDS.map(({ id }) => id);

test('the shortcuts the app starts with', () => {
  const first = (mac: boolean) => Object.fromEntries(COMMANDS.map(({ id }) => [id, keysFor(id, {}, mac)] as const).filter(([, keys]) => keys));
  expect(first(true)).toEqual({
    'new-untitled-file': 'Cmd+Shift+KeyN',
    new: 'Cmd+KeyN',
    'new-menu': 'Cmd+Shift+KeyJ',
    'session-overview': 'Cmd+Shift+KeyG',
    'previous-session': 'Cmd+Shift+BracketLeft',
    'next-session': 'Cmd+Shift+BracketRight',
    'previous-prompt': 'Cmd+Shift+Comma',
    'next-prompt': 'Cmd+Shift+Period',
    commands: 'Cmd+Shift+KeyK',
    'improve-prompt': 'Cmd+Shift+KeyB',
    'command-palette': 'Cmd+Shift+KeyP',
    voice: 'Cmd+Shift+KeyY',
    dictate: 'Cmd+Shift+KeyD',
  });
  // Ctrl+N is the programs' in a terminal: New has no keys off the Mac until the user gives it some.
  expect(first(false)).toEqual({
    'new-untitled-file': 'Ctrl+Shift+KeyN',
    'new-menu': 'Ctrl+Shift+KeyJ',
    'session-overview': 'Ctrl+Shift+KeyG',
    'previous-session': 'Ctrl+Shift+BracketLeft',
    'next-session': 'Ctrl+Shift+BracketRight',
    'previous-prompt': 'Ctrl+Shift+Comma',
    'next-prompt': 'Ctrl+Shift+Period',
    commands: 'Ctrl+Shift+KeyK',
    'improve-prompt': 'Ctrl+Shift+KeyB',
    'command-palette': 'Ctrl+Shift+KeyP',
    voice: 'Ctrl+Shift+KeyY',
    dictate: 'Ctrl+Shift+KeyD',
  });
});

test('every command is well made: one id, a label, a group of the page, first keys nobody else has', () => {
  expect(new Set(ids).size).toBe(COMMANDS.length);
  expect(new Set(COMMANDS.map(({ label }) => label)).size).toBe(COMMANDS.length);
  for (const { id, label, group, mac, other } of COMMANDS) {
    expect(label, id).not.toBe('');
    expect(GROUPS, id).toContain(group);
    for (const { keys, isMac } of [
      { keys: mac, isMac: true },
      { keys: other, isMac: false },
    ]) {
      if (keys === null) continue;
      expect(isKeys(keys), id).toBeTruthy();
      expect(refusal(keys, isMac), id).toBeNull();
      expect(usedByTerminal(keys), id).toBe(false);
      expect(holderOf(keys, {}, isMac)).toBe(id);
    }
  }
  expect(['fork', 'detach-sidebar', 'project-git', 'new-codex-session'].filter((id) => !ids.includes(id))).toEqual([]);
});

test("the user's keys come before the first ones, none included", () => {
  const changes = { new: null, fork: 'Cmd+Alt+KeyF' };
  expect(keysFor('new', changes, true)).toBeNull();
  expect(keysFor('fork', changes, true)).toBe('Cmd+Alt+KeyF');
  expect(keysFor('commands', changes, true)).toBe('Cmd+Shift+KeyK');
  expect(holderOf('Cmd+Alt+KeyF', changes, true)).toBe('fork');
  expect(holderOf('Cmd+KeyN', changes, true)).toBeNull();
  const bindings = bindingsFor(changes, true);
  expect(bindings.get('Cmd+Alt+KeyF')).toBe('fork');
  expect(bindings.has('Cmd+KeyN')).toBe(false);
});

test('keys the user gave to another command before they were a default stay with that command', () => {
  // previous-prompt comes after it in the list, and starts on these keys.
  const changes = { 'new-claude-session': 'Cmd+Shift+Comma' };
  expect(keysFor('previous-prompt', changes, true)).toBeNull();
  expect(holderOf('Cmd+Shift+Comma', changes, true)).toBe('new-claude-session');
  expect(keysFor('next-prompt', changes, true)).toBe('Cmd+Shift+Period');
});

test('saved changes are read as they should be: known commands, real keys', () => {
  expect(readChanges({ new: null, fork: 'Cmd+KeyT', gone: 'Cmd+KeyY', stop: 'nonsense', rename: 4 })).toEqual({ new: null, fork: 'Cmd+KeyT' });
  for (const value of [null, undefined, 'x', [], 3]) expect(readChanges(value)).toEqual({});
});
