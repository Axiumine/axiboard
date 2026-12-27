// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows of their own that listen to a shortcut, Commands' and Improve
// prompt's, ask for the user's as they open.
import { act } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { installCommandsWindow } from '../../views/commands/island';
import { installPromptImproverWindow } from '../../views/prompt-improver/island';
import { keysNow, shortcutChanges } from './bindings';

vi.mock('../../views/commands/CommandPalette', () => ({ CommandsWindow: () => 'commands' }));
vi.mock('../../views/prompt-improver/PromptImprover', () => ({ PromptImproverWindow: () => 'improver' }));
vi.mock('../../views/prompt-improver/PromptImproverMain', () => ({}));

test.each([
  ['Commands', installCommandsWindow, 'commands'],
  ['Improve prompt', installPromptImproverWindow, 'improver'],
])("%s: the window draws, with the user's keys", async (_name, install, text) => {
  Object.assign(window, { api: { platform: 'darwin', getShortcuts: () => Promise.resolve({ commands: 'Cmd+Digit1' }), pauseShortcuts: () => Promise.resolve(), onShortcutsChanged: () => () => {} } });
  shortcutChanges.set({});
  const root = document.createElement('div');
  root.id = 'pi-window-root';
  document.body.replaceChildren(root);
  await act(async () => {
    install();
    await Promise.resolve();
  });
  expect(document.body).toHaveTextContent(text);
  expect(keysNow('commands')).toBe('Cmd+Digit1');
});
