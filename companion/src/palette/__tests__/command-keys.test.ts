// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { keysText } from '../command';
import { fileCommands } from '../file-commands';

describe("the desktop's keys beside a command", () => {
  it("names the editor's keys as this computer does", () => {
    const [definition, rename, save] = fileCommands('cart.ts', { definition: () => {}, rename: () => {}, save: () => {} });
    expect(keysText(definition!.keys!, 'MacIntel')).toBe('F12');
    expect(rename!.label).toBe('Rename symbol…: cart.ts');
    expect(save!.keys).toBeUndefined();
    expect(keysText(['⌘N', 'Ctrl+N'], 'Win32')).toBe('Ctrl+N');
  });
});
