/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { CHANNEL } from '../channels';

const mockSend = jest.fn();
let mockShell: { windows: { openInMain(path: string, carried?: string): void } };
jest.mock(
  'electron',
  () => ({
    contextBridge: { exposeInMainWorld: (_name: string, shell: typeof mockShell) => (mockShell = shell) },
    ipcRenderer: { sendSync: () => ({}), send: (...args: unknown[]) => mockSend(...args), invoke: async () => {}, on: () => {} },
    webUtils: {},
  }),
  { virtual: true },
);

describe('the bridge of a page', () => {
  it('hands the carried texts to the main process', () => {
    jest.requireActual('../preload');
    mockShell.windows.openInMain('/agents/ask', 'texts');
    expect(mockSend).toHaveBeenCalledWith(CHANNEL.windowInMain, '/agents/ask', 'texts');
  });
});
