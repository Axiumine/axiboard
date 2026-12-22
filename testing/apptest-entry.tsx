// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A terminal in openSessions for the tests of the app shell: what a test gives, the rest is not there.
import type { Terminal } from '@xterm/xterm';
import { vi } from 'vitest';
import type { TerminalEntry } from '../src/renderer/terminal/terminal-manager';
import { partly } from './stand-in';

/** `members` as the entry of an open terminal. */
export function terminalEntry(members: Partial<TerminalEntry> = {}): TerminalEntry {
  return partly<TerminalEntry>(members);
}

/** An entry whose terminal is only something to write to (`entry.terminal.write` is a spy); `members` are the rest. */
export function writableEntry(members: Partial<TerminalEntry> = {}): TerminalEntry {
  return terminalEntry({ terminal: partly<Terminal>({ write: vi.fn() }), ...members });
}
