// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap, type } from '@/agents/testing/knowledge-actions';
import { ActionsTab } from '@/components/agents/actions/ActionsTab';

// The editor as Axiboard Remote builds it, with the field that records keys: what cannot be taken is judged by the
// computer it runs on.

jest.mock('expo-router', () => ({ router: {}, useNavigation: () => ({}), usePreventRemove: () => {} }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/agents/actions/ShortcutField', () => jest.requireActual('@/components/agents/actions/ShortcutField.web'));

const real = { add: window.addEventListener, remove: window.removeEventListener };
let hear: ((event: object) => void) | null = null;

beforeEach(() => {
  newDesktop();
  window.addEventListener = ((name: string, listener: (event: object) => void) => {
    if (name === 'keydown') hear = listener;
  }) as never;
  window.removeEventListener = (() => {}) as never;
  Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
  desktop.methods.add('get-agent-actions').add('save-agent-action');
  desktop.answers['get-agent-actions'] = () => [];
  desktop.answers['save-agent-action'] = () => ({ ok: true });
});
afterEach(async () => {
  await unmountAll();
  window.addEventListener = real.add;
  window.removeEventListener = real.remove;
});

const record = async (over: object) => {
  await act(async () => hear!({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, preventDefault: () => {}, stopImmediatePropagation: () => {}, ...over }));
  await settle();
};

const written = async () => {
  const screen = await show(<ActionsTab profile={{ id: 'a1' } as never} row={undefined} reload={() => {}} />);
  await tap(screen, 'New action');
  await type(screen, 'Name', 'n');
  await type(screen, 'Prompt', 'p');
  await tap(screen, 'Set');
  return screen;
};

describe('a shortcut recorded on a Mac', () => {
  it('refuses Option with a letter, and does not save it', async () => {
    const screen = await written();
    await record({ key: 'å', code: 'KeyA', altKey: true });
    expect(shows(screen, 'On the Mac, ⌥ with a key types a character.')).toBe(true);
    expect(await press(screen, 'Save')).toBe(false);
    expect(asked('save-agent-action')).toEqual([]);
  });

  it("takes Ctrl+H, which only another system's menus have, and says the terminal loses it", async () => {
    const screen = await written();
    await record({ key: 'h', code: 'KeyH', ctrlKey: true });
    expect(shows(screen, 'In a terminal ⌃H goes to this action: Claude Code, Codex, OpenCode or the shell no longer get it.')).toBe(true);
    await tap(screen, 'Save');
    expect(asked('save-agent-action')[0][1]).toMatchObject({ shortcut: 'Ctrl+KeyH' });
  });
});
