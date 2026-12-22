// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A stand-in terminal among the shell's open sessions: the fake has the members the code under test reads, not all of
// a terminal's.
import { openSessions } from '../src/renderer/app/shell/state';
import type { TerminalEntry } from '../src/renderer/terminal/terminal-manager';
import { unchecked } from './stand-in';

export function keepOpen(id: string, fake: object): void {
  openSessions.set(id, unchecked<TerminalEntry>(fake));
}
