// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Shortcuts on a phone: the keys of the computer's commands, chosen from lists, with what the computer asks and refuses.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap } from '@/agents/testing/knowledge-actions';
import { textsOf } from '@/activity/testing/press';
import type { DeviceShortcuts } from '@axiboard/shared/remote/dto-computer';
import { ShortcutsTab } from '../ShortcutsTab';

jest.mock('expo-router', () => ({ router: {}, useNavigation: () => ({}), usePreventRemove: () => {} }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);

let now: DeviceShortcuts;
/** The questions, as they were asked; `says` is the button that answers them. */
let questions: string[];
let says: string;

beforeEach(() => {
  newDesktop();
  now = { isMac: true, changes: { fork: 'Cmd+Digit1' } };
  questions = [];
  says = 'Use here';
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => {
    questions.push(`${title} ${message}`);
    buttons?.find(({ text }) => text === says)?.onPress?.();
  });
  desktop.methods.add('get-computer-shortcuts');
  desktop.answers['get-computer-shortcuts'] = () => now;
  desktop.answers['set-computer-shortcut'] = () => ({ ok: true });
  desktop.answers['reset-computer-shortcuts'] = () => ({ ok: true });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const changes = () => asked('set-computer-shortcut');

/** Only some commands have no keys of their own: this opens the picker of one that has, by what its keys are changed from. */
async function choosing(held: string[], key: string) {
  const screen = await show(<ShortcutsTab />);
  // The first row with keys to change is New untitled file, ⇧⌘N.
  await tap(screen, 'Change the shortcut');
  await tap(screen, '⇧ Shift');
  await tap(screen, '⌘ Command');
  for (const one of held) await tap(screen, one);
  await tap(screen, 'Key: N');
  await tap(screen, key);
  return screen;
}

describe('the keys of the computer', () => {
  it('are shown by group, as the computer writes them', async () => {
    const screen = await show(<ShortcutsTab />);
    for (const text of ['New', 'Session', 'App', 'New untitled file', '⇧⌘N', '⌘1', 'Not set']) expect(shows(screen, text)).toBe(true);
    now = { isMac: false, changes: {} };
    await unmountAll();
    newDesktop();
    desktop.methods.add('get-computer-shortcuts');
    desktop.answers['get-computer-shortcuts'] = () => now;
    expect(shows(await show(<ShortcutsTab />), 'Ctrl+Shift+N')).toBe(true);
  });

  it('wait for the connection, and say why they were not read', async () => {
    desktop.state.status = { state: 'offline' };
    expect(textsOf(await show(<ShortcutsTab />))).toEqual(['Not connected to the computer.']);
    newDesktop();
    desktop.methods.add('get-computer-shortcuts');
    desktop.answers['get-computer-shortcuts'] = () => new Promise(() => {});
    expect(textsOf(await show(<ShortcutsTab />))).toEqual([]);
    newDesktop();
    desktop.methods.add('get-computer-shortcuts');
    expect(textsOf(await show(<ShortcutsTab />))).toEqual(['The computer has no answer for get-computer-shortcuts']);
  });
});

describe('a combination', () => {
  it('is put together from what is held and a key, and saved', async () => {
    const screen = await choosing(['⌘ Command', '⌥ Option'], 'F9');
    expect(shows(screen, '⌥⌘F9')).toBe(true);
    await tap(screen, 'Use these keys');
    expect(changes()).toEqual([['new-untitled-file', { keys: 'Cmd+Alt+F9' }]]);
    expect(questions).toEqual([]);
  });

  it('cannot be one the system or the editor has', async () => {
    const screen = await choosing(['⌘ Command'], 'C');
    expect(shows(screen, '⌘C already does something in the editor, the menus or the system.')).toBe(true);
    expect(await press(screen, 'Use these keys')).toBe(false);
    await tap(screen, 'Cancel');
    expect(shows(screen, '⇧⌘N')).toBe(true);
    expect(changes()).toEqual([]);
  });

  it('is asked about when a terminal or another command has it, and left alone with a no', async () => {
    says = 'Cancel';
    await tap(await choosing(['⌘ Command'], '1'), 'Use these keys');
    expect(questions).toEqual(['Use these keys here? ⌘1 is the shortcut of “Fork session”.']);
    expect(changes()).toEqual([]);
    await unmountAll();
    says = 'Use here';
    await tap(await choosing(['⌃ Control'], 'B'), 'Use these keys');
    expect(questions[1]).toMatch(/^Use these keys here\? In a terminal ⌃B goes to the program/);
    expect(changes()).toEqual([['new-untitled-file', { keys: 'Ctrl+KeyB', take: true }]]);
  });

  it('that it has already is not saved again', async () => {
    const screen = await show(<ShortcutsTab />);
    await tap(screen, 'Change the shortcut');
    await tap(screen, 'Use these keys');
    expect(changes()).toEqual([]);
    expect(shows(screen, '⇧⌘N')).toBe(true);
  });

  it('starts from nothing for a command without keys', async () => {
    const screen = await show(<ShortcutsTab />);
    await tap(screen, 'Set the shortcut');
    expect(shows(screen, 'Choose what is held, then the key.')).toBe(true);
    expect(await press(screen, 'Use these keys')).toBe(false);
  });
});

describe('the keys of a command', () => {
  it('are removed, and go back to the first ones', async () => {
    const screen = await show(<ShortcutsTab />);
    await tap(screen, 'Remove the shortcut');
    await tap(screen, 'Reset the shortcut of Fork session');
    expect(changes()).toEqual([
      ['new-untitled-file', { keys: null }],
      ['fork', { isFirst: true }],
    ]);
  });

  it('are asked about when the computer says that another command has them now', async () => {
    let times = 0;
    desktop.answers['set-computer-shortcut'] = () => (times++ === 0 ? { ok: false, usedBy: 'new' } : { ok: true });
    now = { isMac: true, changes: { 'new-untitled-file': null } };
    await tap(await show(<ShortcutsTab />), 'Reset the shortcut of New untitled file');
    expect(questions).toEqual(['Use these keys here? ⇧⌘N is the shortcut of “New, for where you are”.']);
    expect(changes()).toEqual([
      ['new-untitled-file', { isFirst: true }],
      ['new-untitled-file', { isFirst: true, take: true }],
    ]);
  });

  it('say why they were not changed', async () => {
    desktop.answers['set-computer-shortcut'] = () => ({ ok: false, error: 'This is not a combination of keys.' });
    const screen = await show(<ShortcutsTab />);
    await tap(screen, 'Remove the shortcut');
    expect(shows(screen, 'This is not a combination of keys.')).toBe(true);
    desktop.answers['set-computer-shortcut'] = () => Promise.reject(new Error('The connection was lost'));
    await tap(screen, 'Remove the shortcut');
    expect(shows(screen, 'The connection was lost')).toBe(true);
    desktop.answers['set-computer-shortcut'] = () => Promise.reject('gone');
    await tap(screen, 'Remove the shortcut');
    expect(shows(screen, 'gone')).toBe(true);
  });

  it('all go back to the first ones, after a yes', async () => {
    const screen = await show(<ShortcutsTab />);
    says = 'Cancel';
    await tap(screen, 'Reset all shortcuts');
    expect(asked('reset-computer-shortcuts')).toEqual([]);
    says = 'Reset';
    await tap(screen, 'Reset all shortcuts');
    expect(asked('reset-computer-shortcuts')).toHaveLength(1);
    desktop.answers['reset-computer-shortcuts'] = () => Promise.reject(new Error('The connection was lost'));
    await tap(screen, 'Reset all shortcuts');
    await settle();
    expect(shows(screen, 'The connection was lost')).toBe(true);
  });

  it('cannot go back when none was changed', async () => {
    now = { isMac: true, changes: {} };
    expect(await press(await show(<ShortcutsTab />), 'Reset all shortcuts')).toBe(false);
  });
});
