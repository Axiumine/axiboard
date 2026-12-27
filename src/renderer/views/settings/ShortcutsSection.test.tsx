// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Shortcuts: each command with its keys, recorded, removed and put
// back; what cannot be used, what a terminal would lose, and what another
// command has. The main process is a fake one, as shortcuts-store.ts is.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { COMMANDS, firstKeys, holderOf } from '../../../common/shortcuts/commands';
import type { CommandId, ShortcutChanges } from '../../../common/shortcuts/commands';
import { commandOf, keysNow, shortcutChanges, startShortcuts } from '../../app/shortcuts/bindings';
import { resetKeymapForTests } from '../../app/keymap/keymap';
import { ShortcutsSection } from './ShortcutsSection';
import { unchecked } from '../../../../testing/stand-in';
import { must } from '../../../../testing/must';

const questions = vi.hoisted(() => ({ confirm: vi.fn(() => true) }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), confirmOnTarget: questions.confirm }));

let paused: boolean[];

beforeEach(async () => {
  questions.confirm.mockClear();
  paused = [];
  let saved: ShortcutChanges = {};
  let told: (changes: ShortcutChanges) => void = () => {};
  const keep = (changes: ShortcutChanges) => {
    saved = Object.fromEntries(Object.entries(changes).filter(([id, keys]) => keys !== firstKeys(unchecked<CommandId>(id), true)));
    told(saved);
    return Promise.resolve({ ok: true });
  };
  vi.stubGlobal('api', {
    platform: 'darwin',
    getShortcuts: () => Promise.resolve(saved),
    resetShortcuts: () => keep({}),
    setShortcut: (id: CommandId, asked: string | null | undefined, take: boolean) => {
      const keys = asked === undefined ? firstKeys(id, true) : asked;
      const usedBy = keys && holderOf(keys, { ...saved, [id]: null }, true);
      if (usedBy && !take) return Promise.resolve({ ok: false, usedBy });
      return keep({ ...saved, ...(usedBy ? { [usedBy]: null } : {}), [id]: keys });
    },
    onShortcutsChanged: (callback: typeof told) => {
      told = callback;
      return () => {};
    },
    pauseShortcuts: (on: boolean) => {
      paused.push(on);
      return Promise.resolve();
    },
  });
  await startShortcuts();
  render(<ShortcutsSection />);
});
afterEach(() => {
  shortcutChanges.set({});
  resetKeymapForTests();
  vi.unstubAllGlobals();
});

const fieldOf = (label: string) => must(screen.getByText(label).closest<HTMLElement>('.settings-field'));
const row = (label: string) => within(fieldOf(label));
const keysOf = (label: string) => fieldOf(label).querySelector('kbd')?.textContent;
const click = (label: string, name: string) =>
  act(async () => {
    fireEvent.click(row(label).getByRole('button', { name }));
    await Promise.resolve();
  });
const press = (key: string, code: string, over: KeyboardEventInit = {}) =>
  act(async () => {
    fireEvent.keyDown(document.body, { key, code, ...over });
    await Promise.resolve();
  });

test('every command is listed under its group, with its keys or none', () => {
  expect(document.querySelectorAll('kbd')).toHaveLength(COMMANDS.length);
  expect([...document.querySelectorAll('.settings-section-title')].map((title) => title.textContent)).toEqual(['New', 'Session', 'Project', 'Project tabs', 'App', 'All shortcuts']);
  expect(keysOf('New untitled file')).toBe('⇧⌘N');
  expect(keysOf('Fork session')).toBe('Not set');
});

test('a command gets the keys pressed, at once; they can be removed and the first ones put back', async () => {
  await click('Fork session', 'Set');
  expect(paused.at(-1)).toBe(true);
  expect(row('Fork session').getByRole('status')).toHaveTextContent('Press the keys');
  await press('Meta', 'MetaLeft', { metaKey: true });
  await press('1', 'Digit1', { metaKey: true });
  expect(keysOf('Fork session')).toBe('⌘1');
  expect(keysNow('fork')).toBe('Cmd+Digit1');
  expect(paused.at(-1)).toBe(false);

  await click('Fork session', 'Remove');
  expect(keysOf('Fork session')).toBe('Not set');
  expect(row('Fork session').queryByRole('button', { name: 'Reset' })).toBeNull();

  await click('New, for where you are', 'Remove');
  expect(keysNow('new')).toBeNull();
  await click('New, for where you are', 'Reset');
  expect(keysOf('New, for where you are')).toBe('⌘N');
  expect(row('New, for where you are').queryByRole('button', { name: 'Reset' })).toBeNull();
});

test('while it records, no shortcut runs; Escape, Cancel and another window leave things as they were', async () => {
  const heard = vi.fn((event: KeyboardEvent) => commandOf(event));
  document.addEventListener('keydown', heard);
  for (const leave of [
    () => press('Escape', 'Escape'),
    () => click('Commands', 'Cancel'),
    () =>
      act(async () => {
        fireEvent.blur(window);
        await Promise.resolve();
      }),
  ]) {
    await click('Commands', 'Change');
    await leave();
    expect(row('Commands').queryByRole('status')).toBeNull();
    expect(paused.at(-1)).toBe(false);
  }
  expect(heard).not.toHaveBeenCalled();
  document.removeEventListener('keydown', heard);
  expect(keysOf('Commands')).toBe('⇧⌘K');
});

test('one command records at a time', async () => {
  await click('Commands', 'Change');
  await click('Fork session', 'Set');
  expect(screen.getAllByRole('status')).toHaveLength(1);
  await press('1', 'Digit1', { metaKey: true });
  expect([keysNow('commands'), keysNow('fork')]).toEqual(['Cmd+Shift+KeyK', 'Cmd+Digit1']);
  expect(paused.at(-1)).toBe(false);
});

test('keys that cannot be a shortcut say why, and it goes on recording', async () => {
  await click('Fork session', 'Set');
  await press('c', 'KeyC', { metaKey: true });
  expect(row('Fork session').getByRole('alert')).toHaveTextContent('⌘C already does something');
  await press('x', 'KeyX');
  expect(row('Fork session').getByRole('alert')).toHaveTextContent('Hold ⌘ or ⌃');
  await press('1', 'Digit1', { metaKey: true });
  expect(keysOf('Fork session')).toBe('⌘1');
  expect(row('Fork session').queryByRole('alert')).toBeNull();
});

test('keys another command has are taken from it only when asked', async () => {
  await click('Fork session', 'Set');
  await press('n', 'KeyN', { metaKey: true });
  expect(row('Fork session').getByRole('alert')).toHaveTextContent('⌘N is the shortcut of “New, for where you are”.');
  await click('Fork session', 'Cancel');
  expect([keysNow('new'), keysNow('fork')]).toEqual(['Cmd+KeyN', null]);

  await click('Fork session', 'Set');
  await press('n', 'KeyN', { metaKey: true });
  await click('Fork session', 'Use here');
  expect([keysNow('new'), keysNow('fork')]).toEqual([null, 'Cmd+KeyN']);
  // Its first keys are the other's now.
  await click('New, for where you are', 'Reset');
  expect(row('New, for where you are').getByRole('alert')).toHaveTextContent('⌘N is the shortcut of “Fork session”.');
  await click('New, for where you are', 'Use here');
  expect([keysNow('new'), keysNow('fork')]).toEqual(['Cmd+KeyN', null]);
});

test("keys a terminal's program uses are told, and can still be used", async () => {
  await click('Fork session', 'Set');
  await press('t', 'KeyT', { ctrlKey: true });
  expect(row('Fork session').getByRole('alert')).toHaveTextContent('In a terminal ⌃T goes to the program: Claude Code, Codex, OpenCode or the shell would no longer get it.');
  expect(keysNow('fork')).toBeNull();
  await click('Fork session', 'Use here');
  expect(keysOf('Fork session')).toBe('⌃T');
});

test('the keys it already has change nothing, the first ones included', async () => {
  await click('Commands', 'Change');
  await press('k', 'KeyK', { metaKey: true, shiftKey: true });
  expect(row('Commands').queryByRole('alert')).toBeNull();
  expect(keysOf('Commands')).toBe('⇧⌘K');
  expect(shortcutChanges.get()).toEqual({});
});

test('what main refuses is said', async () => {
  window.api.setShortcut = () => Promise.resolve({ ok: false, error: 'Axiboard has no such command.' });
  await click('Commands', 'Remove');
  expect(row('Commands').getByRole('alert')).toHaveTextContent('Axiboard has no such command.');
});

test('all of them go back to the first ones, once agreed', async () => {
  const reset = () =>
    act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset all shortcuts' }));
      await Promise.resolve();
    });
  expect(screen.getByRole('button', { name: 'Reset all shortcuts' })).toBeDisabled();
  await click('Commands', 'Remove');
  questions.confirm.mockReturnValueOnce(false);
  await reset();
  expect(keysNow('commands')).toBeNull();
  await reset();
  expect(keysNow('commands')).toBe('Cmd+Shift+KeyK');
});
